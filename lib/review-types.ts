import type { EngineScore } from "./engine.ts";
import type { GameView, Seat } from "./game-types.ts";

export const topics = {
  safety: {
    title: "Protect your king", lesson: "defend-f-seven", exercise: "Stop an early checkmate",
    habits: [
      "Before every pawn push near your king, trace the diagonals a queen or bishop could use.",
      "Before you commit, name every check your opponent could give. Find an escape, capture or block for each one.",
    ],
  },
  mate: {
    title: "Find the finish", puzzle: "back-rank", exercise: "The boxed-in king",
    habits: [
      "Look at the enemy king’s escape squares first. Then try each check and count the legal replies.",
      "When you spot a check, test whether the defender can capture the attacker, block the line or move the king.",
    ],
  },
  material: {
    title: "Check the trades", lesson: "piece-values", exercise: "Compare captures",
    habits: [
      "Picture your intended move, then look for the most valuable piece your opponent can take.",
      "Play out every likely recapture in your head. Count what both sides lose before starting the trade.",
    ],
  },
  promotion: {
    title: "Watch the pawns", lesson: "pawn-race", exercise: "Outrun the king",
    habits: [
      "Count how many moves each pawn needs to promote. Check whose turn it is before racing.",
      "Trace the route to the last rank and look for a checking move that could gain a turn.",
    ],
  },
  development: {
    title: "Develop with a plan", lesson: "italian-game", exercise: "Build the Italian Game",
    habits: [
      "In the opening, look for a knight or bishop that can join the fight for the center in one move.",
      "Before moving a piece twice, see whether a new piece can meet the threat and help you castle.",
    ],
  },
  activity: {
    title: "Improve your pieces", lesson: "open-file", exercise: "Give a rook an open file",
    habits: [
      "Find your least active piece and look for a safe square where it attacks or defends a useful target.",
      "Compare two candidate moves. For each, name the squares it controls and what it stops defending.",
    ],
  },
  checks: {
    title: "Look for forcing moves", lesson: "double-check", exercise: "Uncover a second attack",
    habits: [
      "List your checks and captures first. For each one, imagine your opponent’s strongest answer.",
      "Before choosing a quiet move, ask whether a check could force the king away from a defender.",
    ],
  },
  draw: {
    title: "Keep winning chances", lesson: "mate-or-stalemate", exercise: "Mate or stalemate?",
    habits: [
      "If the other king has little room, count its legal moves before playing a quiet move.",
      "When you have an advantage, check for a draw by repetition, stalemate or a final trade before you move.",
    ],
  },
  endgame: {
    title: "Plan the endgame", lesson: "opposition", exercise: "Take the opposition",
    habits: [
      "Count the king moves needed to reach the critical pawn. Include the opponent’s fastest route.",
      "Look for a square where your king can support a pawn while keeping the other king away.",
    ],
  },
} as const;

export type Topic = keyof typeof topics;
export type Grade = "Best" | "Good" | "Inaccuracy" | "Mistake" | "Blunder";

export type ReviewMove = {
  ply: number;
  color: Seat;
  fen: string;
  played: string;
  best: string[];
  reply: string[];
  // Both scores use the mover's perspective, from their respective positions.
  // A mate score of zero after the move means checkmate has already occurred.
  before: EngineScore;
  after: EngineScore;
  grade: Grade;
  impact: number;
  topic: Topic;
  why: string;
  idea: string;
};

export type Plan = { topic: Topic; habit: number; model: string | null };

export type Review = Pick<GameView, "code" | "seat" | "result" | "mode" | "version"> & {
  moves: ReviewMove[];
};
export type ReviewEvent =
  | { type: "progress"; done: number; total: number }
  | { type: "review"; review: Review }
  | { type: "plan"; plans: Partial<Record<Seat, Plan>> }
  | { type: "error"; error: string };

export function moveLabel(move: ReviewMove) {
  return Math.ceil(move.ply / 2) + (move.color === "w" ? "." : "…") + move.played;
}

export function flagged(move: Pick<ReviewMove, "grade">) {
  return move.grade !== "Best" && move.grade !== "Good";
}

export function priorities(moves: ReviewMove[]) {
  return moves.filter(flagged).sort((a, b) => b.impact - a.impact);
}
