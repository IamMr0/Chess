import { Chess, type Move } from "chess.js";
import type { EngineScore } from "./engine.ts";
import type { GameMove } from "./game-types.ts";
import { flagged, type Grade, type ReviewMove, type Topic } from "./review-types.ts";

type Evaluation = { score: EngineScore; line: string[] };
const names = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

// Change perspective while keeping the distance from the position being scored.
function moverScore(score: EngineScore): EngineScore {
  return { type: score.type, value: -score.value || 0 };
}

function winningMate(score: EngineScore) { return score.type === "mate" && score.value > 0; }
function losingMate(score: EngineScore) { return score.type === "mate" && score.value < 0; }

// Dampen swings in already one-sided games. These are review heuristics,
// not a rating or a calibrated win probability.
function strength(score: EngineScore) {
  return score.type === "mate" ? 440 * Math.sign(score.value) : 400 * Math.tanh(score.value / 400);
}

function assess(best: boolean, before: EngineScore, after: EngineScore): { grade: Grade; impact: number } {
  if (best) return { grade: "Best", impact: 0 };
  let impact = Math.max(0, Math.round(strength(before) - strength(after)));
  if (!losingMate(before) && losingMate(after)) impact = Math.max(impact, 240);
  if (winningMate(before) && !winningMate(after)) impact = Math.max(impact, 80);
  const grade = impact >= 200 ? "Blunder" : impact >= 100 ? "Mistake" : impact >= 55 ? "Inaccuracy" : "Good";
  return { grade, impact };
}

function variation(board: Chess, line: string[]) {
  const moves: Move[] = [];
  try {
    for (const uci of line) {
      if (board.isGameOver()) break;
      moves.push(board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }));
    }
    return moves;
  } finally {
    for (const _ of moves) board.undo();
  }
}

function moveIdea(move: Move) {
  const label = move.san;
  if (label.endsWith("#")) return `${label} delivers checkmate. The king has no legal escape and the check cannot be stopped.`;
  if (move.isKingsideCastle() || move.isQueensideCastle()) return `${label} gets your king out of the center and brings the rook into play.`;
  if (move.promotion) return `${label} turns your pawn into a ${names[move.promotion]}.`;
  if (move.captured) return `${label} takes the ${names[move.captured]}${move.isEnPassant() ? " en passant" : " on " + move.to}${label.endsWith("+") ? " with check" : ""}.`;
  if (label.endsWith("+")) return `${label} checks the king, forcing an immediate response.`;
  const board = new Chess(move.after);
  const attacks = board.board().flat().filter((piece) => piece && piece.color !== move.color &&
    board.attackers(piece.square, move.color).includes(move.to));
  const target = ["q", "r", "b", "n", "p"].map((type) => attacks.find((piece) => piece?.type === type)).find(Boolean);
  if (target) return `${label} puts pressure on the ${names[target.type]} on ${target.square}.`;
  const center = (["d4", "e4", "d5", "e5"] as const).filter((square) => board.attackers(square, move.color).includes(move.to));
  if (center.length) return `${label} brings the ${names[move.piece]} to ${move.to}, controlling ${center.join(" and ")}.`;
  if (move.piece === "p") return `${label} advances the pawn from ${move.from} to ${move.to}. Compare the squares it protects with those it leaves behind.`;
  return `${label} moves your ${names[move.piece]} from ${move.from} to ${move.to}. Compare the opponent’s replies on the board.`;
}

// Test the exact threat on the alternative board before claiming a defense.
function defensiveIdea(best: Move, threat: Move) {
  if (best.san.endsWith("#")) return moveIdea(best);
  const board = new Chess(best.after);
  const sameReply = board.moves({ verbose: true }).find((move) => move.lan === threat.lan);
  if (threat.san.endsWith("#")) {
    const check = threat.san.slice(0, -1);
    if (!sameReply) return `${best.san} prevents ${check}. The move would no longer be legal.`;
    if (sameReply.san.endsWith("#")) return moveIdea(best);
    if (!sameReply.san.endsWith("+")) return `After ${best.san}, ${sameReply.san} would no longer give check.`;
    board.move(sameReply);
    const defenses = board.moves();
    if (defenses.length === 1) return `After ${best.san}, you have one legal reply to ${sameReply.san}: ${defenses[0]}.`;
    return `${best.san} gives you ${defenses.length} legal replies to ${sameReply.san}, including ${defenses[0]} and ${defenses[1]}.`;
  }
  if (threat.captured && !threat.isEnPassant() && (!sameReply || sameReply.captured !== threat.captured)) {
    return `${best.san} avoids that capture of your ${names[threat.captured]} on ${threat.to}. ${moveIdea(best)}`;
  }
  return moveIdea(best);
}

function drawReason(board: Chess) {
  if (board.isStalemate()) return "stalemate";
  if (board.isThreefoldRepetition()) return "threefold repetition";
  if (board.isInsufficientMaterial()) return "insufficient material";
  if (board.isDrawByFiftyMoves()) return "the fifty-move rule";
}

