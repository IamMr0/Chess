import { Pool, type PoolClient } from "pg";
import { ensureAuthSchema, ensureUserRatingColumns } from "@/lib/auth-schema";

const globalDatabase = globalThis as typeof globalThis & {
  chessDatabase?: { pool: Pool; schemaReady?: Promise<void> };
};

function getDatabase() {
  if (!globalDatabase.chessDatabase) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is required");

    const pool = new Pool({
      connectionString,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 5_000,
    });
    pool.on("error", (error) => console.error("Idle chess database connection failed", error));
    globalDatabase.chessDatabase = { pool };
  }

  return globalDatabase.chessDatabase;
}

async function withTransaction<T>(
  pool: Pool,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let discardClient = false;
  try {
    await client.query("BEGIN");
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discardClient = true;
    }
    throw error;
  } finally {
    client.release(discardClient);
  }
}

export async function database(): Promise<Pool> {
  const db = getDatabase();
  db.schemaReady ??= withTransaction(db.pool, async (client) => {
    // Prevent concurrent instances from racing to create PostgreSQL catalog entries.
    await client.query("SELECT pg_advisory_xact_lock(477859412, 1)");
    await ensureAuthSchema(client);
    await client.query(`
      CREATE TABLE IF NOT EXISTS chess_games (
        code text PRIMARY KEY,
        mode text NOT NULL,
        model text,
        white_token_hash text,
        black_token_hash text,
        moves jsonb NOT NULL DEFAULT '[]'::jsonb,
        version integer NOT NULL DEFAULT 0,
        bot_claim text,
        bot_claim_until timestamptz,
        CHECK ((mode = 'bot') = (model IS NOT NULL)),
        CHECK ((bot_claim IS NULL) = (bot_claim_until IS NULL))
      )
    `);
    // Upgrade existing two-mode tables and initialize new ones under the same lock.
    const supportedMode = await client.query(
      "SELECT 1 FROM pg_constraint WHERE conrelid = 'chess_games'::regclass AND conname = 'chess_games_supported_mode'",
    );
    if (!supportedMode.rowCount) {
      await client.query(`
        ALTER TABLE chess_games
          DROP CONSTRAINT IF EXISTS chess_games_mode_check,
          ADD CONSTRAINT chess_games_supported_mode CHECK (mode IN ('local', 'friend', 'bot'))
      `);
    }
    await client.query(`
      ALTER TABLE chess_games
        ALTER COLUMN white_token_hash DROP NOT NULL,
        ADD COLUMN IF NOT EXISTS white_user_id uuid REFERENCES chess_users(id),
        ADD COLUMN IF NOT EXISTS black_user_id uuid REFERENCES chess_users(id),
        ADD COLUMN IF NOT EXISTS difficulty text CHECK (difficulty IS NULL OR
          (mode = 'bot' AND difficulty IN ('beginner', 'casual', 'intermediate', 'advanced', 'expert', 'grandmaster'))),
        ADD COLUMN IF NOT EXISTS resigned text CHECK (resigned IN ('w', 'b')),
        ADD COLUMN IF NOT EXISTS outcome text CHECK (outcome IN ('w', 'b', 'draw', 'active')),
        ADD COLUMN IF NOT EXISTS result_text text,
        ADD COLUMN IF NOT EXISTS rated boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS white_elo_before integer,
        ADD COLUMN IF NOT EXISTS black_elo_before integer,
        ADD COLUMN IF NOT EXISTS white_elo_delta integer,
        ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
      CREATE INDEX IF NOT EXISTS chess_games_white_history ON chess_games(white_user_id, updated_at DESC)
        WHERE white_user_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS chess_games_black_history ON chess_games(black_user_id, updated_at DESC)
        WHERE black_user_id IS NOT NULL;
      CREATE TABLE IF NOT EXISTS chess_reviews (
        code text PRIMARY KEY REFERENCES chess_games(code) ON DELETE CASCADE,
        version integer NOT NULL,
        analysis jsonb NOT NULL
      )
    `);
    const seatConstraints = await client.query(
      "SELECT 1 FROM pg_constraint WHERE conrelid = 'chess_games'::regclass AND conname = 'chess_games_seats'",
    );
    if (!seatConstraints.rowCount) {
      // PostgreSQL assigned names to the old checks. Match their columns to support both
      // fresh installs and older databases that added the account columns later.
      const { rows } = await client.query<{ statement: string }>(`
        SELECT format('ALTER TABLE chess_games DROP CONSTRAINT %I', conname) AS statement
        FROM pg_constraint
        WHERE conrelid = 'chess_games'::regclass AND contype = 'c'
          AND ARRAY(
            SELECT attname::text FROM pg_attribute
            WHERE attrelid = conrelid AND attnum = ANY(conkey)
            ORDER BY attname
          ) IN (
            ARRAY['black_token_hash', 'mode'],
            ARRAY['white_token_hash', 'white_user_id'],
            ARRAY['black_token_hash', 'black_user_id', 'mode', 'white_user_id']
          )
      `);
      for (const { statement } of rows) await client.query(statement);

      await client.query(`
        ALTER TABLE chess_games ADD CONSTRAINT chess_games_seats CHECK (
          num_nonnulls(white_user_id, white_token_hash) <= 1
          AND num_nonnulls(black_user_id, black_token_hash) <= 1
          AND (black_user_id IS NULL OR black_user_id IS DISTINCT FROM white_user_id)
          AND CASE mode
            WHEN 'local' THEN num_nonnulls(white_user_id, white_token_hash) = 1
              AND num_nonnulls(black_user_id, black_token_hash) = 0
            WHEN 'bot' THEN num_nonnulls(white_user_id, white_token_hash, black_user_id, black_token_hash) = 1
            WHEN 'friend' THEN num_nonnulls(white_user_id, white_token_hash, black_user_id, black_token_hash) >= 1
          END
        )
      `);
    }
    // Game completion locks the game before the player accounts.
    await ensureUserRatingColumns(client);
  }).catch((error) => {
    db.schemaReady = undefined;
    throw error;
  });
  await db.schemaReady;
  return db.pool;
}

export async function gameTransaction<T>(
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return withTransaction(await database(), operation);
}
