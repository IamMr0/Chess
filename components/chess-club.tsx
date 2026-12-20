"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Chess, type Color, type Square } from "chess.js";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ChessBoard } from "./chess-board";
import { canReview, type GameView, type RecentGame, type SideChoice } from "@/lib/game-types";
import { levels, type Difficulty } from "@/lib/difficulty";
import { eloDelta } from "@/lib/leaderboard";
import { normalizeRoomCode, parseRoomInput } from "@/lib/room-code";
import { useAccount } from "./account";
import { messageFor, request, RequestError } from "./game-api";
import { Icon } from "./icons";
import { ModelDesk } from "./model-desk";
import { PromotionDialog, type Promotion } from "./promotion-dialog";

const example = new Chess();
["e4", "e5", "Nf3", "Nc6", "Bb5", "a6"].forEach((move) => example.move(move));
const exampleLastMove = { from: "a7", to: "a6" };
const seatName = (color: Color) => color === "w" ? "White" : "Black";
const roomHref = (code: string) => `/room/${encodeURIComponent(code)}`;
const storageKey = "pixel-gambit:last-room";

export function ChessClub({ roomCode }: { roomCode?: string }) {
  const { user } = useAccount();
  // Discard stale moves, promotions and pending seat reads on account switches.
  // Keep the lobby mounted so a model download can continue during sign-in.
  return <PlayDesk key={roomCode ? user?.username ?? "" : "lobby"} roomCode={roomCode} />;
}

function ResumeGame() {
  const { user, ready } = useAccount();
  const [resume, setResume] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (!user) {
      try { setResume(normalizeRoomCode(localStorage.getItem(storageKey))); } catch { /* Storage can be disabled. */ }
      return;
    }
    const controller = new AbortController();
    request<RecentGame[]>("/api/games/recent", undefined, controller.signal).then((games) => {
      if (!controller.signal.aborted) setResume(games.find((game) => game.status !== "finished")?.code ?? null);
    }).catch(() => { /* The full game list has a retry button. */ });
    return () => controller.abort();
  }, [ready, user]);

  return resume && <Link href={roomHref(resume)} className="resume-link">Resume last game <Icon name="arrow" /></Link>;
}