function explain(move: Move, best: Move, response: Move | undefined, before: EngineScore, after: EngineScore, grade: Grade, draw: string | undefined): [Topic, string] {
  const other = move.color === "w" ? "Black" : "White";
  const bad = flagged({ grade });
  if (move.san.endsWith("#")) return ["mate", "You found checkmate. Look at which pieces cover the king’s escape squares."];
  if (draw) {
    const finish = best.san.endsWith("#") ? ` You could have won immediately with ${best.san}.` :
      bad ? " Stockfish favored your position before the draw." : "";
    return ["draw", `${move.san} ends the game in a draw by ${draw}.${finish}`];
  }
  const board = new Chess(move.before);
  const fewPieces = board.board().flat().filter((piece) => piece && !["k", "p"].includes(piece.type)).length <= 4;
  const opening = board.moveNumber() <= 10 && !fewPieces;
  const quiet = fewPieces ? "endgame" : opening ? "development" : "activity";
  if (!bad) {
    const topic = winningMate(after) ? "mate" : move.promotion ? "promotion" : move.captured ? "material" :
      move.san.endsWith("+") ? "checks" : move.san.startsWith("O-O") ? "safety" : quiet;
    if (board.moves().length === 1) return [topic, "You found the only legal move."];
    if (losingMate(before) && losingMate(after)) return ["safety", "Stockfish already sees a forced mate against you here. Look back for an earlier chance to defend."];
    return [topic, grade === "Best" ? "You found Stockfish’s first choice." : "Stockfish found no significant drop after your move."];
  }
  if (losingMate(after) && !losingMate(before)) {
    if (response?.san.endsWith("#")) {
      return ["safety", `${move.san} lets ${other} checkmate with ${response.san}. The ${names[response.piece]} reaches ${response.to} and your king has no escape.`];
    }
    return ["safety", `After ${move.san}, Stockfish sees a forced mate for ${other} in ${-after.value}${response ? `, starting with ${response.san}` : ""}.`];
  }
  if (winningMate(before) && !winningMate(after)) {
    return ["mate", best.san.endsWith("#") ? `You could have ended the game in one move. ${move.san} gives ${other} another turn.` :
      `Stockfish saw a forced mate in ${before.value} before ${move.san}. After ${move.san}, it no longer finds a forced mate for you.`];
  }
  if (!response) return [quiet, `Stockfish’s evaluation dropped after ${move.san}.`];
  if (response.promotion) return ["promotion", `After ${move.san}, ${other} can promote with ${response.san}.`];
  if (best.promotion && !move.promotion) return ["promotion", `${move.san} passes up a promotion and gives ${other} time for ${response.san}.`];
  if (response.captured) {
    const captured = names[response.captured];
    const place = response.isEnPassant() ? "en passant" : "on " + response.to;
    const defender = new Chess(response.after).moves({ verbose: true }).some((reply) => reply.to === response.to);
    return ["material", `After ${move.san}, ${other} can take your ${captured} ${place} with ${response.san}.` +
      (defender ? " Count the full exchange before committing." : " You cannot recapture on that square right away.")];
  }
  if (best.captured && (!move.captured || move.to !== best.to)) return ["material", `You passed up a capture on ${best.to}. After ${move.san}, ${other} can play ${response.san}.`];
  if (response.san.endsWith("+")) return ["safety", `${move.san} allows ${response.san}, forcing you to spend a turn answering the check.`];
  if (best.san.endsWith("+") && !move.san.endsWith("+")) return ["checks", `${move.san} gives ${other} time for ${response.san}. You had a forcing check available.`];
  if (best.san.startsWith("O-O") && !move.san.startsWith("O-O")) return ["safety", `You could castle here. After ${move.san}, ${other} has time for ${response.san}.`];
  return [quiet, `After ${move.san}, ${other} can play ${response.san}. ${moveIdea(response).replace("your ", "the ")}`];
}

export function analyzeMoves(moves: GameMove[], evaluations: Evaluation[]): ReviewMove[] {
  if (evaluations.length !== moves.length + 1) throw new Error("Incomplete analysis.");
  const board = new Chess();
  return moves.map((input, index) => {
    const best = variation(board, evaluations[index].line);
    const move = board.move(input);
    const reply = variation(board, evaluations[index + 1].line);
    if (!best.length) throw new Error("No candidate in a playable position.");
    const checkmate = move.san.endsWith("#");
    const draw = checkmate ? undefined : drawReason(board);
    const before = evaluations[index].score;
    const after: EngineScore = checkmate ? { type: "mate", value: 0 } : draw ? { type: "cp", value: 0 } : moverScore(evaluations[index + 1].score);
    const { grade, impact } = assess(checkmate || move.lan === best[0].lan, before, after);
    const response = reply[0];
    const [topic, why] = explain(move, best[0], response, before, after, grade, draw);
    const addressThreat = response && ((topic === "safety" && response.san.endsWith("#")) ||
      (topic === "material" && response.captured));
    const idea = flagged({ grade }) && addressThreat ? defensiveIdea(best[0], response) : moveIdea(best[0]);
    return { ply: index + 1, color: move.color, fen: move.before, played: move.san,
      best: best.map((m) => m.san), reply: reply.map((m) => m.san), before, after,
      grade, impact, topic, why, idea };
  });
}
