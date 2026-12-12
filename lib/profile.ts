import type { Difficulty } from "./difficulty.ts";
import type { GameMode, PlayerSeat } from "./game-types.ts";
import type { Outcome } from "./game-result.ts";
import type { RatingChange } from "./elo.ts";
import type { Standing } from "./leaderboard.ts";

export const PAGE_SIZE = 10;
export const modes = { all: "All modes", friend: "Friends", bot: "Computer", local: "Pass & play" };
export const filters = {
  all: "All results", win: "Wins", draw: "Draws", loss: "Losses", active: "In progress", finished: "Finished",
};
export type ProfileQuery = { page: number; mode: keyof typeof modes; filter: keyof typeof filters };

export type Match = {
  code: string;
  mode: GameMode;
  model: string | null;
  difficulty: Difficulty | null;
  seat: PlayerSeat;
  opponent: string | null;
  plies: number;
  updatedAt: string;
  result: string | null;
  rated: boolean;
  ratingChange: RatingChange | null;
  status: "win" | "draw" | "loss" | "active" | "finished";
};

export function matchStatus(seat: PlayerSeat, outcome: Outcome): Match["status"] {
  if (outcome === "active") return "active";
  if (seat === "both") return "finished";
  if (outcome === "draw") return "draw";
  return outcome === seat ? "win" : "loss";
}

export function parseProfileQuery(params: Pick<URLSearchParams, "get">): ProfileQuery | null {
  const page = params.get("page") ?? "1";
  const mode = params.get("mode") ?? "all";
  const filter = params.get("filter") ?? "all";
  if (!/^[1-9]\d{0,8}$/.test(page) || !Object.hasOwn(modes, mode) || !Object.hasOwn(filters, filter)) return null;
  return { page: Number(page), mode: mode as ProfileQuery["mode"], filter: filter as ProfileQuery["filter"] };
}

// History filters only affect the rows. The record always describes the full profile.
export function profilePage(matches: Match[], { mode, filter, page }: ProfileQuery) {
  let wins = 0, draws = 0, losses = 0, active = 0;
  const history = matches.filter((match) => {
    switch (match.status) {
      case "win": wins++; break;
      case "draw": draws++; break;
      case "loss": losses++; break;
      case "active": active++; break;
    }
    if (mode !== "all" && mode !== match.mode) return false;
    if (filter === "finished") return match.status !== "active";
    return filter === "all" || filter === match.status;
  });
  const scored = wins + draws + losses;
  const pages = Math.max(1, Math.ceil(history.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  return {
    stats: {
      total: matches.length, active, wins, draws, losses, scored,
      winRate: scored ? Math.round(wins * 1000 / scored) / 10 : null,
    },
    page: current, pages, matched: history.length,
    matches: history.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
  };
}

export type PlayerProfile = ReturnType<typeof profilePage> & { username: string | null; rating: Standing | null };
