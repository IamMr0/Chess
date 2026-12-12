import assert from "node:assert/strict";
import test from "node:test";
import { Chess } from "chess.js";
import { coachPlan } from "../lib/coach.ts";
import { canReview } from "../lib/game-types.ts";
import { analyzeMoves } from "../lib/review.ts";
import { moveLabel, priorities, topics } from "../lib/review-types.ts";
import { lessons, puzzles } from "../lib/studies.ts";

const cp = (value, ...line) => ({ score: { type: "cp", value }, line });
const mate = (value, ...line) => ({ score: { type: "mate", value }, line });
function history(...sans) {
  const board = new Chess();
  return sans.map((san) => board.move(san));
}
function reviewLast(moves, before, after) {
  const earlier = moves.slice(0, -1).map((move) => cp(0, move.lan));
  return analyzeMoves(moves, [...earlier, before, after]).at(-1);
}
const fool = analyzeMoves(history("f3", "e5", "g4", "Qh4#"), [
  cp(30, "e2e4"), cp(80, "e7e5"), cp(-80, "e2e4", "g8f6"),
  mate(1, "d8h4"), mate(0),
]);

test("identifies a blunder, winning reply and legal alternative with scores for the mover", () => {
  assert.equal(fool[2].grade, "Blunder");
  assert.equal(fool[2].topic, "safety");
  assert.match(fool[2].why, /Black.*Qh4#/);
  assert.deepEqual(fool[2].after, { type: "mate", value: -1 });
  assert.deepEqual(fool[2].best, ["e4", "Nf6"]);
  assert.match(fool[2].idea, /Qh4\+.*g3/);
  assert.equal(new Chess(fool[2].fen).move("g4").san, "g4");
  assert.deepEqual(fool[3].after, { type: "mate", value: 0 });
  assert.equal(fool[3].grade, "Best");
  assert.equal(moveLabel(fool[3]), "2…Qh4#");
  assert.deepEqual(priorities(fool).map((m) => m.ply), [3, 1]);
});

test("gives full credit for checkmate when Stockfish selected a different mate", () => {
  const moves = history("e4", "e5", "Bc4", "Nc6", "Qh5", "Nce7", "Qxf7#");
  const move = reviewLast(moves, mate(1, "c4f7"), mate(0));
  assert.deepEqual(move.best, ["Bxf7#"]);
  assert.deepEqual(move.reply, []);
  assert.deepEqual(move.after, { type: "mate", value: 0 });
  assert.equal(move.grade, "Best");
  assert.equal(move.impact, 0);
  assert.match(move.why, /You found checkmate/);
});

test("counts mate from the position after the move and explains a quiet missed mate", () => {
  const setup = (
    "f4 a5 a4 b5 Nc3 Ba6 Nxb5 Bxb5 axb5 e5 fxe5 Qh4+ g3 Kd8 gxh4 Ne7 Rxa5 Rxa5 Bg2 Rxb5 " +
    "h5 Rxb2 Bxb2 f6 h6 gxh6 exf6 Nbc6 Qc1 Nd4 Ba3 Nd5 Bxd5 Ke8 e3 Bxa3 Qxa3 Nf3+ Nxf3 d6"
  ).split(" ");
  // The quiet bishop move leaves a mate in one after every Black reply.
  const best = mate(2, "d5e6", "e8f8", "a3a8");
  const kept = reviewLast(history(...setup, "Be6"), best, mate(-1, "e8f8", "a3a8"));
  assert.deepEqual(kept.before, { type: "mate", value: 2 });
  assert.deepEqual(kept.after, { type: "mate", value: 1 });
  assert.deepEqual(kept.best, ["Be6", "Kf8", "Qa8#"]);

  const missed = reviewLast(history(...setup, "Bf7+"), best, cp(100, "e8f7"));
  assert.equal(missed.topic, "mate");
  assert.deepEqual(missed.reply, ["Kxf7"]);
  assert.match(missed.why, /After Bf7\+, it no longer finds a forced mate/);
  assert.match(missed.idea, /^Be6/);
  assert.doesNotMatch(missed.idea, /avoids that capture|defense/);
});

test("uses the replay to recognize stalemate and threefold repetition", () => {
  const stalemate = history(...(
    "e3 a5 Qh5 Ra6 Qxa5 h5 Qxc7 Rah6 h4 f6 Qxd7+ Kf7 Qxb7 Qd3 Qxb8 Qh7 Qxc8 Kg6 Qe6"
  ).split(" "));
  const draw = reviewLast(stalemate, cp(800, "c8d8"), cp(0));
  assert.equal(draw.topic, "draw");
  assert.equal(draw.grade, "Blunder");
  assert.match(draw.why, /draw by stalemate/);

  const repetition = history("Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8");
  const repeated = reviewLast(repetition, cp(0, "f6g8"), cp(0));
  assert.equal(repeated.topic, "draw");
  assert.equal(repeated.grade, "Best");
  assert.match(repeated.why, /draw by threefold repetition/);
});

test("does not call a playable position a draw when the reply line is empty", () => {
  for (const score of [0, 400]) {
    const move = reviewLast(history("a3"), cp(score, "e2e4"), cp(0));
    assert.notEqual(move.topic, "draw");
    assert.doesNotMatch(move.why, /draw|stalemate/);
  }
});

test("ends suggested lines at threefold repetition using the actual move history", () => {
  const moves = history("Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "h6");
  const evaluations = moves.map((move) => cp(0, move.lan));
  evaluations[7] = cp(0, "f6g8", "e2e4");
  const reviewed = analyzeMoves(moves, [...evaluations, cp(0, "d2d4")]);
  assert.deepEqual(reviewed[6].reply, ["Ng8"]);
  assert.deepEqual(reviewed[7].best, ["Ng8"]);
  assert.deepEqual(reviewed[7].reply, ["d4"]);
  assert.equal(reviewed[7].played, "h6");
  assert.notEqual(reviewed[7].topic, "draw");
});

test("does not claim a capture was missed when the player took the same piece", () => {
  const move = reviewLast(history("e4", "a6", "Nc3", "d5", "exd5"), cp(200, "c3d5"), cp(200, "g8f6"));
  assert.deepEqual(move.best, ["Nxd5"]);
  assert.equal(move.reply[0], "Nf6");
  assert.equal(move.grade, "Blunder");
  assert.doesNotMatch(move.why, /passed up a capture/);
});

test("scores a black error in the right direction and never flags the top move for search noise", () => {
  const [white, black] = analyzeMoves(history("e4", "f6"), [
    cp(90, "e2e4"), cp(60, "e7e5"), cp(100, "d2d4"),
  ]);
  assert.equal(white.grade, "Best");
  assert.equal(black.after.value, -100);
  assert.equal(black.grade, "Mistake");
});

test("recognizes a missed mate, a missed defense, and a material threat", () => {
  const missed = analyzeMoves(history("f3", "e5", "g4", "d5"), [
    cp(25, "e2e4"), cp(80, "e7e5"), cp(-80, "e2e4"), mate(1, "d8h4"), cp(-100, "e2e3"),
  ]);
  assert.equal(missed[3].topic, "mate");
  assert.equal(missed[3].grade, "Blunder");
  assert.equal(missed[2].reply[0], "Qh4#");
  const material = analyzeMoves(history("e4", "e5", "Qh5", "Nc6", "Qg6"), [
    cp(0, "e2e4"), cp(0, "e7e5"), cp(0, "g1f3"), cp(0, "b8c6"), cp(0, "f1c4"), cp(800, "h7g6"),
  ]).at(-1);
  assert.equal(material.topic, "material");
  assert.match(material.why, /queen on g6/);
});

test("dampens swings in one-sided games and rejects incomplete analysis", () => {
  for (const [value, expected] of [[1000, "Inaccuracy"], [1500, "Good"], [-1500, "Good"]]) {
    const [move] = analyzeMoves(history("a3"), [cp(value, "e2e4"), cp(500 - value, "e7e5")]);
    assert.equal(move.grade, expected);
  }
  assert.throws(() => analyzeMoves(history("e4"), []), /Incomplete/);
  assert.throws(() => analyzeMoves(history("e4"), [cp(0, "a1h8"), cp(0, "e7e5")]));
});

test("review access requires a player and moves, and protects live two-player games", () => {
  for (const mode of ["local", "friend", "bot"]) {
    const game = { seat: mode === "local" ? "both" : "w", mode, status: "active" };
    assert.equal(canReview(game, 1), mode === "bot");
    assert.equal(canReview({ ...game, status: "finished" }, 1), true);
    assert.equal(canReview({ ...game, status: "finished" }, 0), false);
    assert.equal(canReview({ ...game, status: "finished", seat: null }, 4), false);
  }
});

test("coach constrains the model to observed themes and uses a valid local plan on failure", async () => {
  const signal = new AbortController().signal;
  const white = fool.filter((move) => move.color === "w");
  const installed = async () => new Set(["qwen3:8b", "gemma3:1b"]);
  const decision = await coachPlan(white, "qwen3:8b", signal, { installed, generate: async (path, init) => {
    const json = JSON.parse(init.body);
    assert.equal(path, "/api/generate");
    assert.equal(json.think, false);
    assert.match(json.prompt, /2\.g4/);
    assert.ok(json.format.properties.plan.enum.includes("safety1"));
    assert.ok(!json.format.properties.plan.enum.includes("development0"));
    assert.ok(!json.format.properties.plan.enum.includes("mate0"));
    return Response.json({ response: '{"plan":"safety1"}' });
  }});
  assert.deepEqual(decision, { topic: "safety", habit: 1, model: "Qwen3 8B" });
  for (const response of ["bad", '{"plan":"mate0"}', null]) {
    const plan = await coachPlan(white, null, signal, { installed, generate: async () => Response.json({ response }) });
    assert.deepEqual(plan, { topic: "safety", habit: 0, model: null });
  }
  const fallback = await coachPlan(white, null, signal, { installed: async () => new Set() });
  assert.equal(fallback.model, null);
  assert.equal(fallback.topic, "safety");
});

test("all recommended drills exist", () => {
  for (const topic of Object.values(topics)) {
    const study = (topic.lesson ? lessons : puzzles).find((s) => s.slug === (topic.lesson ?? topic.puzzle));
    assert.equal(study?.title, topic.exercise);
  }
});
