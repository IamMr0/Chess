import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { Chess } from "chess.js";
import { DEFAULT_DIFFICULTY, levels } from "../lib/difficulty.ts";

const port = Number(process.env.CHESS_PORT ?? 3000);
const origin = new URL("http://127.0.0.1:" + port).origin;

async function api(path, cookie = "", body, expected = 200, source = origin) {
  const response = await fetch(origin + "/api" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { cookie, origin: source, "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(120_000),
  });
  const raw = await response.text();
  assert.ok([expected].flat().includes(response.status), `${path} returned ${response.status} ${raw.slice(0, 160)}`);
  const data = response.headers.get("content-type").includes("ndjson")
    ? raw.trim().split("\n").map((line) => JSON.parse(line)) : JSON.parse(raw);
  const header = response.headers.get("set-cookie");
  return { data, status: response.status, cookie: header?.split(";")[0], header };
}

const send = (path, ...args) => api("/games" + path, ...args);
const start = (mode) => send("", "", { mode });
function move(path, cookie, version, uci, expected = 200) {
  return send(path + "/move", cookie, {
    version, from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4],
  }, expected);
}

test("room ownership, simultaneous joins and moves, resignation and concurrent reviews", async () => {
  const { data, cookie: host } = await start("friend");
  const room = "/" + data.code;
  const join = () => send(room + "/join", "", {}, [200, 409]);
  const joined = await Promise.all([join(), join()]);
  assert.deepEqual(joined.map((r) => r.status).sort(), [200, 409]);
  const guest = joined.find((r) => r.cookie).cookie;
  assert.equal((await send(room + "/join", guest, {})).data.seat, "b");
  await move(room, guest, 1, "d2d4", 409);
  await move(room, "", 1, "d2d4", 403);
  const play = () => move(room, host, 1, "d2d4", [200, 409]);
  const played = await Promise.all([play(), play()]);
  assert.deepEqual(played.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await send(room, guest)).data.moves.length, 1);
  await send(room + "/review", guest, {}, 409);
  await move(room, guest, 2, "d7d5");
  await send(room + "/resign", host, { version: 2 }, 409);
  await send(room + "/resign", "", { version: 3 }, 403);
  await send(room + "/resign", host, { version: 3 }, 403, "https://unrelated.invalid");
  const finished = (await send(room + "/resign", guest, { version: 3 })).data;
  assert.equal(finished.result, "White wins by resignation");
  await move(room, host, 4, "c2c4", 409);
  await send(room + "/review", "", {}, 403);

  const review = async (cookie) => (await send(room + "/review", cookie, {})).data;
  const [white, black] = await Promise.all([review(host), review(guest)]);
  const report = (events) => events.find((e) => e.type === "review")?.review;
  assert.equal(report(white)?.seat, "w");
  assert.equal(report(black)?.seat, "b");
  assert.deepEqual(report(white).moves, report(black).moves);
  assert.deepEqual(Object.keys(white.at(-1).plans), ["w"]);
  assert.deepEqual(Object.keys(black.at(-1).plans), ["b"]);
  const cached = await review(host);
  assert.equal(cached[0].type, "review");
  assert.deepEqual(report(cached), report(white));
  assert.equal((await send("/recent", guest)).data[0].result, finished.result);
  assert.deepEqual((await send("/recent")).data, []);
  assert.equal((await send("/profile", host)).data.matches[0].status, "win");
  assert.equal((await send("/profile", guest)).data.matches[0].status, "loss");
  assert.equal((await send("/profile", guest)).data.stats.winRate, 0);
  assert.equal((await send("/profile")).data.stats.total, 0);
  await send("/profile?page=-1", host, undefined, 400);
});

