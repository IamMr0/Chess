"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { levels } from "@/lib/difficulty";
import { eloDelta } from "@/lib/leaderboard";
import { filters, modes, parseProfileQuery, type Match, type PlayerProfile, type ProfileQuery } from "@/lib/profile";
import { useAccount } from "./account";
import { messageFor, request } from "./game-api";
import { Icon } from "./icons";
import { PixelPiece } from "./pieces";
import styles from "./profile.module.css";

const initial: ProfileQuery = { page: 1, mode: "all", filter: "all" };
const labels = { win: "Win", draw: "Draw", loss: "Loss", active: "In progress", finished: "Finished" };
const dateFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" });

function search({ mode, filter, page }: ProfileQuery) {
  return new URLSearchParams({ mode, filter, page: String(page) }).toString();
}

export function Profile() {
  const { user, ready } = useAccount();
  if (!ready) return <main className="study-index" role="status">Loading profile…</main>;
  return <PlayerHistory key={user?.username ?? ""} username={user?.username ?? null} />;
}

function PlayerHistory({ username }: { username: string | null }) {
  const { refreshSession } = useAccount();
  const router = useRouter();
  const query = parseProfileQuery(useSearchParams()) ?? initial;
  const params = search(query);
  const heading = useRef<HTMLHeadingElement>(null);
  const [loaded, setLoaded] = useState<{ params: string; data: PlayerProfile }>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const data = loaded?.params === params ? loaded.data : undefined;
  const rating = loaded?.data.rating;

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setError("");
    request<PlayerProfile>("/api/games/profile?" + params, undefined, signal).then((profile) => {
      if (signal.aborted) return;
      // An expired session or login in another tab can change which history the server returned.
      if (profile.username !== username) {
        setLoaded(undefined);
        setError("Your account changed. Refresh your profile.");
        void refreshSession();
        return;
      }
      setLoaded({ params, data: profile });
    }).catch((e) => {
      if (!signal.aborted) setError(messageFor(e));
    });
    return () => controller.abort();
  }, [params, revision, username, refreshSession]);

  useEffect(() => {
    function refresh() {
      if (document.visibilityState === "visible") setRevision((value) => value + 1);
    }
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);

  function change(next: Partial<ProfileQuery>) {
    const updated = { ...query, page: 1, ...next };
    router.replace("/profile?" + search(updated), { scroll: false });
    if (next.page) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "start" });
    }
  }

  return <main className={`study-index ${styles.profile}`}>
    <header className={styles.intro}>
      <div className={styles.avatar}><PixelPiece type={username ? "k" : "p"} color="w" /></div>
      <div className={styles.identity}>
        <p className="eyebrow"><span />MY PROFILE</p>
        <h1>{username ?? "Guest"}</h1>
        {!username && <p>Only games from this browser appear here. Log in to save new games across devices.</p>}
      </div>
      <Link className="button primary" href="/">Play a game <Icon name="arrow" /></Link>
    </header>

    <Link href={rating?.page ? `/leaderboard?page=${rating.page}` : "/leaderboard"} className={styles.ranking}>
      <Icon name="trophy" />
      {rating && <>
        <strong>{rating.elo} Elo</strong>
        <span>{rating.rank ? `Rank #${rating.rank}` : "Unranked"}</span>
        <span>{rating.games} rated {rating.games === 1 ? "game" : "games"}</span>
      </>}
      <span>Leaderboard <Icon name="arrow" /></span>
    </Link>
    {loaded && <RecordPanel stats={loaded.data.stats} />}
    <section aria-labelledby="history-heading" className={styles.history}>
      <div className={styles.toolbar}>
        <h2 tabIndex={-1} ref={heading} id="history-heading">Match history</h2>
        <div className={styles.filters}>
          <select aria-label="Game mode" value={query.mode} onChange={(event) => change({ mode: event.target.value as ProfileQuery["mode"] })}>
            {Object.entries(modes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select aria-label="Match result" value={query.filter} onChange={(event) => change({ filter: event.target.value as ProfileQuery["filter"] })}>
            {Object.entries(filters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </div>

      {error ? <div className={styles.empty}>
        <p role="alert">{error}</p>
        <button className="button secondary" onClick={() => setRevision(revision + 1)}>Try again</button>
      </div> : !data ? <p role="status">Loading matches…</p> :
        data.matched === 0 ? <div className={styles.empty} role="status">
          {data.stats.total === 0 ? <>
            <PixelPiece type="n" color="w" />
            <h3>No games played yet</h3>
            <p>Play the first move in a game to see it here.</p>
          </> : <>
            <p>No games match these filters.</p>
            <button className="button secondary" onClick={() => change(initial)}>Show all games</button>
          </>}
        </div> : <>
          <ul className={styles.list}>
            {data.matches.map((game) => <HistoryRow key={game.code} game={game} />)}
          </ul>
          {data.pages > 1 && <nav className={styles.pages} aria-label="Match history pages">
            <button className="button secondary" disabled={data.page <= 1} onClick={() => change({ page: data.page - 1 })}>
              <Icon name="back" /> Newer
            </button>
            <span role="status">{data.page} / {data.pages}</span>
            <button className="button secondary" disabled={data.page >= data.pages} onClick={() => change({ page: data.page + 1 })}>
              Older <Icon name="arrow" />
            </button>
          </nav>}
        </>}
    </section>
  </main>;
}

function RecordPanel({ stats }: { stats: PlayerProfile["stats"] }) {
  const { wins, draws, losses, winRate, active, total, scored } = stats;
  return <section aria-label="Player statistics">
    <div className={styles.stats}>
      <div className={styles.stat}>
        <span>Total games</span>
        <strong>{total}</strong>
        <small>{active} in progress</small>
      </div>
      <div className={styles.stat}>
        <span>Win rate</span>
        <strong>{winRate === null ? <span aria-label="No results yet">—</span> : `${winRate}%`}</strong>
        <small>{scored} {scored === 1 ? "game" : "games"} scored</small>
      </div>
      <div className={styles.record}>
        <div className={styles.counts}>
          <span><b>{wins}</b> Wins</span>
          <span><b>{draws}</b> Draws</span>
          <span><b>{losses}</b> Losses</span>
        </div>
        <div className={styles.bar} aria-hidden="true">
          <span style={{ flexGrow: wins }} />
          <span style={{ flexGrow: draws }} />
          <span style={{ flexGrow: losses }} />
        </div>
      </div>
    </div>
    <p className={styles.explanation}>Win rate is wins divided by all finished games against friends and bots, including draws. Pass &amp; play counts only toward total games.</p>
  </section>;
}

function HistoryRow({ game }: { game: Match }) {
  const { status, updatedAt, mode, seat, difficulty, model, opponent, code, plies } = game;
  const active = status === "active";
  const side = seat === "both" ? "Both sides" : seat === "w" ? "White" : "Black";
  const name = difficulty ? `${levels[difficulty].label} bot` : mode === "local" ? "Pass & play" : opponent ?? "Guest player";
  const date = new Date(updatedAt);
  const moveCount = Math.ceil(plies / 2);
  const turn = plies % 2 === 0 ? "w" : "b";
  const nextMove = seat === turn ? "Your move" : turn === "w" ? "White to move" : "Black to move";

  return <li>
    <Link className={styles.match} href={`/${active ? "room" : "coach"}/${code}`}>
      <span className={styles.piece}><PixelPiece type={mode === "bot" ? "r" : mode === "local" ? "p" : "n"} color={seat === "b" ? "b" : "w"} /></span>
      <span className={styles.player}>
        <strong>{name}</strong>
        <small>{side} · {model ?? code}</small>
      </span>
      <span className={styles.outcome}>
        <strong data-result={status}>{labels[status]}</strong>
        <small>{game.result ?? nextMove}</small>
        {game.ratingChange ? <span className={styles.change}>{game.ratingChange.after} Elo ({eloDelta(game.ratingChange.delta)})</span>
          : game.rated && <span className={styles.change}>Rated</span>}
      </span>
      <span className={styles.date}>
        <time dateTime={updatedAt} title={date.toLocaleString()}>{dateFormat.format(date)}</time>
        <small>{moveCount} {moveCount === 1 ? "move" : "moves"}</small>
      </span>
      <span className={styles.action}>{active ? "Resume" : "Review"} <Icon name="arrow" /></span>
    </Link>
  </li>;
}
