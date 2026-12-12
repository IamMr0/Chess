import assert from "node:assert/strict";
import test from "node:test";
import { ratingChangeFor, whiteEloDelta } from "../lib/elo.ts";

test("equal ratings yield 16 points for the winner and no change for a draw", () => {
  assert.equal(whiteEloDelta(1200, 1200, "w"), 16);
  assert.equal(whiteEloDelta(1200, 1200, "b"), -16);
  assert.equal(whiteEloDelta(1200, 1200, "draw"), 0);
});

test("expected score uses the 400-point scale and deltas are rounded", () => {
  assert.equal(whiteEloDelta(1600, 1200, "w"), 3);
  assert.equal(whiteEloDelta(1600, 1200, "b"), -29);
  assert.equal(whiteEloDelta(1600, 1200, "draw"), -13);
  assert.equal(whiteEloDelta(1200, 1600, "w"), 29);
  assert.equal(whiteEloDelta(1200, 1600, "draw"), 13);
  assert.equal(whiteEloDelta(200, 1200, "b"), 0);
});

const scored = { white_elo_before: 1600, black_elo_before: 1200, white_elo_delta: -13 };

test("rating changes use the viewer's starting rating and opposite deltas", () => {
  assert.deepEqual(ratingChangeFor("w", scored), { before: 1600, after: 1587, delta: -13 });
  assert.deepEqual(ratingChangeFor("b", scored), { before: 1200, after: 1213, delta: 13 });
});

test("spectators, local seats, and unscored games have no rating change", () => {
  assert.equal(ratingChangeFor(null, scored), null);
  assert.equal(ratingChangeFor("both", scored), null);
  assert.equal(ratingChangeFor("w", {
    white_elo_before: null, black_elo_before: null, white_elo_delta: null,
  }), null);
  assert.equal(ratingChangeFor("b", { ...scored, white_elo_delta: null }), null);
});

test("zero deltas are preserved for both seats", () => {
  const zero = { ...scored, white_elo_delta: 0 };
  assert.deepEqual(ratingChangeFor("w", zero), { before: 1600, after: 1600, delta: 0 });
  assert.deepEqual(ratingChangeFor("b", zero), { before: 1200, after: 1200, delta: 0 });
});
