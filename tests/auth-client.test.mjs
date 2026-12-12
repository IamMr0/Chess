import assert from "node:assert/strict";
import test from "node:test";
import { confirmAccountChange, requestAccount } from "../lib/auth-client.ts";

test("registration does not report sign-in when the browser dropped the cookie", async (t) => {
  const created = { username: "PlayerOne" };
  const fetch = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.cache, "no-store");
    if (url === "/api/auth/register") return Response.json({ user: created });
    assert.equal(url, "/api/auth/session");
    return Response.json({ user: null });
  });

  const expected = await requestAccount("register", { method: "POST" });
  const result = await confirmAccountChange("register", expected);
  assert.equal(result.user, null);
  assert.match(result.error, /Your account was created.*then log in/);
  assert.equal(fetch.mock.callCount(), 2);
});

test("confirmation uses the active cookie when another tab changes accounts", async (t) => {
  const active = { username: "PlayerTwo" };
  t.mock.method(globalThis, "fetch", async () => Response.json({ user: active }));

  const superseded = await confirmAccountChange("login", { username: "PlayerOne" });
  assert.deepEqual(superseded.user, active);
  assert.match(superseded.error, /confirm sign-in/);
  assert.deepEqual(await confirmAccountChange("login", active), { user: active, error: null });
});

test("logout confirmation distinguishes a cleared cookie from an unavailable session status", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ user: null }));
  assert.deepEqual(await confirmAccountChange("logout", null), { user: null, error: null });

  fetch.mock.mockImplementation(async () => Response.json({ error: "Unavailable" }, { status: 500 }));
  const unknown = await confirmAccountChange("logout", null);
  assert.equal(unknown.user, undefined);
  assert.match(unknown.error, /confirm that you were logged out/);
});

test("session reads can be canceled and stalled mutations time out", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(globalThis, "fetch", async (_url, { signal }) => {
    return new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });

  const controller = new AbortController();
  const session = requestAccount("session", { signal: controller.signal });
  controller.abort();
  await assert.rejects(session, /Couldn’t reach/);

  const mutation = requestAccount("logout", { method: "POST" });
  t.mock.timers.tick(20_000);
  await assert.rejects(mutation, /took too long/);
});