test("local promotion validation, stale moves, pass-and-play resignation and refresh", async () => {
  const { data, cookie } = await start("local");
  const room = "/" + data.code;
  assert.equal(data.seat, "both");
  await move(room, cookie, 0, "e2e5", 400);
  await move(room, cookie, 0, "e2e4q", 400);
  const line = ["a2a4", "h7h5", "a4a5", "h5h4", "a5a6", "h4h3", "a6b7", "h3g2"];
  for (const [i, uci] of line.entries()) {
    const response = await move(room, cookie, i, uci);
    assert.equal(response.data.turn, i % 2 ? "w" : "b");
  }
  await move(room, cookie, 8, "b7a8", 400);
  await move(room, cookie, 8, "b7a8n");
  await move(room, cookie, 8, "b7a8q", 409);
  const saved = (await send(room, cookie)).data;
  assert.equal(saved.moves.at(-1).san, "bxa8=N");
  assert.equal(saved.version, 9);
  const result = await send(room + "/resign", cookie, { version: 9 });
  assert.equal(result.data.result, "White wins by resignation");
  assert.equal((await send(room, cookie)).data.status, "finished");
  const profile = (await send("/profile", cookie)).data;
  assert.equal(profile.stats.total, 1);
  assert.equal(profile.stats.winRate, null);
  assert.equal(profile.matches[0].result, result.data.result);
});

test("threefold repetition survives a fresh read and ends the game", async () => {
  const { data, cookie } = await start("local");
  const room = "/" + data.code;
  const cycle = ["g1f3", "g8f6", "f3g1", "f6g8"];
  for (const [i, uci] of cycle.concat(cycle).entries()) await move(room, cookie, i, uci);
  const game = (await send(room, cookie)).data;
  assert.equal(game.result, "Draw by threefold repetition");
  await move(room, cookie, game.version, "e2e4", 409);
});

const credentials = () => ({
  username: "Test_" + randomBytes(6).toString("hex"),
  password: randomBytes(18).toString("base64url"),
});

test("accounts can resume on another device and logout revokes only that session", async () => {
  const player = credentials();
  const name = { username: player.username };
  assert.deepEqual((await api("/auth/session")).data, { user: null });
  await api("/auth/register", "", player, 403, "https://unrelated.invalid");
  await api("/auth/register", "", { ...player, password: "short" }, 400);
  const registered = await api("/auth/register", "", player);
  assert.deepEqual(registered.data, { user: name });
  assert.match(registered.header, /HttpOnly/i);
  assert.match(registered.header, /SameSite=Strict/i);
  const first = registered.cookie;
  assert.deepEqual((await api("/auth/session", first)).data, { user: name });
  const alternateCase = { ...player, username: player.username.toLowerCase() };
  await api("/auth/register", "", alternateCase, 409);
  await api("/auth/login", "", { ...player, password: player.password + "x" }, 401);
  const started = await send("", first, { mode: "local" });
  assert.equal(started.cookie, undefined);
  assert.equal(started.data.accountSeat, true);
  const room = "/" + started.data.code;
  await move(room, first, 0, "e2e4");
  const other = await api("/auth/login", "", alternateCase);
  assert.deepEqual(other.data, { user: name });
  assert.notEqual(other.cookie, first);
  assert.equal((await send("/recent", other.cookie)).data[0].code, started.data.code);
  assert.equal((await send(room, other.cookie)).data.seat, "both");
  await api("/auth/logout", first, {}, 403, "https://unrelated.invalid");
  assert.equal((await send(room, first)).data.seat, "both");
  assert.match((await api("/auth/logout", first, {})).header, /max-age=0/i);
  assert.deepEqual((await api("/auth/session", first)).data, { user: null });
  assert.equal((await send(room, first)).data.seat, null);
  assert.deepEqual((await send("/recent", first)).data, []);
  await move(room, first, 1, "e7e5", 403);
  await send(room + "/review", first, {}, 403);
  await move(room, other.cookie, 1, "e7e5");
  await send(room + "/resign", other.cookie, { version: 2 });
  const events = (await send(room + "/review", other.cookie, {})).data;
  assert.equal(events.find((event) => event.type === "review").review.seat, "both");
  await api("/auth/logout", other.cookie, {});
});

