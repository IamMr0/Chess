import type { PoolClient } from "pg";

export async function ensureAuthSchema(client: PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS chess_users (
      id uuid PRIMARY KEY,
      username text NOT NULL CHECK (
        char_length(username) BETWEEN 3 AND 20 AND username COLLATE "C" !~ '[^A-Za-z0-9_]'
      ),
      username_key text GENERATED ALWAYS AS (lower(username COLLATE "C")) STORED UNIQUE,
      password_hash text NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chess_sessions (
      token_hash text PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES chess_users(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL
    );

    CREATE INDEX IF NOT EXISTS chess_sessions_expiry ON chess_sessions (expires_at);
  `);
}

export async function ensureUserRatingColumns(client: PoolClient): Promise<void> {
  const { rows } = await client.query<{ count: number }>(`
    SELECT count(*)::integer AS count FROM pg_attribute
    WHERE attrelid = 'chess_users'::regclass AND NOT attisdropped
      AND attname IN ('elo', 'rated_games', 'rated_wins', 'rated_draws')
  `);
  if (rows[0].count === 4) return;

  await client.query(`
    ALTER TABLE chess_users
      ADD COLUMN IF NOT EXISTS elo integer NOT NULL DEFAULT 1200,
      ADD COLUMN IF NOT EXISTS rated_games integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS rated_wins integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS rated_draws integer NOT NULL DEFAULT 0
  `);
}
