import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "chess_session";
export const SESSION_MAX_AGE = 14 * 24 * 60 * 60;

export class AuthError extends Error {
  readonly status: number;
  readonly retryAfter?: number;

  constructor(status: number, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export function isUsername(value: unknown): value is string {
  return typeof value === "string" && value.length >= 3 && value.length <= 20 && !/[^A-Za-z0-9_]/.test(value);
}

export function isPassword(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 256 || !value.isWellFormed()) return false;
  const length = [...value].length;
  return length >= 8 && length <= 128;
}

// OWASP Password Storage Cheat Sheet's 32 MiB scrypt profile.
const scryptOptions = { N: 2 ** 15, r: 8, p: 3, maxmem: 40 * 1024 * 1024 };
const passwordHashPattern = /^scrypt-v1\$([0-9a-f]{32})\$([0-9a-f]{64})$/;
const dummySalt = randomBytes(16);
const dummyDigest = Buffer.alloc(32);

function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, scryptOptions, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const digest = await derivePassword(password, salt);
  return `scrypt-v1$${salt.toString("hex")}$${digest.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash?: string): Promise<boolean> {
  const parsed = passwordHashPattern.exec(storedHash ?? "");
  // Apply the same KDF cost even when login did not find a user.
  const salt = parsed ? Buffer.from(parsed[1], "hex") : dummySalt;
  const expected = parsed ? Buffer.from(parsed[2], "hex") : dummyDigest;
  const matches = timingSafeEqual(await derivePassword(password, salt), expected);
  return parsed !== null && matches;
}

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function sessionTokenHash(token: string | undefined): string | null {
  if (!token || token.length !== 43 || /[^A-Za-z0-9_-]/.test(token)) return null;
  return createHash("sha256").update(token).digest("hex");
}

export function createAuthAttemptLimiter(now = Date.now) {
  const minute = 60_000;
  let windowEnds = 0;
  let registrations = 0;
  let logins = 0;
  let inFlight = 0;
  const loginByUsername = new Map<string, number>();

  return async function run<T>(kind: "login" | "register", username: string, operation: () => Promise<T>) {
    const time = now();
    if (time >= windowEnds) {
      windowEnds = time + minute;
      registrations = 0;
      logins = 0;
      loginByUsername.clear();
    }

    // Two active attempts cap scrypt memory use and leave libuv threads available.
    if (inFlight >= 2) throw new AuthError(429, "Authentication is busy. Try again shortly.", 1);

    const usernameKey = username.toLowerCase();
    const usernameLogins = loginByUsername.get(usernameKey) ?? 0;
    if (kind === "register" ? registrations >= 12 : logins >= 60 || usernameLogins >= 8) {
      throw new AuthError(429, "Too many attempts. Try again shortly.", Math.ceil((windowEnds - time) / 1000));
    }

    if (kind === "register") {
      registrations++;
    } else {
      logins++;
      loginByUsername.set(usernameKey, usernameLogins + 1);
    }
    inFlight++;
    try {
      return await operation();
    } finally {
      inFlight--;
    }
  };
}

const globalAuth = globalThis as typeof globalThis & {
  chessAuthAttemptLimiter?: ReturnType<typeof createAuthAttemptLimiter>;
};

// Share the limit across Next.js route bundles in the same Node process.
export const withAuthAttempt = (globalAuth.chessAuthAttemptLimiter ??= createAuthAttemptLimiter());
