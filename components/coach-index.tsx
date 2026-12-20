"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { canReview, type RecentGame } from "@/lib/game-types";
import { levels } from "@/lib/difficulty";
import { useAccount } from "./account";
import { messageFor, request } from "./game-api";
import { Icon } from "./icons";
import { PixelPiece } from "./pieces";

export function CoachIndex() {
  const { user, ready } = useAccount();
  if (!ready) return <main className="study-index" role="status">Finding your games…</main>;
  return <RecentGames key={user?.username ?? ""} signedIn={!!user} />;
}

function RecentGames({ signedIn }: { signedIn: boolean }) {
  const [games, setGames] = useState<RecentGame[]>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    request<RecentGame[]>("/api/games/recent", undefined, controller.signal)
      .then(setGames).catch((error) => {
        if (!controller.signal.aborted) setError(messageFor(error));
      });
    return () => controller.abort();
  }, [retry]);

  return <main className="study-index coach-index">
    <div className="study-intro">
      <div>
        <p className="eyebrow"><span />GAME REVIEW</p>
        <h1>AI coach</h1>
        <p>See where the game turned, replay a stronger move and pick one habit to practice next.</p>
      </div>
      <Link href="/" className="button primary">Play a game <Icon name="arrow" /></Link>
    </div>
    <h2 className="board-heading"><span className="board-indicator" />{signedIn ? "RECENT ACCOUNT GAMES" : "RECENT GAMES ON THIS BROWSER"}</h2>
    <p className="muted">Review solo play at any time. Two-player reviews unlock when the game ends.</p>
    {error ? <div className="room-error">
      <p className="error-message" role="alert">{error}</p>
      <button className="text-button" onClick={() => { setError(""); setRetry(retry + 1); }}>Retry</button>
    </div> : !games ? <p role="status">Finding your games…</p> :
      !games.length ? <div className="chapter-card chapter-top">
        <div className="chapter-piece"><PixelPiece type="n" color="w" /></div>
        <div><h2>No games yet</h2><p>{signedIn ? "Start or join a game while logged in to save it here." : "Play your first move to see your game here."} The coach can review games even without a model download.</p></div>
      </div> :
      <ul className="coach-rooms">{games.map((game) => {
        const ready = canReview(game, game.plies);
        return <li key={game.code}>
          <Link href={`/${ready ? "coach" : "room"}/${game.code}`}>
            <span className="chapter-piece"><PixelPiece type={game.mode === "bot" ? "r" : "n"} color={game.seat === "b" ? "b" : "w"} /></span>
            <span className="coach-room-name">
              <strong>{game.mode === "local" ? "Pass & play" : game.difficulty ? `${levels[game.difficulty].label} · ${game.model}` : "Friends match"}</strong>
              <span>{game.result ?? (game.status === "waiting" ? "Waiting for opponent" : "In progress")} · {game.code}</span>
            </span>
            <span className="coach-opening">{game.opening}{game.plies > 6 ? " …" : ""}</span>
            <span className="coach-open">{ready ? "Review" : "Resume"} <Icon name="arrow" /></span>
          </Link>
          {ready && game.status === "active" && <Link href={`/room/${game.code}`} className="resume-solo"
            aria-label={`Resume game ${game.code}`}>Resume <Icon name="arrow" /></Link>}
        </li>;
      })}</ul>}
  </main>;
}
