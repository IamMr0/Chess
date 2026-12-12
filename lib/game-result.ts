import { Chess } from "chess.js";
import type { GameMove, Seat } from "./game-types.ts";

export type Outcome = "w" | "b" | "draw" | "active";

type GameResult = { outcome: Outcome; result: string | null };

export function replayMoves(moves: GameMove[]): Chess {
  const chess = new Chess();
  for (const { from, to, promotion } of moves) {
    chess.move({ from, to, promotion });
  }
  return chess;
}

function win(loser: Seat, reason: "resignation" | "checkmate"): GameResult {
  const outcome = loser === "w" ? "b" : "w";
  return { outcome, result: `${outcome === "w" ? "White" : "Black"} wins by ${reason}` };
}

export function gameResult(chess: Chess, resigned: Seat | null): GameResult {
  if (resigned) return win(resigned, "resignation");
  if (chess.isCheckmate()) return win(chess.turn(), "checkmate");
  if (chess.isStalemate()) return { outcome: "draw", result: "Draw by stalemate" };
  if (chess.isThreefoldRepetition()) return { outcome: "draw", result: "Draw by threefold repetition" };
  if (chess.isInsufficientMaterial()) return { outcome: "draw", result: "Draw by insufficient material" };
  if (chess.isDrawByFiftyMoves()) return { outcome: "draw", result: "Draw by fifty-move rule" };
  return { outcome: "active", result: null };
}

export function historicalResult(moves: GameMove[], resigned: Seat | null): GameResult {
  return gameResult(replayMoves(moves), resigned);
}
