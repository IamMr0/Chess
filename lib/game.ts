import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { Chess } from "chess.js";
import type { Pool, PoolClient } from "pg";
import { database, gameTransaction } from "@/lib/db";
import { ratingChangeFor, whiteEloDelta } from "@/lib/elo";
import type { GameMode, GameMove, GameView, PlayerSeat, RecentGame, Seat, SideChoice } from "@/lib/game-types";
import { gameResult, replayMoves, type Outcome } from "@/lib/game-result";
import { chooseBotMove } from "@/lib/chess-agent";
import { BotMoveError, isModelInstalled } from "@/lib/ollama";
import { normalizeRoomCode } from "@/lib/room-code";
import { guestProofs, tokenHash } from "@/lib/seat-proof";
import { DEFAULT_DIFFICULTY, type Difficulty } from "@/lib/difficulty";

const codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
// The bot's model lookup, engine search and inference have their own timeouts.
const botTimeoutMs = 75_000;
const botLeaseMs = botTimeoutMs + 10_000;

type MoveInput = Omit<GameMove, "san">;
type PlayerAccess = { userId?: string; token?: string };

type GameRow = {
  code: string;
  mode: GameMode;
  model: string | null;
  difficulty: Difficulty | null;
  white_user_id: string | null;
  black_user_id: string | null;
  white_token_hash: string | null;
  black_token_hash: string | null;
  rated: boolean;
  white_elo_before: number | null;
  black_elo_before: number | null;
  white_elo_delta: number | null;
  moves: GameMove[];
  resigned: Seat | null;
  version: number;
  bot_claim: string | null;
};

export class GameError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export function normalizeCode(code: string): string {
  const normalized = normalizeRoomCode(code.trim());
  if (!normalized) throw new GameError(404, "Game not found.");
  return normalized;
}

function newCode(): string {
  return Array.from(randomBytes(10), (byte) => codeAlphabet[byte % codeAlphabet.length]).join("");
}

function newSeatToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: tokenHash(token).toString("hex") };
}

function seatFor(game: GameRow, { userId, token }: PlayerAccess): PlayerSeat | null {
  const white = game.mode === "local" ? "both" : "w";
  if (userId && game.white_user_id === userId) return white;
  if (userId && game.black_user_id === userId) return "b";
  // A browser can continue its own guest games after login. Signing in
  // never silently adopts guest games on a shared computer.
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const hash = tokenHash(token);
  if (game.white_token_hash && timingSafeEqual(hash, Buffer.from(game.white_token_hash, "hex"))) {
    return white;
  }
  if (game.black_token_hash && timingSafeEqual(hash, Buffer.from(game.black_token_hash, "hex"))) {
    return "b";
  }
  return null;
}

function openFriendSeat(game: GameRow): Seat | null {
  if (game.mode !== "friend") return null;
  if (!game.white_token_hash && !game.white_user_id) return "w";
  if (!game.black_token_hash && !game.black_user_id) return "b";
  return null;
}

function playerDetails(game: GameRow, seat: PlayerSeat | null, result: string | null) {
  return {
    seat,
    accountSeat: !!seat && !!(seat === "b" ? game.black_user_id : game.white_user_id),
    rated: game.rated,
    ratingChange: game.rated && result ? ratingChangeFor(seat, game) : null,
    // Rooms saved before difficulty selection retain the original settings.
    difficulty: game.mode === "bot" ? game.difficulty ?? DEFAULT_DIFFICULTY : null,
  };
}

function view(
  game: GameRow,
  seat: PlayerSeat | null,
  chess = replayMoves(game.moves),
  result = gameResult(chess, game.resigned).result,
): GameView {
  const openSeat = openFriendSeat(game);
  return {
    code: game.code,
    mode: game.mode,
    model: game.model,
    ...playerDetails(game, seat, result),
    openSeat,
    status: result ? "finished" : openSeat ? "waiting" : "active",
    fen: chess.fen(),
    turn: chess.turn(),
    inCheck: chess.inCheck(),
    result,
    moves: game.moves,
    version: game.version,
  };
}

async function readGame(db: Pool | PoolClient, code: string, lock = false): Promise<GameRow> {
  const { rows } = await db.query<GameRow>(
    `SELECT * FROM chess_games WHERE code = $1${lock ? " FOR UPDATE" : ""}`,
    [code],
  );
  const game = rows[0];
  if (!game) throw new GameError(404, "Game not found.");
  return game;
}