test("account seats, guest seats and their histories stay separate on shared browsers", async () => {
  const guest = await start("friend");
  const guestRoom = "/" + guest.data.code;
  const player = credentials();
  const white = (await api("/auth/register", "", player)).cookie;
  const black = (await api("/auth/register", "", credentials())).cookie;
  const loggedIn = white + "; " + guest.cookie;
  const room = "/" + (await send("", loggedIn, { mode: "friend", rated: false })).data.code;
  assert.equal((await send("/recent", white)).data[0].status, "waiting");
  assert.equal((await send(room + "/join", white, {})).data.seat, "w");
  assert.equal((await send(room, black)).data.seat, null);
  const joined = await send(room + "/join", black, {});
  assert.equal(joined.data.status, "active");
  assert.equal(joined.data.accountSeat, true);
  assert.equal(joined.cookie, undefined);
  assert.equal((await send("/profile", loggedIn)).data.stats.total, 0);
  await send(room + "/join", guest.cookie, {}, 409);
  await move(room, black, 1, "e2e4", 409);
  await move(room, loggedIn, 1, "e2e4");
  await move(room, black, 2, "c7c5");
  assert.equal((await send("/recent", black)).data[0].seat, "b");
  await send(guestRoom + "/join", black, {});
  const continued = (await move(guestRoom, loggedIn, 1, "d2d4")).data;
  assert.equal(continued.accountSeat, false);
  assert.equal((await send(guestRoom, white)).data.seat, null);
  assert.deepEqual((await send("/recent", loggedIn)).data.map((g) => "/" + g.code), [room]);
  assert.deepEqual((await send("/recent", guest.cookie)).data.map((g) => "/" + g.code), [guestRoom]);
  const signedProfile = (await send("/profile", loggedIn)).data;
  assert.equal(signedProfile.username, player.username);
  assert.deepEqual(signedProfile.matches.map((g) => "/" + g.code), [room]);
  assert.equal(signedProfile.stats.active, 1);
  assert.equal(signedProfile.stats.winRate, null);
  assert.equal((await send("/profile", black)).data.matches.find((g) => "/" + g.code === room).opponent, player.username);
  await api("/auth/logout", white, {});
  await api("/auth/logout", black, {});
  assert.equal((await send(guestRoom, loggedIn)).data.seat, "w");
  assert.equal((await send(room, loggedIn)).data.seat, null);
  assert.deepEqual((await send("/profile", loggedIn)).data.matches.map((g) => "/" + g.code), [guestRoom]);
});

test("profile scores mate, resignation and repetition for both sides and keeps filters independent", async () => {
  const white = (await api("/auth/register", "", credentials())).cookie;
  const black = (await api("/auth/register", "", credentials())).cookie;
  async function play(line) {
    // Keep the default integration checks off the server's public standings.
    const room = "/" + (await send("", white, { mode: "friend", rated: false })).data.code;
    await send(room + "/join", black, {});
    for (const [index, uci] of line.entries()) {
      await move(room, index % 2 ? black : white, index + 1, uci);
    }
    return room;
  }
  const mate = await play(["f2f3", "e7e5", "g2g4", "d8h4"]);
  const cycle = ["g1f3", "g8f6", "f3g1", "f6g8"];
  await play(cycle.concat(cycle));
  const resigned = await play(["e2e4"]);
  await send(resigned + "/resign", black, { version: 2 });
  const history = (await send("/profile", white)).data;
  assert.deepEqual(history.stats, { total: 3, active: 0, scored: 3, wins: 1, losses: 1, draws: 1, winRate: 33.3 });
  assert.deepEqual(history.matches.map((game) => game.status), ["win", "draw", "loss"]);
  assert.equal(history.matches[1].result, "Draw by threefold repetition");
  assert.ok(history.matches.every((game) => game.seat === "w" && Date.parse(game.updatedAt)));
  const won = (await send("/profile?mode=friend&filter=win", black)).data;
  assert.deepEqual(won.stats, history.stats);
  assert.equal(won.matched, 1);
  assert.equal("/" + won.matches[0].code, mate);
  assert.equal(won.matches[0].seat, "b");
  assert.equal(won.matches[0].status, "win");
  assert.equal((await send("/profile?mode=bot", white)).data.matched, 0);
  await api("/auth/logout", white, {});
  await api("/auth/logout", black, {});
});

test("difficulty is validated before the server checks for a bot model", async () => {
  for (const difficulty of ["constructor", "unknown", 4, null]) {
    const result = await send("", "", { mode: "bot", difficulty }, 400);
    assert.match(result.data.error, /difficulty/);
  }
  await send("", "", { mode: "friend", difficulty: "expert" }, 400);
  assert.equal((await start("local")).data.difficulty, null);
});

