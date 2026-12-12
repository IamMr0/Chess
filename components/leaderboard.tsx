"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { standingsPage, type Leaderboard as Standings } from "@/lib/leaderboard";
import { useAccount } from "./account";
import { messageFor, request } from "./game-api";
import { Icon } from "./icons";
import { PixelPiece } from "./pieces";
import styles from "./leaderboard.module.css";

export function Leaderboard() {
  const { user, ready } = useAccount();
  if (!ready) return <main className="study-index" role="status">Loading leaderboard…</main>;
  return <Rankings key={user?.username ?? ""} username={user?.username ?? null} />;
}

function Rankings({ username }: { username: string | null }) {
  const router = useRouter();
  const { refreshSession } = useAccount();
  const page = standingsPage(useSearchParams().get("page")) ?? 1;
  const [data, setData] = useState<Standings>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const tableHeading = useRef<HTMLHeadingElement>(null);
  const viewer = data?.viewer;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError("");
    request<Standings>("/api/leaderboard?page=" + page, undefined, signal).then((board) => {
      if (signal.aborted) return;
      if ((board.viewer?.username ?? null) !== username) void refreshSession();
      setData(board);
    }).catch((e) => {
      if (!signal.aborted) setError(messageFor(e));
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [page, revision, username, refreshSession]);

  useEffect(() => {
    function refresh() {
      if (document.visibilityState === "visible") setRevision((value) => value + 1);
    }
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);

  function jump(target: number) {
    router.replace("/leaderboard?page=" + target, { scroll: false });
    tableHeading.current?.focus({ preventScroll: true });
    tableHeading.current?.scrollIntoView({ block: "start" });
  }

  return <main className={`study-index ${styles.board}`}>
    <header className={styles.header}>
      <div>
        <p className="eyebrow"><span />SERVER RANKINGS</p>
        <h1>Leaderboard</h1>
        <p>Compare Elo ratings from games played on this server.</p>
      </div>
      <Link href="/" className="button primary">Play a friend <Icon name="arrow" /></Link>
    </header>
    {error && <div className={styles.error} role="alert">{error}
      <button className="button secondary" onClick={() => setRevision(revision + 1)}>Try again</button>
    </div>}
    {!data ? loading && <p role="status">Loading standings…</p> : <>
      <section aria-label="Your standing" className={styles.summary}>
        <span className={styles.emblem}><Icon name="trophy" /></span>
        {viewer ? <>
          <div className={styles.current}>
            <span className="field-label">Your rank</span>
            <strong>{viewer.rank ? `#${viewer.rank}` : "Unranked"}</strong>
          </div>
          <div className={styles.current}>
            <span className="field-label">Your Elo</span>
            <strong>{viewer.elo}</strong>
          </div>
          <div className={styles.detail}>
            {viewer.rank ? <>
              <strong>{viewer.username}</strong>
              <span>{viewer.wins}W · {viewer.draws}D · {viewer.losses}L in {viewer.games} rated {viewer.games === 1 ? "game" : "games"}</span>
            </> : <span>Finish a rated invite game against another signed-in player to earn your rank.</span>}
          </div>
          {viewer.page && viewer.page !== data.page ?
            <button className="button secondary" disabled={loading} onClick={() => jump(viewer.page!)}>Find me <Icon name="arrow" /></button> :
            <Link className="button secondary" href="/profile">My profile <Icon name="arrow" /></Link>}
        </> : <div className={styles.detail}>
          <strong>Earn a place on the board</strong>
          <span>Log in and finish a rated invite game with another signed-in player to see your rank here.</span>
        </div>}
      </section>
      <div className={styles.toolbar}>
        <h2 tabIndex={-1} ref={tableHeading} id="standings-title">Standings <span>({data.total})</span></h2>
        <button className="text-button" type="button" disabled={loading} onClick={() => setRevision(revision + 1)}>
          {loading ? "Updating…" : "Refresh"}
        </button>
      </div>
      {data.total === 0 ? <div className={styles.empty}>
        <div><PixelPiece type="k" color="w" /><PixelPiece type="k" color="b" /></div>
        <h3>No rated games yet</h3>
        <p>The first completed rated game will put both players on the leaderboard.</p>
      </div> : <>
        <table aria-labelledby="standings-title" className={styles.table} aria-busy={loading}>
          <thead><tr>
            <th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Elo</th>
            <th scope="col">Games</th><th scope="col">Wins</th><th scope="col">Draws</th><th scope="col">Losses</th>
          </tr></thead>
          <tbody>{data.players.map((row) => {
            const mine = viewer?.username === row.username;
            return <tr key={row.username} className={mine ? styles.mine : undefined} aria-current={mine || undefined}>
              <td>#{row.rank}</td>
              <th scope="row">
                <div className={styles.name}>
                  <PixelPiece type={row.rank === 1 ? "k" : row.rank === 2 ? "q" : row.rank === 3 ? "r" : "p"} color={mine ? "b" : "w"} />
                  <span>{row.username}{mine && <b>You</b>}</span>
                </div>
                <small>{row.wins}W · {row.draws}D · {row.losses}L</small>
              </th>
              <td>{row.elo}</td><td>{row.games}</td><td>{row.wins}</td><td>{row.draws}</td><td>{row.losses}</td>
            </tr>;
          })}</tbody>
        </table>
        {data.pages > 1 && <nav className={styles.pager} aria-label="Leaderboard pages">
          <button className="button secondary" disabled={loading || data.page <= 1} onClick={() => jump(data.page - 1)}>
            <Icon name="back" /> Previous
          </button>
          <span role="status">{data.page} / {data.pages}</span>
          <button className="button secondary" disabled={loading || data.page >= data.pages} onClick={() => jump(data.page + 1)}>
            Next <Icon name="arrow" />
          </button>
        </nav>}
      </>}
      <section className={styles.guide}>
        <h3>How Elo works</h3>
        <p>Everyone starts at 1,200. A win against an equally rated player earns 16 points. Beating a stronger player earns more. A draw favors the lower-rated player. Players with equal Elo share a rank.</p>
        <p>Only rated invites between two accounts count. Guest, casual, computer and pass-and-play games leave ratings unchanged.</p>
      </section>
    </>}
  </main>;
}
