import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import type { PoolClient } from "pg";
import { database, gameTransaction } from "@/lib/db";
import {
  AuthError, hashPassword, isPassword, isUsername, newSessionToken,
  SESSION_COOKIE, SESSION_MAX_AGE, sessionTokenHash, verifyPassword, withAuthAttempt,
} from "@/lib/auth-security";

export type AuthUser = { id: string; username: string };

function requestSessionHash(request: NextRequest): string | null {
  return sessionTokenHash(request.cookies.get(SESSION_COOKIE)?.value);
}

export async function currentUser(request: NextRequest): Promise<AuthUser | null> {
  const tokenHash = requestSessionHash(request);
  if (!tokenHash) return null;

  const result = await (await database()).query<AuthUser>(`
    SELECT chess_users.id, chess_users.username
    FROM chess_sessions JOIN chess_users ON chess_users.id = chess_sessions.user_id
    WHERE chess_sessions.token_hash = $1 AND chess_sessions.expires_at > now()
  `, [tokenHash]);
  return result.rows[0] ?? null;
}

async function issueSession(client: PoolClient, id: string, request: NextRequest): Promise<string> {
  const token = newSessionToken();
  await client.query(
    "DELETE FROM chess_sessions WHERE token_hash = $1 OR expires_at <= now()",
    [requestSessionHash(request)],
  );
  await client.query(`
    INSERT INTO chess_sessions (token_hash, user_id, expires_at)
    VALUES ($1, $2, now() + $3::integer * interval '1 second')
  `, [sessionTokenHash(token), id, SESSION_MAX_AGE]);
  return token;
}

export async function register(request: NextRequest, username: unknown, password: unknown) {
  if (!isUsername(username)) throw new AuthError(400, "Use 3–20 letters, digits, or underscores for your username.");
  if (!isPassword(password)) throw new AuthError(400, "Use a password between 8 and 128 characters.");

  return withAuthAttempt("register", username, async () => {
    const passwordHash = await hashPassword(password);
    return gameTransaction(async (client) => {
      const result = await client.query<AuthUser>(`
        INSERT INTO chess_users (id, username, password_hash) VALUES ($1, $2, $3)
        ON CONFLICT (username_key) DO NOTHING
        RETURNING id, username
      `, [randomUUID(), username, passwordHash]);
      const user = result.rows[0];
      if (!user) throw new AuthError(409, "Unable to register with that username.");
      return { user, token: await issueSession(client, user.id, request) };
    });
  });
}

const badCredentials = "Invalid username or password.";

export async function login(request: NextRequest, username: unknown, password: unknown) {
  if (!isUsername(username) || !isPassword(password)) throw new AuthError(401, badCredentials);

  return withAuthAttempt("login", username, async () => {
    const result = await (await database()).query<AuthUser & { password_hash: string }>(`
      SELECT id, username, password_hash FROM chess_users WHERE username_key = $1
    `, [username.toLowerCase()]);
    const account = result.rows[0];
    const matches = await verifyPassword(password, account?.password_hash);
    if (!account || !matches) throw new AuthError(401, badCredentials);

    const user = { id: account.id, username: account.username };
    const token = await gameTransaction((client) => issueSession(client, user.id, request));
    return { user, token };
  });
}

export async function logout(request: NextRequest): Promise<void> {
  const tokenHash = requestSessionHash(request);
  if (tokenHash) {
    await (await database()).query("DELETE FROM chess_sessions WHERE token_hash = $1", [tokenHash]);
  }
}
