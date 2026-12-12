import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  createAuthAttemptLimiter,
  hashPassword,
  isPassword,
  isUsername,
  newSessionToken,
  sessionTokenHash,
  verifyPassword,
} from "../lib/auth-security.ts";

test("validates username format and counts password characters without trimming", () => {
  for (const username of ["Ab_", "guest123", "a".repeat(20)]) assert.equal(isUsername(username), true);
  for (const username of [null, "ab", "a".repeat(21), " foo", "foo\n", "a-b", "élo"]) {
    assert.equal(isUsername(username), false);
  }

  for (const password of ["  pass  ", " ".repeat(8), "♟".repeat(128), "😀".repeat(128)]) {
    assert.equal(isPassword(password), true);
  }
  for (const password of [false, "x".repeat(7), "x".repeat(129), "😀".repeat(7), "1234567\ud800"]) {
    assert.equal(isPassword(password), false);
  }
});

test("password hashes are salted and verify only the exact password", async () => {
  const password = "  pass phrase  ";
  const first = await hashPassword(password);
  const second = await hashPassword(password);
  assert.match(first, /^scrypt-v1\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.notEqual(first.split("$")[1], second.split("$")[1]);
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword(password, second), true);
  assert.equal(await verifyPassword(password.trim(), first), false);
  assert.equal(await verifyPassword(password), false);
  assert.equal(await verifyPassword(password, "scrypt-v1$broken"), false);
});

test("session tokens use 32 random bytes and SHA-256 storage keys", () => {
  const token = newSessionToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(Buffer.from(token, "base64url").length, 32);
  assert.notEqual(token, newSessionToken());
  assert.equal(sessionTokenHash(token), createHash("sha256").update(token).digest("hex"));
  for (const malformed of [undefined, "", token.slice(1), token + "=", token.slice(1) + "\n"]) {
    assert.equal(sessionTokenHash(malformed), null);
  }
});

test("authentication limits case-insensitive login attempts and bounds global attempts", async () => {
  let now = 1;
  const run = createAuthAttemptLimiter(() => now);
  const accept = async () => "ok";

  for (let n = 0; n < 8; n++) assert.equal(await run("login", "Player", accept), "ok");
  await assert.rejects(run("login", "pLaYeR", accept), { status: 429, retryAfter: 60 });
  for (let n = 8; n < 60; n++) await run("login", `Player_${n}`, accept);
  await assert.rejects(run("login", "AnotherPlayer", accept), { status: 429 });

  for (let n = 0; n < 12; n++) await run("register", `Player_${n}`, accept);
  await assert.rejects(run("register", "AnotherPlayer", accept), { status: 429 });

  now += 60_000;
  assert.equal(await run("login", "player", accept), "ok");
  assert.equal(await run("register", "AnotherPlayer", accept), "ok");
});

test("registration and login share two concurrent slots and release them after errors", async () => {
  const run = createAuthAttemptLimiter();
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  const registration = run("register", "PlayerOne", () => first.promise);
  const login = run("login", "PlayerTwo", () => second.promise);

  await assert.rejects(run("login", "PlayerThree", async () => {}), { status: 429, retryAfter: 1 });
  first.reject(new Error("failure"));
  await assert.rejects(registration, /failure/);
  assert.equal(await run("login", "PlayerThree", async () => "ok"), "ok");
  second.resolve();
  await login;
});
