import { database } from "@/lib/db";
import { DEFAULT_DIFFICULTY } from "@/lib/difficulty";
import type { GameMove, Seat } from "@/lib/game-types";
import { historicalResult, type Outcome } from "@/lib/game-result";
import { guestProofs } from "@/lib/seat-proof";
import { ratingChangeFor } from "@/lib/elo";
import { matchStatus, profilePage, type Match, type ProfileQuery } from "@/lib/profile";

type HistoryRow = Omit<Match, "status" | "updatedAt" | "ratingChange"> & {
  white_elo_before: number | null;
  black_elo_before: number | null;
  white_elo_delta: number | null;
  updated_at: Date;
  outcome: Outcome | null;
  legacy_moves: GameMove[] | null;
  resigned: Seat | null;
  version: number;
};

// Account history and guest history stay separate, including on the play desk.
const ownedGames = `
  SELECT g.*, (g.white_user_id = $1 OR g.white_token_hash = guest.proof) AS as_white
  FROM chess_games g
  LEFT JOIN unnest($2::text[], $3::text[]) AS guest(code, proof) ON guest.code = g.code
  WHERE ($1::uuid IS NOT NULL AND $1 IN (g.white_user_id, g.black_user_id)) OR
        ($1 IS NULL AND guest.proof IN (g.white_token_hash, g.black_token_hash))`;

function ownership(tokens: Map<string, string>, userId?: string) {
  const { codes, hashes } = guestProofs(userId ? new Map() : tokens);
  return userId || codes.length ? [userId ?? null, codes, hashes] : null;
}

// A waiting invite can be resumed before its first move. Check pre-migration
// records in order, since a missing outcome can also mean a finished game.
export async function resumeGame(tokens: Map<string, string>, userId?: string): Promise<string | null> {
  const params = ownership(tokens, userId);
  if (!params) return null;
  const db = await database();
  const { rows } = await db.query<Pick<HistoryRow, "code" | "legacy_moves" | "resigned">>(
    `WITH owned AS (${ownedGames})
     SELECT code, resigned, CASE WHEN outcome IS NULL THEN moves END AS legacy_moves
     FROM owned
     WHERE outcome = 'active' OR outcome IS NULL
     ORDER BY updated_at DESC, code`, params,
  );
  for (const row of rows) {
    if (!row.legacy_moves || historicalResult(row.legacy_moves, row.resigned).outcome === "active") return row.code;
  }
  return null;
}

// Read the player's compact match records. Old games predate outcome tracking,
// so fetch the move list only for those games and store their results once.
export async function playerHistory(tokens: Map<string, string>, userId: string | undefined, query: ProfileQuery) {
  const params = ownership(tokens, userId);
  if (!params) return profilePage([], query);
  const db = await database();
  const { rows } = await db.query<HistoryRow>(
    `WITH owned AS (${ownedGames})
     SELECT g.code, g.mode, g.model, g.difficulty, g.updated_at, g.outcome, g.result_text AS result,
            g.rated, g.white_elo_before, g.black_elo_before, g.white_elo_delta,
            g.resigned, g.version, jsonb_array_length(g.moves) AS plies,
            CASE WHEN g.outcome IS NULL THEN g.moves END AS legacy_moves,
            CASE WHEN g.mode = 'local' THEN 'both' WHEN g.as_white THEN 'w' ELSE 'b' END AS seat,
            opponent.username AS opponent
       FROM owned g LEFT JOIN chess_users opponent
         ON opponent.id = CASE WHEN g.as_white THEN g.black_user_id ELSE g.white_user_id END
       WHERE jsonb_array_length(g.moves) > 0
       ORDER BY g.updated_at DESC, g.code`,
    params,
  );

  const upgrades = [];
  const matches: Match[] = [];
  for (const row of rows) {
    const { code, mode, model, seat, plies, opponent } = row;
    let { outcome, result } = row;
    if (outcome === null) {
      if (!row.legacy_moves) throw new Error("Missing historical move list");
      ({ outcome, result } = historicalResult(row.legacy_moves, row.resigned));
      upgrades.push({ code, version: row.version, outcome, result });
    }
    matches.push({
      code, mode, model, seat, plies, opponent, result,
      rated: row.rated, ratingChange: ratingChangeFor(seat, row),
      difficulty: mode === "bot" ? row.difficulty ?? DEFAULT_DIFFICULTY : null,
      updatedAt: row.updated_at.toISOString(), status: matchStatus(seat, outcome),
    });
  }
  if (upgrades.length) {
    // A concurrent move wins. Do not change the ordering or game version.
    await db.query(
      `UPDATE chess_games g SET outcome = u.outcome, result_text = u.result
         FROM jsonb_to_recordset($1::jsonb) AS u(code text, version integer, outcome text, result text)
       WHERE g.code = u.code AND g.version = u.version AND g.outcome IS NULL`,
      [JSON.stringify(upgrades)],
    );
  }
  return profilePage(matches, query);
}
