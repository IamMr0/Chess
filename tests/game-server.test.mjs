import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { NextRequest } from "next/server.js";
import { tokenHash } from "../lib/seat-proof.ts";

const aliases = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/lib/")) {
      specifier = new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href;
    }
    return nextResolve(specifier === "next/server" ? "next/server.js" : specifier, context);
  },
});
const [{ POST: bot }, { POST: create }] = await Promise.all([
  import("../app/api/games/[code]/bot/route.ts"),
  import("../app/api/games/route.ts"),
]).finally(() => aliases.deregister());

const code = "ABCDEFGHJK";
const model = "qwen2.5:3b";
const token = "a".repeat(43);
const context = { params: Promise.resolve({ code }) };

function request(path, body, signal) {
  return new NextRequest(`http://chess.test/api/games${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `chess_seat_${code}=${token}` },
    body: JSON.stringify(body),
    signal,
  });
}

function useGameDatabase(t, options = {}) {
  const row = {
    code, mode: "bot", model, difficulty: null, rated: false, resigned: null,
    white_token_hash: tokenHash(token).toString("hex"),
    moves: [{ from: "e2", to: "e4", san: "e4" }], version: 1, bot_claim: null,
    ...options,
  };
  const query = t.mock.fn(async (sql, args) => {
    if (sql.startsWith("SELECT * FROM chess_games")) return { rows: [{ ...row }] };
    if (sql.startsWith("INSERT INTO chess_games")) {
      return { rows: [{ ...row, model: args[2], moves: [], version: 0 }] };
    }
    if (sql.includes("SET bot_claim = $2")) {
      if (row.bot_claim) return { rowCount: 0 };
      row.bot_claim = args[1];
      return { rowCount: 1 };
    }
    if (sql.includes("SET bot_claim = NULL")) {
      assert.equal(args[1], row.bot_claim);
      row.bot_claim = null;
      return { rowCount: 1 };
    }
    assert.ok(["BEGIN", "COMMIT", "ROLLBACK"].includes(sql), `Unexpected query ${sql}`);
  });
  const previous = globalThis.chessDatabase;
  const client = { query, release() {} };
  globalThis.chessDatabase = { schemaReady: Promise.resolve(), pool: { query, connect: async () => client } };
  t.after(() => { globalThis.chessDatabase = previous; });
  return { row, query };
}

for (const [name, expected] of [["disconnect", 499], ["deadline", 504]]) {
  test(`bot ${name} aborts model lookup and releases its claim`, async (t) => {
    const { row } = useGameDatabase(t);
    const controller = new AbortController();
    const deadline = new AbortController();
    if (name === "deadline") {
      const timeout = AbortSignal.timeout;
      t.mock.method(AbortSignal, "timeout", (ms) => ms === 75_000 ? deadline.signal : timeout(ms));
    }
    const lookup = t.mock.method(globalThis, "fetch", async (url, { signal }) => {
      assert.equal(url.pathname, "/api/tags");
      assert.ok(row.bot_claim);
      (name === "deadline" ? deadline : controller).abort();
      assert.equal(signal.aborted, true);
      signal.throwIfAborted();
    });

    const response = await bot(request(`/${code}/bot`, { version: 1 }, controller.signal), context);
    assert.equal(response.status, expected);
    assert.equal(lookup.mock.callCount(), 1);
    assert.equal(row.bot_claim, null);
    assert.equal(row.moves.length, 1);
  });
}

test("a waiting bot request leaves the current owner's lease in place", async (t) => {
  const { row, query } = useGameDatabase(t, { bot_claim: "other-request" });
  const controller = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => controller.signal);
  const response = bot(request(`/${code}/bot`, { version: 1 }), context);
  await new Promise(setImmediate);
  controller.abort();
  assert.equal((await response).status, 200);
  assert.equal(row.bot_claim, "other-request");
  assert.ok(query.mock.calls.some(({ arguments: [sql] }) => sql.includes("SET bot_claim = $2")));
  assert.ok(query.mock.calls.every(({ arguments: [sql] }) => !sql.includes("SET bot_claim = NULL")));
});

test("a blank default model setting falls back to the installed default", async (t) => {
  const { query } = useGameDatabase(t);
  const previous = process.env.OLLAMA_MODEL;
  process.env.OLLAMA_MODEL = " ";
  t.after(() => {
    if (previous === undefined) delete process.env.OLLAMA_MODEL;
    else process.env.OLLAMA_MODEL = previous;
  });
  const lookup = t.mock.method(globalThis, "fetch", async () => Response.json({ models: [{ name: model }] }));
  const response = await create(request("", { mode: "bot" }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).model, model);
  assert.equal(lookup.mock.callCount(), 1);
  const insert = query.mock.calls.find(({ arguments: [sql] }) => sql.startsWith("INSERT INTO chess_games"));
  assert.equal(insert.arguments[1][2], model);
});
