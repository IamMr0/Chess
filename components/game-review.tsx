"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Seat } from "@/lib/game-types";
import { moveLabel, priorities, topics, type Plan, type Review, type ReviewEvent, type ReviewMove } from "@/lib/review-types";
import { messageFor, readJsonLines } from "./game-api";
import { Icon } from "./icons";
import { ReviewPosition } from "./review-position";
import { useAccount } from "./account";

export function GameReview({ code }: { code: string }) {
  const { user, ready } = useAccount();
  if (!ready) return <main className="study-index" role="status">Opening game…</main>;
  return <ReviewSession key={user?.username ?? ""} code={code} />;
}

function ReviewSession({ code }: { code: string }) {
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [review, setReview] = useState<Review>();
  const [plans, setPlans] = useState<Partial<Record<Seat, Plan>>>({});
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch(`/api/games/${encodeURIComponent(code)}/review`, {
        method: "POST", body: "{}", headers: { "Content-Type": "application/json" },
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || "Could not load this review.");
      }
      let received: Review | undefined;
      let receivedPlans: Partial<Record<Seat, Plan>> = {};
      await readJsonLines<ReviewEvent>(response.body, (event) => {
        if (controller.signal.aborted) return;
        if (event.type === "error") throw new Error(event.error);
        if (event.type === "progress") setProgress(event);
        if (event.type === "plan") {
          receivedPlans = event.plans;
          setPlans(receivedPlans);
        }
        if (event.type === "review") {
          received = event.review;
          setReview(received);
          setPlans({});
        }
      });
      if (!received) throw new Error("The review was interrupted. Try again.");
      const seat = received.seat;
      if (received.moves.some(({ color }) => (seat === "both" || seat === color) && !receivedPlans[color])) {
        throw new Error("The coaching plan was interrupted. Try again.");
      }
    }
    void load().catch((e) => {
      if (!controller.signal.aborted) setError(messageFor(e));
    }).finally(() => {
      if (!controller.signal.aborted) setFinished(true);
    });
    return () => controller.abort();
  }, [code, retry]);

  function reload() {
    setProgress({ done: 0, total: 0 });
    setFinished(false);
    setError("");
    setRetry((attempt) => attempt + 1);
  }

  return <main className="study-index coach-review">
    <div className="review-links">
      <Link className="header-link" href="/coach"><Icon name="back" /> AI coach</Link>
      <Link className="header-link" href={`/room/${encodeURIComponent(code)}`}>Game room <Icon name="arrow" /></Link>
    </div>
    {!review ? <div className="review-loading">
      <p className="eyebrow"><span />GAME REVIEW</p>
      <h1>{error ? "Review unavailable" : "Analyzing your game…"}</h1>
      {error ? <>
        <p role="alert">{error}</p>
        <button className="button secondary" onClick={reload}>Try again</button>
      </> : <div className="study-progress">
        <label htmlFor="review-progress">{progress.total ? `Stockfish · ${progress.done} of ${progress.total} positions` : "Opening game…"}</label>
        <progress id="review-progress" value={progress.total ? progress.done : undefined} max={progress.total || 1} />
      </div>}
    </div> : <>
      {error && <div className="room-error">
        <p className="error-message" role="alert">{error}</p>
        <button className="text-button" onClick={reload}>Try again</button>
      </div>}
      <Report key={review.version} review={review} plans={plans} finished={finished} />
    </>}
  </main>;
}

function Report({ review, plans, finished }: { review: Review; plans: Partial<Record<Seat, Plan>>; finished: boolean }) {
  const [side, setSide] = useState<Seat>(review.seat === "b" ? "b" : "w");
  const [ply, setPly] = useState<number>();
  const moves = review.moves.filter((move) => move.color === side);
  const issues = priorities(moves);
  const current = moves.find((move) => move.ply === ply) ?? issues[0] ?? moves.at(-1);
  const name = side === "w" ? "White" : "Black";
  const local = review.seat === "both";
  const index = current ? moves.indexOf(current) : -1;

  function jumpTo(ply: number) {
    setPly(ply);
    document.querySelector(".review-picker")?.scrollIntoView({ block: "nearest" });
  }

  return <div className="review-grid">
    <div className="review-heading">
      <p className="field-label">{review.result ?? "Solo game in progress"}</p>
      <h1>Game review</h1>
      <div className="review-side">
        {local ? <div className="mode-picker" role="group" aria-label="Review side">
          {(["w", "b"] as const).map((color) => <button key={color} aria-pressed={color === side}
            onClick={() => { setSide(color); setPly(undefined); }}>{color === "w" ? "White" : "Black"}</button>)}
        </div> : <strong>Playing as {name}</strong>}
        <span>{moves.length} {moves.length === 1 ? "move" : "moves"} · {issues.length} flagged</span>
      </div>
      {moves.length > 0 && <div className="review-picker">
        <button className="text-button" disabled={index <= 0} onClick={() => setPly(moves[index - 1].ply)} aria-label="Previous move"><Icon name="back" /></button>
        <select aria-label={`${name} moves`} value={current?.ply} onChange={(event) => setPly(Number(event.target.value))}>
          {moves.map((move) => <option key={move.ply} value={move.ply}>{moveLabel(move)} · {move.grade}</option>)}
        </select>
        <button className="text-button" disabled={index === moves.length - 1} onClick={() => setPly(moves[index + 1].ply)} aria-label="Next move"><Icon name="arrow" /></button>
      </div>}
    </div>
    {current ? <>
      <ReviewPosition key={current.ply} move={current}
        playedLine={review.moves.slice(current.ply - 1, current.ply + 3).map((move) => move.played)} />
      <div className="review-bottom">
        {issues.length > 0 ? <div className="review-jumps">
          <span className="field-label">Biggest drops</span>
          {issues.slice(0, 5).map((move) => <button key={move.ply} className="text-button"
            aria-pressed={move === current} title={move.grade} onClick={() => jumpTo(move.ply)}>{moveLabel(move)}</button>)}
        </div> : <p className="muted">No significant drops found in this quick review.</p>}
        <TrainingPlan moves={moves} plan={plans[side]} finished={finished} onSelect={jumpTo} />
      </div>
    </> : <p>{name} didn’t make a move in this game.</p>}
  </div>;
}

function TrainingPlan({ moves, plan, finished, onSelect }: {
  moves: ReviewMove[]; plan?: Plan; finished: boolean; onSelect: (ply: number) => void;
}) {
  const issues = priorities(moves);
  const topic = plan?.topic ?? (issues[0] ?? moves[moves.length - 1]).topic;
  const focus = topics[topic];
  const examples = issues.filter((move) => move.topic === topic);
  return <section className="training-plan">
    <p className="field-label"><Icon name="bot" /> Next game · {plan?.model || (plan || finished ? "Stockfish" : "Choosing a focus…")}</p>
    <h2>{focus.title}</h2>
    {examples.length > 0 && <div className="focus-examples">
      {examples.length > 1 ? "Practice these moments" : "Practice this moment"}
      {examples.slice(0, 3).map((move) => <button className="focus-move" onClick={() => onSelect(move.ply)} key={move.ply}>{moveLabel(move)}</button>)}
    </div>}
    <p>{focus.habits[plan?.habit ?? 0]}</p>
    <Link className="header-link" href={"lesson" in focus ? "/learn/" + focus.lesson : "/practice/" + focus.puzzle}>
      <Icon name="book" /> {focus.exercise} <Icon name="arrow" />
    </Link>
  </section>;
}
