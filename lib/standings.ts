import { database } from "@/lib/db";
import { STANDINGS_PAGE_SIZE, type Leaderboard, type Standing } from "@/lib/leaderboard";

type Row = Standing & { mine: boolean | null; total: number };

// Tied players share a rank, but their rows still have stable, distinct positions.
// Fetch the viewer alongside the requested page in one database snapshot.
export async function readStandings(userId: string | undefined, requestedPage: number | null): Promise<Leaderboard> {
  const db = await database();
  const { rows } = await db.query<Row>(
    `WITH standings AS (
       SELECT username, id = $1::uuid AS mine, elo, rated_games AS games,
              rated_wins AS wins, rated_draws AS draws, rated_games - rated_wins - rated_draws AS losses,
              (count(*) FILTER (WHERE rated_games > 0) OVER ())::int AS total,
              CASE WHEN rated_games > 0 THEN
                (rank() OVER (PARTITION BY rated_games > 0 ORDER BY elo DESC))::int
              END AS rank,
              CASE WHEN rated_games > 0 THEN
                ((row_number() OVER (PARTITION BY rated_games > 0 ORDER BY elo DESC, username_key COLLATE "C") - 1)
                  / $3::int + 1)::int
              END AS page
       FROM chess_users
       WHERE rated_games > 0 OR id = $1
     )
     SELECT * FROM standings
     WHERE mine OR ($2::int IS NOT NULL AND page = least($2::int, (total - 1) / $3 + 1))
     ORDER BY elo DESC, lower(username COLLATE "C")`,
    [userId ?? null, requestedPage, STANDINGS_PAGE_SIZE],
  );

  const total = rows[0]?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / STANDINGS_PAGE_SIZE));
  const page = Math.min(requestedPage ?? 1, pages);
  const players: Standing[] = [];
  let viewer: Standing | null = null;
  for (const { mine, total: _total, ...player } of rows) {
    if (mine) viewer = player;
    if (player.page === page) players.push(player);
  }
  return { total, page, pages, players, viewer };
}
