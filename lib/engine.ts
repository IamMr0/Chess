import { spawn } from "node:child_process"
import { createInterface } from "node:readline"
import { Chess, type Move } from "chess.js"
import { DEFAULT_DIFFICULTY, type Difficulty } from "./difficulty.ts"

const botSearch = {
  beginner: { depth: 4, timeMs: 75, candidateCount: 6 },
  casual: { depth: 8, timeMs: 220, candidateCount: 5 },
  intermediate: { depth: 12, timeMs: 450, candidateCount: 4 },
  advanced: { depth: 15, timeMs: 750, candidateCount: 3 },
  expert: { depth: 18, timeMs: 1_100, candidateCount: 2 },
  grandmaster: { depth: 22, timeMs: 1_600, candidateCount: 1 },
} satisfies Record<Difficulty, { depth: number; timeMs: number; candidateCount: number }>

const PROCESS_TIMEOUT_MS = 4_000
const REVIEW_SEARCH_DEPTH = 12
const REVIEW_SEARCH_MS = 150
// Give the process time to return its final bestmove after the UCI search limit.
const REVIEW_RESPONSE_TIMEOUT_MS = 1_500
const REVIEW_LINE_LENGTH = 5

export type EngineScore = { type: "cp" | "mate"; value: number }

export type EngineCandidate = {
  move: Move
  uci: string
  score?: EngineScore
}

function startStockfish() {
  // Stockfish is supplied by the runtime environment.
  return spawn(/* turbopackIgnore: true */ process.env.STOCKFISH_PATH ?? "/usr/games/stockfish", [], {
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
  })
}

export async function rankLegalMoves(
  position: Chess,
  difficulty: Difficulty = DEFAULT_DIFFICULTY,
  signal?: AbortSignal,
): Promise<EngineCandidate[]> {
  signal?.throwIfAborted()
  const { depth: searchDepth, timeMs, candidateCount } = botSearch[difficulty]
  const legalMoves = new Map(position.moves({ verbose: true }).map((move) => [
    move.from + move.to + (move.promotion ?? ""), move,
  ]))
  const multiPv = Math.min(candidateCount, legalMoves.size)
  const searches = new Map<number, Map<number, EngineCandidate>>()
  const history = position.history({ verbose: true })
  const root = history[0]?.before ?? position.fen()
  const moves = history.length ? " moves " + history.map((move) => move.lan).join(" ") : ""

  return new Promise((resolve, reject) => {
    const engine = startStockfish()
    const lines = createInterface({ input: engine.stdout, crlfDelay: Infinity })
    let finished = false
    let phase: "uci" | "ready" | "search" = "uci"
    const timer = setTimeout(() => fail(new Error("Stockfish timed out.")), PROCESS_TIMEOUT_MS)

    function cleanup() {
      if (finished) return false
      finished = true
      clearTimeout(timer)
      signal?.removeEventListener("abort", onAbort)
      lines.close()
      engine.stdin.destroy()
      engine.kill("SIGKILL")
      return true
    }

    function fail(error: unknown) {
      if (cleanup()) reject(error)
    }

    function onAbort() {
      fail(signal?.reason)
    }

    engine.on("error", fail)
    engine.stdin.on("error", fail)
    lines.on("error", fail)
    engine.on("close", () => fail(new Error("Stockfish stopped before producing a move.")))
    lines.on("line", (line) => {
      if (finished) return
      if (phase === "uci" && line === "uciok") {
        phase = "ready"
        engine.stdin.write(`setoption name Threads value 1\nsetoption name MultiPV value ${multiPv}\nisready\n`)
        return
      }
      if (phase === "ready" && line === "readyok") {
        phase = "search"
        engine.stdin.write(`position fen ${root}${moves}\ngo depth ${searchDepth} movetime ${timeMs}\n`)
        return
      }
      if (phase !== "search") return

      const best = /^bestmove (\S+)/.exec(line)
      if (best) {
        const move = legalMoves.get(best[1])
        if (!move) {
          fail(new Error("Stockfish did not produce a legal move."))
          return
        }
        // MultiPV can print a partially updated set when the time limit hits.
        const complete = [...searches.entries()]
          .sort(([a], [b]) => b - a)
          .map(([, variations]) => variations)
          .find((variations) => variations.size === multiPv &&
            new Set([...variations.values()].map(({ uci }) => uci)).size === multiPv)
        const ranked = complete ? [...complete.entries()].sort(([a], [b]) => a - b).map(([, candidate]) => candidate) : []
        // If the final search changed the winner, its old score is not a
        // baseline for deciding which alternatives are still competitive.
        if (cleanup()) resolve(ranked[0]?.uci === best[1] ? ranked : [{ uci: best[1], move }])
        return
      }

      const info = /^info depth (\d+) .*?\bmultipv (\d+) score (cp|mate) (-?\d+) .*?\bpv (\S+)/.exec(line)
      if (!info) return
      const [, depth, rank, scoreType, value, uci] = info
      const move = legalMoves.get(uci)
      if (!move || Number(rank) < 1 || Number(rank) > multiPv) return
      const variations = searches.get(Number(depth)) ?? new Map<number, EngineCandidate>()
      if (/\b(?:upperbound|lowerbound)\b/.test(line)) {
        variations.delete(Number(rank))
        return
      }
      variations.set(Number(rank), {
        move,
        uci,
        score: { type: scoreType === "mate" ? "mate" : "cp", value: Number(value) },
      })
      searches.set(Number(depth), variations)
    })

    signal?.addEventListener("abort", onAbort, { once: true })
    engine.stdin.write("uci\n")
  })
}

