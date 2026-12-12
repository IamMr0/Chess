"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Move, type Square } from "chess.js";
import { highlightedMove, solvesStep, startingBoard, type Study, type StudySection } from "@/lib/studies";
import { ChessBoard } from "./chess-board";
import { Icon } from "./icons";
import { PromotionDialog, type Promotion } from "./promotion-dialog";
import { pieceNames } from "./pieces";
import { completeStudy } from "./study-progress";

type Props = { study: Study; section: StudySection; chapter: string; nextSlug?: string };

export function StudySession({ study, section, chapter, nextSlug }: Props) {
  const initial = useMemo(() => startingBoard(study), [study]);
  const [fen, setFen] = useState(initial.fen());
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<Square | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [hint, setHint] = useState(false);
  const [suggestion, setSuggestion] = useState<Move | null>(null);
  const [feedback, setFeedback] = useState("");
  const [last, setLast] = useState<{ from: string; to: string } | undefined>();
  const continueLink = useRef<HTMLAnchorElement>(null);
  const board = useMemo(() => new Chess(fen), [fen]);
  const step = study.steps[index];
  const side = initial.turn() === "w" ? "White" : "Black";
  const course = section === "learn" ? "Learn chess" : "Tactics practice";
  const unit = section === "learn" ? "lesson" : "puzzle";
  const legal = selected ? board.moves({ square: selected, verbose: true }) : [];

  useEffect(() => {
    if (!step) continueLink.current?.focus();
  }, [step]);

  function clearSelection() {
    setSelected(null);
    setSuggestion(null);
  }

  function toggleHighlight() {
    if (suggestion) {
      clearSelection();
      return;
    }
    const solution = highlightedMove(board, step);
    if (!solution) return;
    setFeedback("");
    setSelected(solution.from);
    setSuggestion(solution);
  }

  function play(from: Square, to: Square, piece?: Promotion) {
    if (!step) return;
    const attempt = new Chess(fen);
    const move = attempt.move({ from, to, promotion: piece });
    setPromotion(null);
    clearSelection();
    if (!solvesStep(step, move.san)) {
      setFeedback(attempt.isStalemate()
        ? `${move.san} leaves the other player without a move, but their king is safe. That is stalemate. Try again.`
        : attempt.isInsufficientMaterial()
        ? `${move.san} leaves too little material for either player to checkmate. That is a draw. Try again.`
        : `${move.san} is legal. Try another move to meet the goal.`);
      return;
    }
    const reply = step.reply ? attempt.move(step.reply) : null;
    setFen(attempt.fen());
    setLast(reply ?? move);
    setFeedback(`${move.san}${reply ? ` · Reply ${reply.san}` : ""}. ${step.explanation}`);
    setHint(false);
    setIndex(index + 1);
    if (index + 1 === study.steps.length) completeStudy(study.slug);
  }

  function pick(square: Square) {
    if (!step || promotion) return;
    const destination = legal.find((move) => move.to === square);
    if (selected && destination) {
      if (destination.promotion) setPromotion({ from: selected, to: square });
      else play(selected, square);
    } else if (board.get(square)?.color === board.turn()) {
      setFeedback("");
      setSuggestion(null);
      setSelected(square === selected ? null : square);
    } else if (selected) {
      setFeedback(legal.length
        ? "That piece cannot move there. Choose one of its marked squares."
        : "That piece has no legal moves. Select another piece.");
    } else {
      setFeedback(`Select a ${side.toLowerCase()} piece first.`);
    }
  }

  function restart() {
    setFen(initial.fen());
    setIndex(0);
    clearSelection();
    setLast(undefined);
    setPromotion(null);
    setHint(false);
    setFeedback("");
  }

  return <main className="study-session" onKeyDown={(event) => {
    if (!promotion && event.key === "Escape") clearSelection();
  }}>
    <div className="lesson-heading">
      <Link href={`/${section}`} className="header-link"><Icon name="back" /> {course}</Link>
      <p className="field-label">{chapter}</p>
      <h1>{study.title}</h1>
      <p className="lesson-text">{study.lesson}</p>
    </div>
    <section className="lesson-task" aria-label="Exercise">
      <p className="field-label">{step ? `Move ${index + 1} of ${study.steps.length}` : `${unit} complete`}</p>
      <h2>{step ? step.task : "Solved."}</h2>
      <div aria-live="polite" aria-atomic="true">{feedback && <p className="study-feedback">{feedback}</p>}</div>
      {step ? <>
        <div className="hint-controls">
          <button type="button" className="text-button" aria-expanded={hint} onClick={() => {
            if (suggestion) clearSelection();
            setHint(!hint);
          }}>{hint ? "Hide hint" : "Show hint"}</button>
          {hint && <button type="button" className="text-button" aria-pressed={!!suggestion} onClick={toggleHighlight}>Highlight move</button>}
        </div>
        <div role="status">{hint && <p className="study-hint">{suggestion
          ? <>The {pieceNames[suggestion.piece]} on <strong>{suggestion.from}</strong> is selected. Choose <strong>{suggestion.to}</strong>{suggestion.promotion && <> and promote to a {pieceNames[suggestion.promotion]}</>}.</>
          : step.hint}</p>}</div>
      </> : <Link ref={continueLink} className="button primary" href={nextSlug ? `/${section}/${nextSlug}` : `/${section}`}>{nextSlug ? `Next ${unit}` : `Back to ${course.toLowerCase()}`} <Icon name="arrow" /></Link>}
    </section>
    <section className="board-column study-board" aria-label="Practice board">
      <div className="board-top"><span className="board-heading"><span className="board-indicator" />{step ? `${side} to move` : "Final position"}</span>
        <button type="button" className="text-button" onClick={restart}>Restart {unit}</button>
      </div>
      <ChessBoard chess={board} orientation={initial.turn()} selected={selected} targets={new Set(legal.map((move) => move.to))}
        lastMove={last} suggestedTarget={suggestion?.to} canPlay={!!step} canMove={!!step} onSquare={pick} />
    </section>
    {promotion && <PromotionDialog color={board.turn()} onPick={(piece) => play(promotion.from, promotion.to, piece)} onCancel={() => setPromotion(null)} />}
  </main>;
}