function PlayDesk({ roomCode }: { roomCode?: string }) {
  const { user } = useAccount();
  const lobby = !roomCode;
  const router = useRouter();
  const [game, setGame] = useState<GameView | null>(null);
  const [mode, setMode] = useState<"friend" | "bot">("friend");
  const [side, setSide] = useState<SideChoice>("w");
  const [ratedInvite, setRatedInvite] = useState(true);
  const [openModels, setOpenModels] = useState(false);
  const [roomInput, setRoomInput] = useState("");
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [botError, setBotError] = useState("");
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);
  const [manuallyFlippedAt, setManuallyFlippedAt] = useState<number | null>(null);
  const [selection, setSelection] = useState<{ square: Square; version: number } | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square; version: number } | null>(null);
  const [reload, setReload] = useState(0);
  const [resignVersion, setResignVersion] = useState<number | null>(null);
  const action = useRef("");
  const polling = useRef<AbortController | null>(null);
  const attemptedBotVersion = useRef<number | null>(null);
  const history = useRef<HTMLDivElement>(null);
  const shareInput = useRef<HTMLInputElement>(null);
  const boardSection = useRef<HTMLElement>(null);
  const url = roomCode ? `/api/games/${encodeURIComponent(roomCode)}` : "";

  const accept = useCallback((next: GameView, seatSource: "response" | "current" = "response") => {
    setGame((current) => {
      if (current && current.version > next.version) return current;
      // A move request can outlive a poll that sees a changed seat cookie.
      if (current && seatSource === "current") return { ...next, seat: current.seat, accountSeat: current.accountSeat };
      return next;
    });
  }, []);

  useEffect(() => {
    if (!game?.seat || game.accountSeat) return;
    try { localStorage.setItem(storageKey, game.code); } catch { /* The room link remains usable. */ }
  }, [game?.code, game?.seat, game?.accountSeat]);

  useEffect(() => {
    if (!url || action.current === "join") return;
    const controller = new AbortController();
    polling.current = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (controller.signal.aborted) return;
      let again = true;
      try {
        const next = await request<GameView>(url, undefined, controller.signal);
        if (controller.signal.aborted) return;
        accept(next);
        setLoadError("");
        again = next.status !== "finished";
      } catch (error) {
        if (controller.signal.aborted) return;
        setLoadError(messageFor(error));
        again = !(error instanceof RequestError && [400, 404].includes(error.status));
      }
      if (again) timer = setTimeout(poll, 1500);
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
      polling.current = null;
    };
  }, [url, accept, reload]);

  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [game?.moves.length]);

  const botTurn = !!game?.seat && game.status === "active" && game.mode === "bot" && game.turn !== game.seat;
  const botVersion = botTurn ? game.version : null;
  const runBot = useCallback(async (version: number) => {
    if (action.current) return;
    action.current = "bot";
    setBusy("bot");
    setBotError("");
    try {
      const next = await request<GameView>(`${url}/bot`, { version });
      accept(next, "current");
      if (next.version === version && next.status === "active" && next.turn !== next.seat) {
        setBotError("The computer move is still pending. Try again if it doesn’t appear.");
      }
    } catch (error) {
      setBotError(messageFor(error));
      if (error instanceof RequestError && [403, 409].includes(error.status)) setReload((value) => value + 1);
    } finally {
      action.current = "";
      setBusy("");
    }
  }, [url, accept]);

  useEffect(() => {
    if (botVersion === null || busy || action.current || attemptedBotVersion.current === botVersion) return;
    attemptedBotVersion.current = botVersion;
    void runBot(botVersion);
  }, [botVersion, busy, runBot]);

  const fen = game?.fen;
  const chess = useMemo(() => fen ? new Chess(fen) : lobby ? example : new Chess(), [fen, lobby]);
  const playerColor = game?.seat === "both" ? game.turn : game?.seat;
  const viewVersion = game?.seat === "both" ? game.version : 0;
  const flipped = manuallyFlippedAt === viewVersion;
  const orientation = (playerColor === "b") !== flipped ? "b" : "w";
  const canMove = game?.status === "active" && game.turn === playerColor && !busy;
  const selected = canMove && game.version === selection?.version ? selection.square : null;
  const nextMoves = selected ? chess.moves({ square: selected, verbose: true }) : [];
  const targets = new Set(nextMoves.map((move) => move.to));
  const lastMove = lobby ? exampleLastMove : game?.moves.at(-1);
  const activePromotion = canMove && game.version === promotion?.version ? promotion : null;

  async function mutate<T>(label: string, run: () => Promise<T>, success: (value: T) => void) {
    if (action.current) return;
    action.current = label;
    // Reads sent before the join response may carry the old cookie.
    if (label === "join") polling.current?.abort();
    setBusy(label);
    setActionError("");
    let refresh = label === "join";
    try {
      success(await run());
    } catch (error) {
      setActionError(messageFor(error));
      if (error instanceof RequestError && [403, 409].includes(error.status)) refresh = true;
    } finally {
      if (refresh) setReload((value) => value + 1);
      action.current = "";
      setBusy("");
    }
  }

  function createGame(mode: GameView["mode"], model?: string, difficulty?: Difficulty) {
    const rated = mode === "friend" ? !!user && ratedInvite : undefined;
    const body = { mode, model, difficulty, rated, side: mode === "local" ? undefined : side };
    void mutate(`create-${mode}`, () => request<GameView>("/api/games", body), (created) => {
      router.push(roomHref(created.code));
    });
  }

  function openRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.current) return;
    const code = parseRoomInput(roomInput);
    if (!code) {
      setActionError("Enter a 10-character room code or a Pixel Gambit room link.");
      return;
    }
    setActionError("");
    router.push(roomHref(code));
  }

  function joinRoom() {
    void mutate("join", () => request<GameView>(`${url}/join`, {}), accept);
  }

  async function copyInvite() {
    if (!shareInput.current) return;
    const input = shareInput.current;
    try {
      await navigator.clipboard.writeText(input.value);
      setCopied(true);
    } catch {
      input.focus();
      input.select();
      setActionError("Copy the selected link to invite your friend.");
    }
  }

  function playMove(from: Square, to: Square, choice?: Promotion) {
    if (!game || !canMove) return;
    setPromotion(null);
    setSelection(null);
    void mutate("move", () => request<GameView>(`${url}/move`, {
      from, to, promotion: choice, version: game.version,
    }), (next) => accept(next, "current"));
  }

  function activateSquare(square: Square) {
    if (!canMove || !game) return;
    const matching = nextMoves.filter((move) => move.to === square);
    if (selected && matching.length) {
      if (matching.some((move) => move.promotion)) {
        setPromotion({ from: selected, to: square, version: game.version });
      } else {
        playMove(selected, square);
      }
      return;
    }
    setSelection(square !== selected && chess.get(square)?.color === playerColor
      ? { square, version: game.version }
      : null);
  }

  function closePromotion() {
    if (activePromotion) {
      boardSection.current?.querySelector<HTMLButtonElement>(`[data-square="${activePromotion.to}"]`)?.focus();
    }
    setPromotion(null);
  }

  const openSeat = game?.openSeat;
  const canJoin = game?.status === "waiting" && openSeat && !game.seat;
  const spectator = game && !game.seat && !canJoin;
  const gameStatus = game?.status === "finished"
    ? "Game over"
    : busy === "move"
      ? "Playing move…"
      : game?.status === "waiting" && openSeat
      ? canJoin ? "A seat is open" : `Waiting for ${seatName(openSeat)}`
      : botTurn
        ? botError ? "Computer turn interrupted" : "Computer is thinking…"
        : game?.seat === game?.turn
          ? "Your move"
          : `${seatName(game?.turn ?? "w")} to move`;
  const moves = game?.moves ?? [];
  const inviteUrl = game?.mode === "friend" && game.seat && game.status === "waiting"
    ? new URL(roomHref(game.code), window.location.origin)
    : null;
  const localInvite = inviteUrl && /^(?:localhost\.?|.*\.localhost\.?|127(?:\.\d+){3}|\[::1\]|0\.0\.0\.0)$/.test(inviteUrl.hostname);
  const localGame = game?.mode === "local";
  const resultLabel: Record<string, string> = { "1-0": "White wins", "0-1": "Black wins", "1/2-1/2": "Draw", "½-½": "Draw" };
  const result = game?.result ? resultLabel[game.result] ?? game.result : null;
  const sidePicker = <label className="side-picker">
    <span className="field-label">Your side</span>
    <select value={side} disabled={!!busy} onChange={(event) => setSide(event.target.value as SideChoice)}>
      <option value="w">White</option>
      <option value="b">Black</option>
      <option value="random">Random</option>
    </select>
  </label>;

  return (
      <main className="club-main">
        <div className="desk-column">
          <div className="hero">
            <p className="eyebrow"><span /> {lobby ? "THE PLAY DESK" : "THE GAME ROOM"}</p>
            <h1 className={lobby ? undefined : "room-title"}>{lobby ? <>Make your<br /><em>move.</em></> : localGame ? <>Pass &amp; <em>play</em></> : <>Room <em>{game?.code ?? roomCode}</em></>}</h1>
            {lobby && <p className="hero-copy">Play a friend or challenge a local AI opponent.</p>}
            {!lobby && game && <p className="hero-copy">
              {localGame ? "Two players on this computer" : game.difficulty ? `${levels[game.difficulty].label} · ${game.model}` :
                game.rated ? (game.status === "waiting" ? "Rated invite" : "Rated match") : "Casual match"}
              {game.seat === "w" || game.seat === "b" ? ` · You play ${seatName(game.seat)}` : spectator ? " · Spectating" : ""}
              {game.seat && !game.accountSeat && user && " · Guest game on this browser"}
            </p>}
          </div>

          {lobby ? (
            <section className="desk-panel" aria-label="Play desk">
              <div className="mode-picker" role="group" aria-label="Opponent">
                <button type="button" aria-pressed={mode === "friend"} aria-controls="friend-desk" onClick={() => { setMode("friend"); setActionError(""); }}>
                  <Icon name="friend" /> A friend
                </button>
                <button type="button" aria-pressed={mode === "bot"} aria-controls="bot-desk" onClick={() => { setMode("bot"); setOpenModels(true); setActionError(""); }}>
                  <Icon name="bot" /> Computer
                </button>
              </div>
              <div className="desk-content" id="friend-desk" hidden={mode !== "friend"}>
                <div className="friend-actions">
                  <button type="button" className="button primary" disabled={!!busy} onClick={() => createGame("local")}>
                    {busy === "create-local" ? "Starting game…" : "Play on this computer"}<Icon name="arrow" />
                  </button>
                  {sidePicker}
                  <button type="button" className="button secondary" disabled={!!busy} onClick={() => createGame("friend")}>
                    {busy === "create-friend" ? "Creating room…" : "Create an invite room"}<Icon name="link" />
                  </button>
                  {user && <label className="rated-invite">
                    <input type="checkbox" checked={ratedInvite} disabled={!!busy} onChange={(event) => setRatedInvite(event.target.checked)} />
                    <span><strong>Rated invite</strong>
                      <small>{ratedInvite ? "Both players must be signed in for Elo to count." : "Play a casual game with no rating change."}</small>
                    </span>
                  </label>}
                </div>
                <form className="join-form" onSubmit={openRoom}>
                  <label className="field-label" htmlFor="room-input">Have an invite?</label>
                  <div className="join-fields">
                    <input id="room-input" value={roomInput} onChange={(event) => setRoomInput(event.target.value)} placeholder="Room code or link" required autoComplete="off" spellCheck={false} />
                    <button className="button secondary" type="submit" disabled={!!busy}>Join<Icon name="arrow" /></button>
                  </div>
                </form>
              </div>
              <div className="desk-content" id="bot-desk" hidden={mode !== "bot"}>
                {sidePicker}
                {openModels && <ModelDesk onPlay={(model, difficulty) => createGame("bot", model, difficulty)} creating={!!busy} />}
              </div>
              {actionError && <p className="error-message desk-error" role="alert">{actionError}</p>}
              <ResumeGame key={user?.username ?? ""} />
            </section>
          ) : (
            <section className="desk-panel room-panel" aria-label="Room details">
              <div className="room-status" role="status">
                <span className={`signal ${game?.status === "active" ? "on" : ""}`} />
                {game ? gameStatus : loadError ? "Room unavailable" : "Opening room…"}
                {game?.inCheck && game.status === "active" && <span className="check-badge">Check</span>}
              </div>
              <div className="desk-content room-content">
                {loadError && <div className="room-error">
                  <p className="error-message" role="alert">{loadError}</p>
                  <button type="button" className="button secondary" onClick={() => { setLoadError(""); setReload((value) => value + 1); }}>Retry room connection</button>
                </div>}
                {inviteUrl && <div className="invite">
                  <label htmlFor="room-link" className="field-label">Invite link</label>
                  <div className="join-fields">
                    <input id="room-link" ref={shareInput} readOnly value={inviteUrl.href} aria-describedby={localInvite ? "local-invite-help" : undefined} onFocus={(event) => event.currentTarget.select()} />
                    <button className="button secondary" type="button" onClick={() => void copyInvite()}>
                      {copied ? "Copied" : "Copy"}<Icon name={copied ? "check" : "link"} />
                    </button>
                  </div>
                  {localInvite && <p id="local-invite-help" className="muted">This link opens the room on this computer. For a friend on your local network, replace the hostname with this computer’s LAN address and keep the same port.</p>}
                </div>}
                {game?.rated && game.status === "waiting" && <p className="muted rated-notice">
                  {canJoin && !user
                    ? "Log in before joining to play for Elo. Joining as a guest makes this match casual."
                    : "If both players sign in, the result updates their Elo and shows both usernames on the leaderboard."}
                </p>}
                {canJoin && <button type="button" className="button primary" onClick={joinRoom} disabled={!!busy}>
                  {busy === "join" ? "Taking your seat…" : `Join as ${seatName(openSeat)}`}<Icon name="arrow" />
                </button>}
                {game?.status === "finished" && result && <p className="room-result">{result}</p>}
                {game?.ratingChange && <Link className="room-rating" href="/leaderboard">
                  <Icon name="trophy" />
                  <span>Your Elo <strong>{game.ratingChange.before} → {game.ratingChange.after} ({eloDelta(game.ratingChange.delta)})</strong></span>
                  <span>Leaderboard <Icon name="arrow" /></span>
                </Link>}
                {game && canReview(game, moves.length) && <Link className={game.result ? "button primary" : "button secondary"}
                  href={`/coach/${game.code}`}><Icon name="bot" /> Review with AI coach <Icon name="arrow" /></Link>}
                {botTurn && botError && (
                  <>
                    <p className="error-message" role="alert">{botError}</p>
                    <button className="button secondary" type="button" disabled={!!busy} onClick={() => void runBot(game.version)}>Retry computer move</button>
                  </>
                )}
                {actionError && <p className="error-message" role="alert">{actionError}</p>}
                {game && <div className="move-history">
                  <h2>Move history</h2>
                  {moves.length
                    ? <div className="history-scroll" ref={history} tabIndex={0} aria-label="Recorded moves">
                        <table>
                          <thead><tr><th scope="col">Move</th><th scope="col">White</th><th scope="col">Black</th></tr></thead>
                          <tbody>{moves.filter((_, index) => index % 2 === 0).map((move, index) => (
                            <tr key={index}><th scope="row">{index + 1}.</th><td>{move.san}</td><td>{moves[index * 2 + 1]?.san}</td></tr>
                          ))}</tbody>
                        </table>
                      </div>
                    : <p className="muted">No moves yet.</p>}
                </div>}
                {game?.seat && game.status === "active" && moves.length > 0 && !busy && (
                  resignVersion === game.version ? <div className="resign-confirm">
                    <p>Resign as {seatName(playerColor!)} and end this game?</p>
                    <div className="hint-controls">
                      <button className="button secondary" onClick={() => setResignVersion(null)}>Keep playing</button>
                      <button className="button secondary" onClick={() => {
                        setResignVersion(null);
                        void mutate("resign", () => request<GameView>(`${url}/resign`, { version: game.version }), (next) => accept(next, "current"));
                      }}>Confirm resignation</button>
                    </div>
                  </div> : <button type="button" className="text-button resign-button" onClick={() => setResignVersion(game.version)}>Resign game</button>
                )}
              </div>
            </section>
          )}
        </div>

        <section className="board-column" ref={boardSection} aria-label={lobby ? "Opening preview" : "Game board"} onKeyDown={(event) => {
          if (event.key === "Escape") setSelection(null);
        }}>
          <div className="board-top">
            <span className="board-heading"><span className="board-indicator" />{lobby ? "OPENING STUDY" : "MATCH BOARD"}</span>
            <button type="button" className="text-button flip-button" aria-pressed={flipped} onClick={() => setManuallyFlippedAt(flipped ? null : viewVersion)}><Icon name="flip" /> Flip board</button>
          </div>
          <ChessBoard chess={chess} orientation={orientation} selected={selected} targets={targets} lastMove={lastMove} canPlay={game?.status === "active" && !!game.seat} canMove={canMove} onSquare={activateSquare} />
          <div className="board-bottom">
            {lobby ? <><span>Ruy López <span className="caption-divider">/</span> Morphy Defense</span><span className="notation">1.e4 e5 2.Nf3 Nc6 3.Bb5 a6</span></>
              : <><span>{game?.status === "finished" ? "Final position" : game ? `${seatName(game.turn)} to move` : "Room position"}</span><span className="notation">{moves.at(-1)?.san}</span></>}
          </div>
        </section>
      {activePromotion && playerColor && <PromotionDialog color={playerColor} onCancel={closePromotion} onPick={(type) => {
        closePromotion();
        playMove(activePromotion.from, activePromotion.to, type);
      }} />}
      </main>
  );
}
