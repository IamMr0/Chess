import type { Outcome } from "./game-result.ts";
import type { PlayerSeat } from "./game-types.ts";

export type RatingChange = { before: number; after: number; delta: number };

type RatingRow = {
  white_elo_before: number | null;
  black_elo_before: number | null;
  white_elo_delta: number | null;
};

export function whiteEloDelta(white: number, black: number, outcome: Exclude<Outcome, "active">): number {
  const score = outcome === "draw" ? 0.5 : Number(outcome === "w");
  const expected = 1 / (1 + 10 ** ((black - white) / 400));
  return Math.round(32 * (score - expected)) || 0;
}

export function ratingChangeFor(seat: PlayerSeat | null, row: RatingRow): RatingChange | null {
  if (seat !== "w" && seat !== "b") return null;
  const { white_elo_before, black_elo_before, white_elo_delta } = row;
  if (white_elo_before === null || black_elo_before === null || white_elo_delta === null) return null;
  const before = seat === "w" ? white_elo_before : black_elo_before;
  const delta = seat === "w" || white_elo_delta === 0 ? white_elo_delta : -white_elo_delta;
  return { before, after: before + delta, delta };
}