export async function createGame(
  mode: GameMode,
  model: string | null,
  difficulty: Difficulty | null,
  userId?: string,
  rated = true,
  side: SideChoice = "w",
) {
  if (model) {
    const installed = await isModelInstalled(model).catch(() => {
      throw new GameError(503, "Unable to check installed Ollama models.");
    });
    if (!installed) throw new GameError(400, "Install the selected Ollama model before playing.");
  }

  const db = await database();
  const guest = userId ? null : newSeatToken();
  const ratedRoom = mode === "friend" && !!userId && rated;
  const seat = mode === "local" ? "both" : side === "random" ? (randomInt(2) === 0 ? "w" : "b") : side;
  const white = seat !== "b";
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { rows } = await db.query<GameRow>(
      `INSERT INTO chess_games (
         code, mode, model, difficulty, white_token_hash, white_user_id, black_token_hash, black_user_id, rated, outcome
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active') ON CONFLICT (code) DO NOTHING RETURNING *`,
      [newCode(), mode, model, difficulty, white ? guest?.hash : null, white ? userId : null,
        white ? null : guest?.hash, white ? null : userId, ratedRoom],
    );
    const game = rows[0];
    if (game) return { game: view(game, seat), token: guest?.token };
  }
  throw new Error("Could not allocate a chess room code");
}

export async function getGame(code: string, access: PlayerAccess): Promise<GameView> {
  const game = await readGame(await database(), code);
  return readView(game, seatFor(game, access));
}

// Polling and the recent-games list can otherwise replay hundreds of moves
// on every read. Cache only the derived board state of committed versions.
// Always read the current row and check the viewer's seat separately.
const positions = new Map<string, Pick<GameView, "version" | "status" | "openSeat" | "fen" | "turn" | "inCheck" | "result">>();

function readView(game: GameRow, seat: PlayerSeat | null): GameView {
  const { code, mode, model, moves } = game;
  let position = positions.get(code);
  if (position?.version !== game.version) {
    const { version, status, openSeat, fen, turn, inCheck, result } = view(game, seat);
    position = { version, status, openSeat, fen, turn, inCheck, result };
    positions.set(code, position);
    if (positions.size > 128) positions.delete(positions.keys().next().value!);
  }
  return { ...position, code, mode, model, moves, ...playerDetails(game, seat, position.result) };
}

export async function recentGames(tokens: Map<string, string>, userId?: string): Promise<RecentGame[]> {
  const { codes, hashes } = guestProofs(userId ? new Map() : tokens);
  if (!userId && !codes.length) return [];
  const db = await database();
  const { rows } = userId ? await db.query<GameRow>(
    `SELECT * FROM chess_games WHERE white_user_id = $1 OR black_user_id = $1
       ORDER BY updated_at DESC, code LIMIT 30`, [userId],
  ) : await db.query<GameRow>(
    `SELECT g.* FROM chess_games g
       JOIN unnest($1::text[], $2::text[]) AS seat(code, proof) ON g.code = seat.code
       WHERE seat.proof IN (g.white_token_hash, g.black_token_hash) AND jsonb_array_length(g.moves) > 0
       ORDER BY g.updated_at DESC, g.code LIMIT 30`,
    [codes, hashes],
  );
  return rows.flatMap((row) => {
    const seat = seatFor(row, { userId, token: tokens.get(row.code) });
    if (!seat) return [];
    const { code, mode, model, difficulty, result, status, moves } = readView(row, seat);
    return [{ code, mode, model, difficulty, result, status, seat, plies: moves.length,
      opening: moves.slice(0, 6).map((m) => m.san).join(" ") }];
  });
}

async function scoreRatedGame(
  db: PoolClient,
  game: GameRow,
  outcome: Outcome,
): Promise<[whiteBefore: number | null, blackBefore: number | null, whiteDelta: number | null]> {
  const { white_user_id: whiteId, black_user_id: blackId } = game;
  if (outcome === "active" || !game.rated || game.mode !== "friend" || !whiteId || !blackId || whiteId === blackId) {
    return [null, null, null];
  }

  // The caller holds the game lock and has checked that the game is active.
  // Lock accounts in ID order across games before reading either rating.
  const { rows } = await db.query<{ id: string; elo: number }>(
    `SELECT id, elo FROM chess_users WHERE id IN ($1, $2) ORDER BY id FOR NO KEY UPDATE`,
    [whiteId, blackId],
  );
  const white = rows.find(({ id }) => id === whiteId);
  const black = rows.find(({ id }) => id === blackId);
  if (!white || !black) throw new Error("Rated game is missing a player account.");

  const delta = whiteEloDelta(white.elo, black.elo, outcome);
  const winner = outcome === "draw" ? null : outcome === "w" ? whiteId : blackId;
  await db.query(
    `UPDATE chess_users
       SET elo = elo + CASE WHEN id = $1 THEN $3::integer ELSE -$3::integer END,
           rated_games = rated_games + 1,
           rated_wins = rated_wins + CASE WHEN id = $4 THEN 1 ELSE 0 END,
           rated_draws = rated_draws + $5::integer
       WHERE id IN ($1, $2)`,
    [whiteId, blackId, delta, winner, Number(outcome === "draw")],
  );
  return [white.elo, black.elo, delta];
}

