import type { Difficulty } from "./difficulty.ts";
import type { RatingChange } from "./elo.ts";

export type GameMode = "local" | "friend" | "bot";
export type Seat = "w" | "b";
export type SideChoice = Seat | "random";
export type PlayerSeat = Seat | "both";

export type GameMove = {
  from: string;
  to: string;
  san: string;
  promotion?: string;
};

export type GameView = {
  code: string;
  mode: GameMode;
  model: string | null;
  difficulty: Difficulty | null;
  seat: PlayerSeat | null;
  openSeat: Seat | null;
  accountSeat: boolean;
  rated: boolean;
  ratingChange: RatingChange | null;
  status: "waiting" | "active" | "finished";
  fen: string;
  turn: Seat;
  inCheck: boolean;
  result: string | null;
  moves: GameMove[];
  version: number;
};

export type RecentGame = Pick<GameView, "code" | "mode" | "model" | "difficulty" | "seat" | "result" | "status"> & {
  plies: number;
  opening: string;
};

export function canReview(game: Pick<GameView, "status" | "mode" | "seat">, plies: number) {
  return !!game.seat && plies > 0 && (game.status === "finished" || game.mode === "bot");
}
