import { NextResponse, type NextRequest } from "next/server";
import { database } from "@/lib/db";
import { GameError, getGame } from "@/lib/game";
import { canReview, type GameView, type Seat } from "@/lib/game-types";
import { gameAccess, gameRoute, readBody, type GameContext } from "@/lib/game-http";
import { evaluateGame } from "@/lib/engine";
import { analyzeMoves } from "@/lib/review";
import { shareAnalysis } from "@/lib/review-jobs";
import { coachPlan } from "@/lib/coach";
import type { Plan, ReviewEvent } from "@/lib/review-types";

export const runtime = "nodejs";

let activeReviews = 0;

async function analyze(game: GameView, signal: AbortSignal, progress: (done: number, total: number) => void) {
  const { code, version } = game;
  const db = await database();
  const saved = await db.query<{ evaluations: Awaited<ReturnType<typeof evaluateGame>> }>(
    "SELECT analysis->'evaluations' AS evaluations FROM chess_reviews WHERE code = $1 AND version = $2", [code, version],
  );
  const cached = saved.rows[0]?.evaluations;
  signal.throwIfAborted();
  if (cached) {
    try {
      return analyzeMoves(game.moves, cached);
    } catch (error) {
      console.warn("Could not replay cached review", error);
    }
  }
  const history = game.moves.map(({ from, to, promotion }) => from + to + (promotion ?? ""));
  const evaluations = await evaluateGame(history, signal, progress);
  signal.throwIfAborted();
  const moves = analyzeMoves(game.moves, evaluations);
  // A late analysis of an earlier solo position must not overwrite a newer review.
  await db.query(
    `INSERT INTO chess_reviews (code, version, analysis) VALUES ($1, $2, $3)
       ON CONFLICT (code) DO UPDATE SET version = EXCLUDED.version, analysis = EXCLUDED.analysis
       WHERE chess_reviews.version <= EXCLUDED.version`,
    [code, version, JSON.stringify({ evaluations })],
  );
  signal.throwIfAborted();
  return moves;
}

async function runReview(game: GameView, signal: AbortSignal, emit: (event: ReviewEvent) => void) {
  const { code, version, seat, mode, result } = game;
  const moves = await shareAnalysis(`${code}:${version}`, signal,
    (done, total) => emit({ type: "progress", done, total }),
    (sharedSignal, progress) => analyze(game, sharedSignal, progress),
  );
  emit({ type: "review", review: { code, seat, mode, result, version, moves } });
  const plans: Partial<Record<Seat, Plan>> = {};
  for (const side of ["w", "b"] as const) {
    signal.throwIfAborted();
    const own = moves.filter((move) => move.color === side);
    if (!own.length || (seat !== "both" && seat !== side)) continue;
    const plan = await coachPlan(own, game.model, signal);
    signal.throwIfAborted();
    plans[side] = plan;
    emit({ type: "plan", plans });
  }
}

export async function POST(request: NextRequest, context: GameContext) {
  return gameRoute(async () => {
    await readBody(request);
    const { code, access } = await gameAccess(request, context);
    const game = await getGame(code, access);
    if (!game.seat) throw new GameError(403, "Log in to the account you played with, or use the original browser for a guest game.");
    if (!game.moves.length) throw new GameError(409, "Play a move before requesting a review.");
    if (!canReview(game, game.moves.length)) throw new GameError(409, "Finish this two-player game before reviewing it.");
    if (activeReviews >= 2) throw new GameError(429, "The coach is busy. Try again in a moment.");

    const abort = new AbortController();
    const signal = AbortSignal.any([request.signal, abort.signal, AbortSignal.timeout(180_000)]);
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        activeReviews++;
        let reportSent = false;
        function emit(event: ReviewEvent) {
          if (abort.signal.aborted) return;
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          if (event.type === "review") reportSent = true;
        }
        void runReview(game, signal, emit).catch((error) => {
          if (!signal.aborted) console.error("Review failed", error);
          emit({ type: "error", error: reportSent ? "Could not finish the coaching plan. Try again." :
            signal.aborted ? "Review interrupted. Try again." :
            "Stockfish could not complete this review. Check the web container and try again." });
        }).finally(() => {
          activeReviews--;
          if (!abort.signal.aborted) controller.close();
        });
      },
      cancel() { abort.abort(); },
    });
    return new NextResponse(stream, {
      headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "private, no-store, no-transform", "X-Accel-Buffering": "no" },
    });
  });
}
