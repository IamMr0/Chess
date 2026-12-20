import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

// Set CHESS_PORT to a local server backed by a fresh, disposable database.
// node --test tests/elo.integration.mjs
const port = process.env.CHESS_PORT?.trim();
const origin = `http://127.0.0.1:${port}`;

async function api(path, cookie = "", body, expected = 200) {
  const response = await fetch(origin + "/api" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { cookie, origin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  const raw = await response.text();
  assert.ok([expected].flat().includes(response.status),
    `${path} returned ${response.status} ${raw.slice(0, 160)}`);
  return {
    data: JSON.parse(raw),
    status: response.status,
    cookie: response.headers.get("set-cookie")?.split(";")[0],
  };
}

async function account(prefix) {
  const username = prefix + randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { data, cookie } = await api("/auth/register", "", { username, password });
  assert.deepEqual(data, { user: { username } });
  assert.ok(cookie, "Registration must establish a session");
  return { username, cookie };
}

const games = (path, ...args) => api("/games" + path, ...args);
const profile = async (cookie) => (await games("/profile", cookie)).data;
const leaderboard = async (cookie) => (await api("/leaderboard?page=1", cookie)).data;
const roomPath = (game) => `/${game.code}`;
const readGame = async (game, cookie) => (await games(roomPath(game), cookie)).data;
const join = (game, cookie) => games(roomPath(game) + "/join", cookie, {});
const resign = async (game, cookie) => (
  await games(roomPath(game) + "/resign", cookie, { version: game.version })
).data;

function move(game, cookie, uci, expected) {
  return games(roomPath(game) + "/move", cookie, {
    version: game.version, from: uci.slice(0, 2), to: uci.slice(2),
  }, expected);
}

function assertRating(game, rated, ratingChange = null) {
  assert.equal(game.rated, rated, `rated flag for ${game.code}`);
  assert.deepEqual(game.ratingChange, ratingChange, `rating change for ${game.code}`);
}

const change = (before, delta) => ({ before, after: before + delta, delta });

function player(account, rank, elo, wins, draws, losses) {
  return {
    username: account.username, rank, elo, wins, draws, losses,
    games: wins + draws + losses, page: rank === null ? null : 1,
  };
}

function match(history, game, status, rated, ratingChange) {
  const row = history.matches.find(({ code }) => code === game.code);
  assert.ok(row, `Profile history must contain ${game.code}`);
  assert.equal(row.status, status);
  assertRating(row, rated, ratingChange);
  return row;
}

async function ratedRoom(white, black, options = {}) {
  const hostsBlack = options.side === "b";
  const [host, guest] = hostsBlack ? [black, white] : [white, black];
  const { data: waiting } = await games("", host.cookie, { mode: "friend", ...options });
  assert.equal(waiting.status, "waiting");
  assertRating(waiting, true);
  const selfJoin = (await join(waiting, host.cookie)).data;
  assert.equal(selfJoin.seat, hostsBlack ? "b" : "w");
  assert.equal(selfJoin.status, "waiting");
  assertRating(selfJoin, true);
  const { data: active } = await join(waiting, guest.cookie);
  assert.equal(active.status, "active");
  assert.equal(active.seat, hostsBlack ? "w" : "b");
  assertRating(active, true);
  return active;
}

const knightCycle = ["g1f3", "g8f6", "f3g1", "f6g8"];

async function repeatPosition(game, white, black) {
  for (const [index, uci] of [...knightCycle, ...knightCycle].entries()) {
    game = (await move(game, index % 2 === 0 ? white.cookie : black.cookie, uci)).data;
    if (index < 7) {
      assert.equal(game.status, "active");
      assertRating(game, true);
    }
  }
  assert.equal(game.status, "finished");
  assert.equal(game.result, "Draw by threefold repetition");
  return game;
}

test("live Elo integration", {
  skip: port ? false : "Set CHESS_PORT to a local server with a fresh test database to opt in.",
}, async (t) => {
  assert.ok(/^\d+$/.test(port) && Number(port) >= 1 && Number(port) <= 65535,
    "CHESS_PORT must be a TCP port from 1 through 65535");
  const empty = await leaderboard();
  assert.equal(empty.total, 0, "Use a fresh database with an empty leaderboard");
  assert.deepEqual(empty.players, []);
  assert.equal(empty.viewer, null);
  await api("/leaderboard?page=0", "", undefined, 400);
  await api("/leaderboard?page=1.5", "", undefined, 400);
  await games("", "", { mode: "friend", rated: "yes" }, 400);
  await games("", "", { mode: "local", rated: true }, 400);

  const a = await account("EloA_");
  const b = await account("EloB_");
  // Mixed case distinguishes case-insensitive ordering from ASCII ordering.
  const zed = await account("Zed_");
  const ada = await account("ada_");
  const observer = await account("EloView_");
  const unranked = player(observer, null, 1200, 0, 0, 0);
  assert.deepEqual((await leaderboard(observer.cookie)).viewer, unranked);
  assert.deepEqual((await profile(observer.cookie)).rating, unranked);

  let beforeMate = await ratedRoom(a, b, { side: "b" });
  for (const [cookie, uci] of [[a.cookie, "f2f3"], [b.cookie, "e7e5"], [a.cookie, "g2g4"]]) {
    beforeMate = (await move(beforeMate, cookie, uci)).data;
    assert.equal(beforeMate.status, "active");
    assertRating(beforeMate, true);
  }
  assert.deepEqual(await leaderboard(a.cookie), { ...empty, viewer: player(a, null, 1200, 0, 0, 0) });
  match(await profile(a.cookie), beforeMate, "active", true, null);

  const checkmate = () => move(beforeMate, b.cookie, "d8h4", [200, 409]);
  const duplicateMate = await Promise.all([checkmate(), checkmate()]);
  assert.deepEqual(duplicateMate.map(({ status }) => status).sort(), [200, 409]);
  const mate = duplicateMate.find(({ status }) => status === 200).data;
  assert.equal(mate.status, "finished");
  assert.equal(mate.result, "Black wins by checkmate");
  assert.equal(mate.moves.length, 4);
  assertRating(mate, true, change(1200, 16));
  assertRating(await readGame(mate, a.cookie), true, change(1200, -16));
  for (const spectator of ["", observer.cookie]) {
    const view = await readGame(mate, spectator);
    assert.equal(view.seat, null);
    assertRating(view, true);
  }

  const unequalDraw = await repeatPosition(await ratedRoom(a, b), a, b);
  assertRating(unequalDraw, true, change(1216, -1));
  assertRating(await readGame(unequalDraw, a.cookie), true, change(1184, 1));
  const equalDraw = await repeatPosition(await ratedRoom(zed, ada, { rated: true }), zed, ada);
  assertRating(equalDraw, true, change(1200, 0));
  assertRating(await readGame(equalDraw, zed.cookie), true, change(1200, 0));

  const firstRoom = await ratedRoom(a, b);
  const secondRoom = await ratedRoom(b, a);
  const firstOpening = (await move(firstRoom, a.cookie, "e2e4")).data;
  const secondOpening = (await move(secondRoom, b.cookie, "d2d4")).data;
  const [firstResign, secondResign] = await Promise.all([
    resign(firstOpening, b.cookie), resign(secondOpening, b.cookie),
  ]);
  assert.equal(firstResign.result, "White wins by resignation");
  assert.equal(secondResign.result, "Black wins by resignation");
  const resignations = [firstResign, secondResign];
  assert.ok(resignations.every((game) => game.status === "finished" && game.ratingChange));
  // Either room can acquire the account locks first. The changes must form one chain.
  resignations.sort((left, right) => right.ratingChange.before - left.ratingChange.before);
  const [earlier, later] = resignations;
  assertRating(earlier, true, change(1215, -17));
  assertRating(later, true, change(1198, -16));
  assertRating(await readGame(earlier, a.cookie), true, change(1185, 17));
  assertRating(await readGame(later, a.cookie), true, change(1202, 16));

  const aRank = player(a, 1, 1218, 2, 1, 1);
  const bRank = player(b, 4, 1182, 1, 1, 2);
  const adaRank = player(ada, 2, 1200, 0, 1, 0);
  const zedRank = player(zed, 2, 1200, 0, 1, 0);
  const expectedBoard = { total: 4, page: 1, pages: 1, players: [aRank, adaRank, zedRank, bRank], viewer: null };

  const { data: casualWaiting } = await games("", a.cookie, { mode: "friend", rated: false });
  assertRating(casualWaiting, false);
  const { data: casualActive } = await join(casualWaiting, observer.cookie);
  assertRating(casualActive, false);
  const casual = await resign((await move(casualActive, a.cookie, "e2e4")).data, observer.cookie);
  assert.equal(casual.status, "finished");
  assertRating(casual, false);

  const { data: guestInvite } = await games("", a.cookie, { mode: "friend", rated: true });
  assert.equal(guestInvite.status, "waiting");
  assertRating(guestInvite, true);
  assertRating(await readGame(guestInvite, a.cookie), true);
  const { data: guestJoined, cookie: guest } = await join(guestInvite);
  assert.ok(guest, "Guest join must set a seat cookie");
  assert.equal(guestJoined.status, "active");
  assertRating(guestJoined, false);
  assertRating(await readGame(guestJoined, a.cookie), false);
  const guestGame = await resign((await move(guestJoined, a.cookie, "e2e4")).data, guest);
  assert.equal(guestGame.status, "finished");
  assertRating(guestGame, false);

  const { data: guestHost, cookie: host } = await games("", "", { mode: "friend", rated: true });
  assert.ok(host, "Guest host must receive a seat cookie");
  assertRating(guestHost, false);
  const { data: guestHostedActive } = await join(guestHost, observer.cookie);
  assertRating(guestHostedActive, false);
  const guestHosted = await resign((await move(guestHostedActive, host, "d2d4")).data, observer.cookie);
  assert.equal(guestHosted.status, "finished");
  assertRating(guestHosted, false);

  const { data: localStart } = await games("", observer.cookie, { mode: "local" });
  assertRating(localStart, false);
  const local = await resign((await move(localStart, observer.cookie, "e2e4")).data, observer.cookie);
  assert.equal(local.status, "finished");
  assertRating(local, false);

  assert.deepEqual(await leaderboard(), expectedBoard);
  const aHistory = await profile(a.cookie);
  const bHistory = await profile(b.cookie);
  const observerHistory = await profile(observer.cookie);
  assert.deepEqual(aHistory.rating, aRank);
  assert.deepEqual(bHistory.rating, bRank);
  assert.deepEqual(observerHistory.rating, unranked);
  assert.deepEqual(await leaderboard(a.cookie), { ...expectedBoard, viewer: aRank });
  assert.deepEqual(await leaderboard(ada.cookie), { ...expectedBoard, viewer: adaRank });
  assert.deepEqual(await leaderboard(observer.cookie), { ...expectedBoard, viewer: unranked });
  assert.equal(match(aHistory, mate, "loss", true, change(1200, -16)).opponent, b.username);
  assert.equal(match(bHistory, mate, "win", true, change(1200, 16)).opponent, a.username);
  match(aHistory, unequalDraw, "draw", true, change(1184, 1));
  match(bHistory, unequalDraw, "draw", true, change(1216, -1));
  match(await profile(ada.cookie), equalDraw, "draw", true, change(1200, 0));
  match(aHistory, earlier, "win", true, change(1185, 17));
  match(aHistory, later, "win", true, change(1202, 16));
  match(bHistory, earlier, "loss", true, change(1215, -17));
  match(bHistory, later, "loss", true, change(1198, -16));
  match(aHistory, casual, "win", false, null);
  match(aHistory, guestGame, "win", false, null);
  assert.deepEqual(observerHistory.matches.map(({ code }) => code).sort(),
    [casual.code, guestHosted.code, local.code].sort());
  match(observerHistory, casual, "loss", false, null);
  match(observerHistory, guestHosted, "loss", false, null);
  match(observerHistory, local, "finished", false, null);

  await t.test("bot games are unrated", async (botTest) => {
    const { data: catalog } = await api("/models");
    const model = catalog.models.find((option) => option.installed)?.id;
    if (!model) return botTest.skip("Install an Ollama model on the test server to check bot games.");
    const { data: botStart } = await games("", observer.cookie, { mode: "bot", model });
    assertRating(botStart, false);
    const bot = await resign((await move(botStart, observer.cookie, "e2e4")).data, observer.cookie);
    assert.equal(bot.status, "finished");
    assertRating(bot, false);
    const botHistory = await profile(observer.cookie);
    assert.deepEqual(botHistory.rating, unranked);
    match(botHistory, bot, "loss", false, null);
    assert.deepEqual(await leaderboard(), expectedBoard);
  });

  await t.test("ties across pages keep a stable order and an off-page viewer keeps their rank", async () => {
    const extra = [observer];
    for (let i = 0; i < 7; i++) extra.push(await account("Tie" + i + "_"));
    for (let i = 0; i < extra.length; i += 2) {
      const white = extra[i], black = extra[i + 1];
      await repeatPosition(await ratedRoom(white, black), white, black);
    }
    const first = await leaderboard(zed.cookie);
    const second = (await api("/leaderboard?page=2", zed.cookie)).data;
    assert.equal(first.total, 12);
    assert.equal(first.pages, 2);
    assert.equal(first.players.length, 10);
    assert.equal(second.players.length, 2);
    assert.equal(first.viewer.page, 2);
    assert.deepEqual(second.players[0], first.viewer);
    assert.equal(first.players.at(-1).rank, 2);
    assert.equal(second.players[0].rank, 2);
    assert.equal(second.players[1].rank, 12);
    assert.equal(new Set([...first.players, ...second.players].map((p) => p.username)).size, 12);
    assert.deepEqual((await api("/leaderboard?page=999", zed.cookie)).data, second);
  });
});
