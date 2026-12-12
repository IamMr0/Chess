export const STANDINGS_PAGE_SIZE = 10;

export type Standing = {
  username: string;
  elo: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  rank: number | null;
  page: number | null;
};

export type Leaderboard = {
  total: number;
  page: number;
  pages: number;
  players: Standing[];
  viewer: Standing | null;
};

export function standingsPage(value: string | null): number | null {
  if (value === null) return 1;
  return /^[1-9]\d{0,8}$/.test(value) ? Number(value) : null;
}

export function eloDelta(delta: number) {
  return delta > 0 ? `+${delta}` : String(delta);
}
