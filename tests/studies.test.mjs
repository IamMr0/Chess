import assert from "node:assert/strict";
import test from "node:test";
import { Chess } from "chess.js";
import { highlightedMove, lessons, puzzles, solvesStep, startingBoard } from "../lib/studies.ts";

const studies = [...lessons, ...puzzles];
test("lesson and puzzle progress keys are unique and URL-safe", () => {
  assert.equal(new Set(studies.map(({ slug }) => slug)).size, studies.length);
  for (const { slug } of studies) assert.match(slug, /^[a-z]+(?:-[a-z]+)*$/);
});

for (const study of studies) {
  test(`${study.slug} has a playable solution through every step and scripted reply`, () => {
    const initial = startingBoard(study);
    function verify(board, index) {
      const step = study.steps[index];
      assert.equal(board.turn(), initial.turn());
      assert.equal(board.isGameOver(), false);
      const opponent = board.turn() === "w" ? "b" : "w";
      const king = board.findPiece({ type: "k", color: opponent })[0];
      assert.equal(board.isAttacked(king, board.turn()), false, "The previous player left their king in check");
      const solutions = board.moves().filter((san) => solvesStep(step, san));
      assert.ok(solutions.length, step.task);
      const highlight = highlightedMove(board, step);
      assert.ok(highlight, `No legal highlight for: ${step.task}`);
      assert.ok(solutions.includes(highlight.san));
      const highlighted = new Chess(board.fen()).move({
        from: highlight.from, to: highlight.to, promotion: highlight.promotion,
      });
      assert.equal(highlighted.san, highlight.san);
      if (step.answers !== "mate") assert.deepEqual(new Set(solutions), new Set(step.answers));
      for (const san of solutions) {
        const next = new Chess(board.fen());
        next.move(san);
        if (step.answers === "mate") assert.ok(next.isCheckmate());
        if (step.reply) next.move(step.reply);
        if (index + 1 < study.steps.length) verify(next, index + 1);
      }
    }
    verify(initial, 0);
  });
}

test("Mate or stalemate highlights Qb7# and accepts every mating move", () => {
  const study = lessons.find(({ slug }) => slug === "mate-or-stalemate");
  const [step] = study.steps;
  const position = startingBoard(study);
  const highlight = highlightedMove(position, step);
  assert.equal(highlight?.san, "Qb7#");
  assert.equal(highlight.to, "b7");
  assert.equal(highlight.from, "c7");

  const accepted = position.moves().filter((san) => {
    const result = new Chess(position.fen());
    result.move(san);
    const solves = solvesStep(step, san);
    assert.equal(solves, result.isCheckmate(), san);
    return solves;
  });
  assert.deepEqual(accepted.sort(), ["Qa7#", "Qb7#", "Qc8#", "Qd8#"]);
  const stalemate = position.move("Qd6");
  assert.ok(position.isStalemate());
  assert.equal(solvesStep(step, stalemate.san), false);
});

test("the underpromotion exercise distinguishes stalemate from a winning rook ending", () => {
  const puzzle = puzzles.find(({ slug }) => slug === "underpromotion");
  const highlight = highlightedMove(startingBoard(puzzle), puzzle.steps[0]);
  assert.equal(highlight?.promotion, "r");
  const queen = startingBoard(puzzle);
  queen.move("c8=Q");
  assert.ok(queen.isStalemate());
  const rook = startingBoard(puzzle);
  rook.move("c8=R");
  assert.equal(rook.isGameOver(), false);
  for (const san of ["c8=B", "c8=N"]) {
    const board = startingBoard(puzzle);
    const move = board.move(san);
    assert.ok(board.isInsufficientMaterial(), san);
    assert.equal(solvesStep(puzzle.steps[0], move.san), false);
  }
});
