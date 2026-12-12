import test from "node:test";
import assert from "node:assert/strict";
import { matchStatus, parseProfileQuery, profilePage } from "../lib/profile.ts";
import { guestProofs } from "../lib/seat-proof.ts";

const query = { mode: "all", filter: "all", page: 1 };

test("results belong to a specific side and local games award no personal points", () => {
  for (const seat of ["w", "b"]) {
    assert.equal(matchStatus(seat, seat), "win");
    assert.equal(matchStatus(seat, seat === "b" ? "w" : "b"), "loss");
    assert.equal(matchStatus(seat, "draw"), "draw");
  }
  for (const result of ["w", "b", "draw"]) assert.equal(matchStatus("both", result), "finished");
  for (const seat of ["w", "b", "both"]) assert.equal(matchStatus(seat, "active"), "active");
});

test("empty or unscored histories show no win rate, while losses and draws count", () => {
  const games = [{ status: "active" }, { status: "finished" }];
  assert.equal(profilePage([], query).stats.winRate, null);
  assert.equal(profilePage(games, query).stats.winRate, null);
  games.push({ status: "draw" }, { status: "loss" });
  assert.equal(profilePage(games, query).stats.winRate, 0);
  games.push({ status: "win" });
  assert.deepEqual(profilePage(games, query).stats, {
    total: 5, active: 1, wins: 1, draws: 1, losses: 1, scored: 3, winRate: 33.3,
  });
});

test("filters and pagination retain all-time results and reach games beyond the coach limit", () => {
  const games = Array.from({ length: 37 }, (_, code) => ({
    code, mode: code % 2 ? "friend" : "bot", status: code % 2 ? "active" : "win",
  }));
  const last = profilePage(games, { ...query, page: 4 });
  assert.equal(last.stats.total, 37);
  assert.equal(last.pages, 4);
  assert.deepEqual(last.matches, games.slice(30));
  const filtered = profilePage(games, { mode: "bot", filter: "finished", page: 2 });
  assert.deepEqual(filtered.stats, last.stats);
  assert.equal(filtered.matched, 19);
  assert.deepEqual(filtered.matches, games.slice(20).filter((game) => game.mode === "bot"));
  const none = profilePage(games, { mode: "friend", filter: "win", page: 99 });
  assert.equal(none.page, 1);
  assert.equal(none.matched, 0);
  assert.deepEqual(none.matches, []);
});

test("profile query and guest credentials reject invalid fields before reaching history", () => {
  assert.deepEqual(parseProfileQuery(new URLSearchParams()), query);
  for (const invalid of ["mode=toString", "filter=__proto__", "page=-1", "page=0", "page=10.5", "page=1e10"]) {
    assert.equal(parseProfileQuery(new URLSearchParams(invalid)), null);
  }
  const proof = guestProofs(new Map([
    ["ABCDEFGHJK", "x".repeat(43)], ["profile", "x".repeat(43)], ["BCDEFGHJKL", "short"],
  ]));
  assert.deepEqual(proof.codes, ["ABCDEFGHJK"]);
  assert.match(proof.hashes[0], /^[a-f0-9]{64}$/);
});