export async function resignGame(code: string, access: PlayerAccess, version: number) {
  return gameTransaction(async (db) => {
    const game = await readGame(db, code, true);
    const seat = seatFor(game, access);
    if (!seat) throw new GameError(403, "Only players can resign.");
    const chess = replayMoves(game.moves);
    const current = view(game, seat, chess);
    if (game.version !== version || current.status !== "active" || !game.moves.length) {
      throw new GameError(409, "The game changed. Check the position and try again.");
    }
    const resigned = seat === "both" ? current.turn : seat;
    const { outcome, result } = gameResult(chess, resigned);
    const ratings = await scoreRatedGame(db, game, outcome);
    const { rows } = await db.query<GameRow>(
      `UPDATE chess_games SET resigned = $2, outcome = $3, result_text = $4,
          white_elo_before = $5, black_elo_before = $6, white_elo_delta = $7,
          version = version + 1, updated_at = now(),
          bot_claim = NULL, bot_claim_until = NULL WHERE code = $1 RETURNING *`,
      [code, resigned, outcome, result, ...ratings],
    );
    return view(rows[0], seat, chess, result);
  });
}

export async function joinGame(code: string, access: PlayerAccess) {
  return gameTransaction(async (db) => {
    const game = await readGame(db, code, true);
    const seat = seatFor(game, access);
    if (seat) return { game: view(game, seat) };
    const openSeat = openFriendSeat(game);
    if (!openSeat) {
      throw new GameError(409, "This game has no open seat.");
    }

    const color = openSeat === "w" ? "white" : "black";
    const guest = access.userId ? null : newSeatToken();
    const { rows } = await db.query<GameRow>(
      `UPDATE chess_games SET ${color}_token_hash = $2, ${color}_user_id = $3,
          rated = rated AND $3::uuid IS NOT NULL, version = version + 1, updated_at = now()
       WHERE code = $1 RETURNING *`,
      [code, guest?.hash, access.userId],
    );
    return { game: view(rows[0], openSeat), token: guest?.token };
  });
}

async function applyMove(
  db: PoolClient,
  game: GameRow,
  chess: Chess,
  input: MoveInput,
  seat: PlayerSeat,
  botClaim: string | null = null,
): Promise<GameView> {
  let move;
  try {
    move = chess.move(input);
    if (input.promotion && !move.promotion) throw new Error("Unexpected promotion piece");
  } catch {
    throw botClaim
      ? new GameError(502, "The bot did not return a legal move.")
      : new GameError(400, "That move is illegal.");
  }

  const { from, to, san, promotion } = move;
  const recordedMove: GameMove = { from, to, san, ...(promotion ? { promotion } : {}) };
  const { outcome, result } = gameResult(chess, game.resigned);
  const ratings = await scoreRatedGame(db, game, outcome);
  const { rows } = await db.query<GameRow>(
    `UPDATE chess_games
       SET moves = moves || $2::jsonb, outcome = $3, result_text = $4,
           white_elo_before = $5, black_elo_before = $6, white_elo_delta = $7,
           version = version + 1, updated_at = now(),
           bot_claim = NULL, bot_claim_until = NULL
       WHERE code = $1 AND ($8::text IS NULL OR
         (bot_claim = $8 AND bot_claim_until > clock_timestamp()))
       RETURNING *`,
    [game.code, JSON.stringify([recordedMove]), outcome, result, ...ratings, botClaim],
  );
  return rows[0] ? view(rows[0], seat, chess, result) : view(game, seat);
}