function openReviewEngine(signal: AbortSignal) {
  const engine = startStockfish()
  const lines = createInterface({ input: engine.stdout, crlfDelay: Infinity })
  const failure = new AbortController()
  const interrupted = AbortSignal.any([signal, failure.signal])
  const fail = (error: Error) => failure.abort(error)
  engine.on("error", fail)
  engine.stdin.on("error", fail)
  lines.on("error", fail)
  engine.on("close", () => fail(new Error("Stockfish stopped during the review.")))

  function request<T>(commands: string, timeout: number, read: (line: string) => T | undefined): Promise<T> {
    interrupted.throwIfAborted()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => onError(new Error("Stockfish review timed out.")), timeout)
      function cleanup() {
        clearTimeout(timer)
        lines.off("line", onLine)
        interrupted.removeEventListener("abort", onAbort)
      }
      function onError(error: unknown) {
        cleanup()
        reject(error)
      }
      function onAbort() {
        onError(interrupted.reason)
      }
      function onLine(line: string) {
        try {
          const result = read(line)
          if (result !== undefined) {
            cleanup()
            resolve(result)
          }
        } catch (error) {
          onError(error)
        }
      }

      lines.on("line", onLine)
      interrupted.addEventListener("abort", onAbort, { once: true })
      engine.stdin.write(commands + "\n", (error) => {
        if (error) onError(error)
      })
    })
  }

  return {
    request,
    close() {
      lines.close()
      engine.stdin.destroy()
      engine.kill("SIGKILL")
    },
  }
}

type Evaluation = { score: EngineScore; line: string[] }
type SearchVariation = Evaluation & { depth: number; bounded: boolean }

function playUci(position: Chess, uci: string) {
  const move = position.move({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci[4],
  })
  if (move.lan !== uci) {
    position.undo()
    throw new Error(`Invalid UCI move: ${uci}`)
  }
}

function legalVariation(position: Chess, variation: string[]): string[] {
  const line: string[] = []
  try {
    for (const uci of variation.slice(0, REVIEW_LINE_LENGTH)) {
      try {
        playUci(position, uci)
      } catch {
        break
      }
      line.push(uci)
      if (position.isGameOver()) break
    }
  } finally {
    for (const _ of line) position.undo()
  }
  return line
}

function readReviewSearch(position: Chess) {
  const variations = new Map<string, SearchVariation>()
  return (line: string): Evaluation | undefined => {
    const best = /^bestmove (\S+)/.exec(line)?.[1]
    if (best) {
      const variation = variations.get(best)
      if (!variation) throw new Error("Stockfish did not score its best review move.")
      const legal = legalVariation(position, variation.line)
      if (!legal.length) throw new Error("Stockfish returned an illegal best review move.")
      return { score: variation.score, line: legal }
    }

    const info = /^info depth (\d+)\b.*?\bscore (cp|mate) (-?\d+)\b( upperbound| lowerbound)?.*?\bpv (.+)$/.exec(line)
    if (!info) return
    const [, depthText, type, value, bound, pv] = info
    const depth = Number(depthText)
    const bounded = Boolean(bound)
    const moves = pv.trim().split(/\s+/)
    const previous = variations.get(moves[0])
    if (previous && (bounded === previous.bounded ? depth < previous.depth : bounded)) return
    variations.set(moves[0], {
      depth,
      bounded,
      score: { type: type === "mate" ? "mate" : "cp", value: Number(value) },
      line: moves,
    })
  }
}

export async function evaluateGame(
  moves: string[],
  signal: AbortSignal,
  progress: (done: number, total: number) => void,
): Promise<Evaluation[]> {
  signal.throwIfAborted()
  const position = new Chess()
  const engine = openReviewEngine(signal)
  const results: Evaluation[] = []
  const total = moves.length + 1
  let history = "position startpos"

  try {
    await engine.request("uci", PROCESS_TIMEOUT_MS, (line) => line === "uciok" || undefined)
    await engine.request(
      "setoption name Threads value 1\nsetoption name MultiPV value 1\nisready",
      PROCESS_TIMEOUT_MS,
      (line) => line === "readyok" || undefined,
    )
    for (let ply = 0; ply < total; ply++) {
      signal.throwIfAborted()
      if (ply > 0) {
        const move = moves[ply - 1]
        playUci(position, move)
        history += ply === 1 ? ` moves ${move}` : ` ${move}`
      }

      if (position.isCheckmate()) {
        results.push({ score: { type: "mate", value: 0 }, line: [] })
      } else if (position.isDraw()) {
        results.push({ score: { type: "cp", value: 0 }, line: [] })
      } else {
        results.push(await engine.request(
          `${history}\ngo depth ${REVIEW_SEARCH_DEPTH} movetime ${REVIEW_SEARCH_MS}`,
          REVIEW_RESPONSE_TIMEOUT_MS,
          readReviewSearch(position),
        ))
      }
      signal.throwIfAborted()
      progress(results.length, total)
    }
    signal.throwIfAborted()
    return results
  } finally {
    engine.close()
  }
}
