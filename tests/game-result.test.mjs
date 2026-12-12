import assert from "node:assert/strict";
import test from "node:test";
import { Chess } from "chess.js";
import { gameResult, historicalResult } from "../lib/game-result.ts";

function recordedMoves(...notation) {
  const chess = new Chess();
  return notation.map((san) => {
    const move = chess.move(san);
    return { from: move.from, to: move.to, san: move.san, promotion: move.promotion };
  });
}

test("empty and unfinished histories are active", () => {
  const active = { outcome: "active", result: null };
  assert.deepEqual(historicalResult([], null), active);
  assert.deepEqual(historicalResult(recordedMoves("e4", "e5"), null), active);
});

test("resignation credits the opposing side", () => {
  const moves = recordedMoves("e4");
  assert.deepEqual(historicalResult(moves, "w"), {
    outcome: "b",
    result: "Black wins by resignation",
  });
  assert.deepEqual(historicalResult(moves, "b"), {
    outcome: "w",
    result: "White wins by resignation",
  });
});

test("replays Black's checkmate", () => {
  const moves = recordedMoves("f3", "e5", "g4", "Qh4#");
  assert.deepEqual(historicalResult(moves, null), {
    outcome: "b",
    result: "Black wins by checkmate",
  });
});

test("replays White's checkmate", () => {
  const moves = recordedMoves("e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6", "Qxf7#");
  assert.deepEqual(historicalResult(moves, null), {
    outcome: "w",
    result: "White wins by checkmate",
  });
});

test("replay detects the third occurrence of a position", () => {
  const moves = recordedMoves("Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8");
  assert.deepEqual(historicalResult(moves.slice(0, -1), null), {
    outcome: "active",
    result: null,
  });
  assert.deepEqual(historicalResult(moves, null), {
    outcome: "draw",
    result: "Draw by threefold repetition",
  });
});

test("detects a stalemate", () => {
  const board = new Chess("k7/8/1QK5/8/8/8/8/8 b - - 0 1");
  assert.deepEqual(gameResult(board, null), {
    outcome: "draw",
    result: "Draw by stalemate",
  });
});

test("detects a draw by insufficient material", () => {
  const board = new Chess("k7/8/2K5/8/8/8/8/8 w - - 0 1");
  assert.deepEqual(gameResult(board, null), {
    outcome: "draw",
    result: "Draw by insufficient material",
  });
});

test("detects a draw at the fifty-move threshold", () => {
  const board = new Chess("k7/8/2K5/8/8/8/8/R7 w - - 99 51");
  assert.deepEqual(gameResult(board, null), { outcome: "active", result: null });
  board.move("Rb1");
  assert.deepEqual(gameResult(board, null), {
    outcome: "draw",
    result: "Draw by fifty-move rule",
  });
});
