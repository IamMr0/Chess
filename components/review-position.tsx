"use client";

import { Chess, type Square } from "chess.js";
import { useMemo, useState } from "react";
import { flagged, moveLabel, type ReviewMove } from "@/lib/review-types";
import { ChessBoard } from "./chess-board";
import { PromotionDialog, type Promotion } from "./promotion-dialog";
import { Icon } from "./icons";

function scoreLabel(score: ReviewMove["before"]) {
  if (score.type === "mate") {
    if (score.value === 0) return "Checkmate";
    return score.value < 0 ? `Mate against you in ${-score.value}` : `Mate in ${score.value}`;
  }
  return (score.value > 0 ? "+" : "") + (score.value / 100).toFixed(2);
}

type LineBranch = "played" | "best" | "reply";
type Preview = { branch: LineBranch; step: number } | { branch: "mate"; step: 1; san: string };

export function ReviewPosition({ move, playedLine }: { move: ReviewMove; playedLine: string[] }) {
  const [preview, setPreview] = useState<Preview>({ branch: "played", step: 1 });
  const [practice, setPractice] = useState(false);
  const [selected, setSelected] = useState<Square | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square }>();
  const [feedback, setFeedback] = useState("");
  const [hint, setHint] = useState(false);
  const { board, last, answer } = useMemo(() => {
    const board = new Chess(move.fen);
    const answer = new Chess(move.fen).move(move.best[0]);
    const line = preview.branch === "mate" ? [preview.san] : preview.branch === "best" ? move.best :
      preview.branch === "reply" ? [move.played, ...move.reply] : playedLine;
    let last;
    for (const san of line.slice(0, preview.step)) last = board.move(san);
    return { board, last, answer };
  }, [preview, move, playedLine]);
  const legal = selected ? board.moves({ square: selected, verbose: true }) : [];
  const side = move.color === "w" ? "White" : "Black";
  const same = move.played === move.best[0];

  function show(branch: LineBranch, step: number, retry = false) {
    setSelected(null);
    setPromotion(undefined);
    setHint(false);
    setFeedback("");
    setPractice(retry);
    setPreview({ branch, step });
  }

  function tryMove(from: Square, to: Square, piece?: Promotion) {
    const attempt = new Chess(move.fen).move({ from, to, promotion: piece });
    setSelected(null);
    setPromotion(undefined);
    setHint(false);
    if (attempt.san === move.best[0]) {
      show("best", 1);
      setFeedback(`You found ${attempt.san}, Stockfish’s top choice.`);
    } else if (attempt.san.endsWith("#")) {
      setPractice(false);
      setPreview(attempt.san === move.played ? { branch: "played", step: 1 } : { branch: "mate", step: 1, san: attempt.san });
      setFeedback(`${attempt.san} delivers checkmate. Well spotted!`);
    } else {
      setFeedback(attempt.san === move.played ? `That’s the move you played. ${move.why}` :
        `${attempt.san} is legal. Try to find Stockfish’s first choice.`);
    }
  }

  function pick(square: Square) {
    if (!practice || promotion) return;
    const dest = legal.find((candidate) => candidate.to === square);
    if (selected && dest) {
      if (dest.promotion) setPromotion({ from: selected, to: square });
      else tryMove(selected, square);
    } else {
      setHint(false);
      setSelected(square !== selected && board.get(square)?.color === move.color ? square : null);
    }
  }

  function lineButtons(branch: LineBranch, line: string[], title: string, precedingMoves = 0) {
    return <div className="review-line">
      <span>{title}</span>
      {line.map((san, index) => {
        const step = index + 1 + precedingMoves;
        return <button key={index} type="button" aria-label={`${title}, move ${index + 1}, ${san}`}
          aria-pressed={preview.branch === branch && preview.step === step}
          onClick={() => show(branch, step)}>{san}</button>;
      })}
    </div>;
  }

  return <>
    <section className="review-note desk-panel" aria-label="Move analysis">
      <div className="review-grade">
        <h2>{practice ? answer.san.endsWith("#") ? "Find checkmate" : "Find Stockfish’s top move" : moveLabel(move)}</h2>
        {!practice && <span className={flagged(move) ? "flagged" : ""}>{move.grade}</span>}
      </div>
      {feedback && <p role="status" className="study-hint">{feedback}</p>}
      {practice ? <>
        <p>Play as {side} from the original position. Your saved game stays the same.</p>
        <div className="hint-controls">
          <button className="button secondary" onClick={() => { setHint(true); setSelected(answer.from); }}>Show hint</button>
          <button className="button secondary" onClick={() => show("best", 1)}>Show answer</button>
        </div>
        {hint && <p className="study-hint">Try moving from {answer.from} to {answer.to}{answer.promotion && ` and promoting to ${answer.promotion.toUpperCase()}`}.</p>}
      </> : <>
        <p>{move.why}</p>
        {!same && <p><strong>{flagged(move) ? "Try instead" : "Alternative"}</strong> · {move.idea}</p>}
        {same && !move.played.endsWith("#") && <p>{move.idea}</p>}
        <div className="review-lines">
          {lineButtons("played", playedLine, "Played")}
          {move.reply.length > 0 && lineButtons("reply", move.reply.slice(0, 3), "Stockfish reply", 1)}
          {!same && lineButtons("best", move.best.slice(0, 4), "Stockfish alternative")}
        </div>
        <details>
          <summary>Evaluation · {scoreLabel(move.before)} → {scoreLabel(move.after)}</summary>
          <p className="review-detail">Estimates before and after your move, from {side}’s side. Positive favors {side}. One point is about a pawn. Short searches can vary.</p>
        </details>
      </>}
    </section>

    <section className="board-column review-board" aria-label="Analysis board" onKeyDown={(event) => {
      if (event.key === "Escape") { setSelected(null); setHint(false); }
    }}>
      <div className="board-top">
        <span className="board-heading"><span className="board-indicator" />{practice ? side + " to move" :
          last ? `After ${last.san}` : `Before ${moveLabel(move)}`}</span>
        {practice ? <button className="text-button" onClick={() => show("played", 1)}>Back to review</button>
          : <button className="text-button" onClick={() => show("played", 0, true)}><Icon name="target" /> Retry move</button>}
      </div>
      <ChessBoard chess={board} orientation={move.color} selected={selected}
        targets={new Set(legal.map((candidate) => candidate.to))} lastMove={last}
        suggestedTarget={hint ? answer.to : undefined} canPlay={practice} canMove={practice} onSquare={pick} />
      {!practice && <div className="board-bottom review-switch">
        <button className="text-button" aria-pressed={!preview.step} onClick={() => show("played", 0)}>Before</button>
        <button className="text-button" aria-pressed={preview.branch === "played" && preview.step === 1}
          onClick={() => show("played", 1)}>Played · {move.played}</button>
        {!same && <button className="text-button" aria-pressed={preview.branch === "best" && preview.step === 1}
          onClick={() => show("best", 1)}>Stockfish · {move.best[0]}</button>}
      </div>}
    </section>
  </>;
}