export async function playMove(
  code: string,
  access: PlayerAccess,
  version: number,
  move: MoveInput,
): Promise<GameView> {
  return gameTransaction(async (db) => {
    const game = await readGame(db, code, true);
    const seat = seatFor(game, access);
    if (!seat) throw new GameError(403, "Join this game to play a move.");
    if (game.version !== version) throw new GameError(409, "The game changed. Refresh and try again.");
    const chess = replayMoves(game.moves);
    if (view(game, seat, chess).status !== "active") {
      throw new GameError(409, "The game is not active.");
    }
    if (seat !== "both" && chess.turn() !== seat) throw new GameError(409, "Wait for your turn.");
    return applyMove(db, game, chess, move, seat);
  });
}

async function claimBotTurn(
  code: string,
  access: PlayerAccess,
  version: number,
  claim: string,
) {
  return gameTransaction(async (db) => {
    const game = await readGame(db, code, true);
    const seat = seatFor(game, access);
    if (!seat) throw new GameError(403, "Join this game to trigger the bot.");
    if (game.mode !== "bot" || !game.model) throw new GameError(409, "This game has no bot.");

    const chess = replayMoves(game.moves);
    const current = view(game, seat, chess);
    // Each move is saved at the index of the game version before it was played.
    const requestedTurn = version % 2 === 0 ? "w" : "b";
    if (requestedTurn !== seat && version < game.version && game.moves[version]) {
      return { kind: "complete", current } as const;
    }
    if (game.version !== version) throw new GameError(409, "The game changed. Refresh and try again.");
    if (current.status !== "active" || chess.turn() === seat) {
      throw new GameError(409, "It is not the bot's turn.");
    }
    const { rowCount } = await db.query(
      `UPDATE chess_games SET bot_claim = $2,
         bot_claim_until = clock_timestamp() + $3::integer * interval '1 millisecond'
       WHERE code = $1 AND (bot_claim_until IS NULL OR bot_claim_until <= clock_timestamp())`,
      [code, claim, botLeaseMs],
    );
    if (!rowCount) return { kind: "pending", current } as const;
    return { kind: "claimed", position: chess, model: game.model, difficulty: game.difficulty ?? DEFAULT_DIFFICULTY } as const;
  });
}

async function computeBotMove(
  position: Chess,
  model: string,
  difficulty: Difficulty,
  signal: AbortSignal,
): Promise<MoveInput> {
  try {
    signal.throwIfAborted();
    return await chooseBotMove(position, model, undefined, difficulty, signal);
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof BotMoveError) throw new GameError(error.retryable ? 503 : 409, error.message);
    throw new GameError(502, "The bot could not choose a move. Try again.");
  }
}

export async function playBot(
  code: string,
  access: PlayerAccess,
  version: number,
  requestSignal?: AbortSignal,
): Promise<GameView> {
  const claim = randomBytes(16).toString("hex");
  const deadline = AbortSignal.timeout(botTimeoutMs);
  const signal = requestSignal ? AbortSignal.any([deadline, requestSignal]) : deadline;
  let pending: GameView | undefined;
  let ownsClaim = false;
  try {
    while (true) {
      signal.throwIfAborted();
      const turn = await claimBotTurn(code, access, version, claim);
      if (turn.kind === "complete") return turn.current;
      if (turn.kind === "pending") {
        pending = turn.current;
        await delay(500, undefined, { signal });
        continue;
      }

      ownsClaim = true;
      pending = undefined;
      const move = await computeBotMove(turn.position, turn.model, turn.difficulty, signal);
      signal.throwIfAborted();
      return await gameTransaction(async (db) => {
        const game = await readGame(db, code, true);
        signal.throwIfAborted();
        const seat = seatFor(game, access);
        if (!seat) throw new GameError(403, "Join this game to trigger the bot.");
        if (game.version !== version || game.bot_claim !== claim) {
          return view(game, seat);
        }
        return applyMove(db, game, replayMoves(game.moves), move, seat, claim);
      });
    }
  } catch (error) {
    const canceled = requestSignal?.aborted;
    const timedOut = deadline.aborted;
    if (ownsClaim) {
      try {
        const db = await database();
        await db.query(
          `UPDATE chess_games SET bot_claim = NULL, bot_claim_until = NULL
           WHERE code = $1 AND bot_claim = $2`,
          [code, claim],
        );
      } catch (cleanupError) {
        console.error("Could not release chess bot claim", cleanupError);
      }
    }
    if (canceled) throw new GameError(499, "The bot request was canceled.");
    if (timedOut && pending) return pending;
    if (timedOut) throw new GameError(504, "The bot took too long to move.");
    throw error;
  }
}