test("an invite host can choose Black or get a random seat", async () => {
  await send("", "", { mode: "friend", side: "green" }, 400);
  await send("", "", { mode: "local", side: "b" }, 400);

  for (const side of ["b", "random"]) {
    const { data, cookie: host } = await send("", "", { mode: "friend", side });
    assert.ok(["w", "b"].includes(data.seat));
    if (side === "b") assert.equal(data.seat, "b");
    const room = "/" + data.code;
    const otherSeat = data.seat === "b" ? "w" : "b";
    const waiting = (await send(room)).data;
    assert.equal(waiting.status, "waiting");
    assert.equal(waiting.seat, null);
    assert.equal(waiting.openSeat, otherSeat);
    assert.equal((await send(room, host)).data.seat, data.seat);

    const joined = await send(room + "/join", "", {});
    assert.equal(joined.data.seat, otherSeat);
    assert.equal(joined.data.status, "active");
    assert.equal(joined.data.openSeat, null);
    const [white, black] = data.seat === "b" ? [joined.cookie, host] : [host, joined.cookie];
    await move(room, black, joined.data.version, "e2e4", 409);
    await move(room, white, joined.data.version, "e2e4");
    const reply = await move(room, black, joined.data.version + 1, "e7e5");
    assert.equal(reply.data.seat, "b");
    assert.equal(reply.data.moves.length, 2);
  }
});

test("the computer opens as White when the account plays Black", async (t) => {
  const catalog = (await api("/models")).data;
  const model = catalog.models.find((option) => option.installed)?.id;
  if (!model) return t.skip("Install an Ollama model to test bot play.");
  const user = (await api("/auth/register", "", credentials())).cookie;
  const { data } = await send("", user, { mode: "bot", model, side: "b" });
  const room = "/" + data.code;
  assert.equal(data.seat, "b");
  assert.equal(data.turn, "w");
  assert.equal(data.version, 0);
  await move(room, user, 0, "e2e4", 409);
  const opening = (await send(room + "/bot", user, { version: 0 })).data;
  assert.equal(opening.seat, "b");
  assert.equal(opening.turn, "b");
  assert.equal(opening.moves.length, 1);
  assert.deepEqual((await send(room + "/bot", user, { version: 0 })).data, opening);
  await send(room + "/bot", user, { version: 1 }, 409);

  const position = new Chess();
  position.move(opening.moves[0]);
  await move(room, user, 1, position.moves({ verbose: true })[0].lan);
  assert.equal((await send(room, user)).data.seat, "b");
  assert.equal((await send("/profile", user)).data.matches[0].seat, "b");
  await api("/auth/logout", user, {});
});

test("each level plays a legal reply and persists through reload and history", async (t) => {
  const catalog = (await api("/models")).data;
  const model = catalog.models.find((option) => option.installed)?.id;
  if (!model) return t.skip("Install an Ollama model to test bot play.");
  const user = (await api("/auth/register", "", credentials())).cookie;
  const defaults = await send("", user, { mode: "bot", model });
  assert.equal(defaults.data.difficulty, DEFAULT_DIFFICULTY);
  for (const difficulty of Object.keys(levels)) {
    const account = difficulty === "beginner" ? "" : user;
    const game = await send("", account, { mode: "bot", model, difficulty });
    const cookie = account || game.cookie;
    const room = "/" + game.data.code;
    assert.equal(game.data.difficulty, difficulty);
    await move(room, cookie, 0, "e2e4");
    await send(room + "/bot", "", { version: 1 }, 403);
    const next = (await send(room + "/bot", cookie, { version: 1 })).data;
    assert.equal(next.difficulty, difficulty);
    assert.equal(next.moves.length, 2);
    const position = new Chess();
    for (const move of next.moves) position.move(move);
    assert.equal(position.fen(), next.fen);
    assert.equal((await send(room, cookie)).data.difficulty, difficulty);
    assert.equal((await send("/recent", cookie)).data[0].difficulty, difficulty);
    assert.equal((await send("/profile", cookie)).data.matches[0].difficulty, difficulty);
    t.diagnostic(`${difficulty} (${model}) 1. e4 ${next.moves[1].san}`);
  }
  await send("/" + defaults.data.code + "/move", user, { version: 0, from: "e2", to: "e4" });
  await send("/" + defaults.data.code + "/resign", user, { version: 1 });
  const profile = (await send("/profile?mode=bot&filter=loss", user)).data;
  assert.equal(profile.stats.losses, 1);
  assert.equal(profile.matches[0].code, defaults.data.code);
  await api("/auth/logout", user, {});
});
