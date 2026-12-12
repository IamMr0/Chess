import assert from "node:assert/strict"
import childProcess from "node:child_process"
import { EventEmitter } from "node:events"
import { syncBuiltinESMExports } from "node:module"
import { PassThrough } from "node:stream"
import test from "node:test"
import { Chess } from "chess.js"
import { evaluateGame, rankLegalMoves } from "../lib/engine.ts"

function mockStockfish(t, onSearch = () => {}) {
  const engine = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill: t.mock.fn(() => true),
  })
  const histories = []
  const options = []
  let position
  let pending = ""
  const send = (...lines) => engine.stdout.write(lines.join("\n") + "\n")
  engine.stdin.setEncoding("utf8")
  engine.stdin.on("data", (chunk) => {
    pending += chunk
    const commands = pending.split("\n")
    pending = commands.pop()
    for (const command of commands) {
      if (command === "uci") send("id name Mock Stockfish", "uciok")
      if (command === "isready") send("readyok")
      if (command.startsWith("setoption ")) options.push(command)
      if (command.startsWith("position ")) position = command
      if (command.startsWith("go ")) {
        histories.push(position)
        onSearch({ command, position, send, engine })
      }
    }
  })
  const spawn = t.mock.method(childProcess, "spawn", () => engine)
  syncBuiltinESMExports()
  t.after(() => {
    spawn.mock.restore()
    syncBuiltinESMExports()
    engine.stdout.destroy()
  })
  return { engine, histories, options, spawn }
}

function boardFor(position) {
  const board = new Chess()
  const history = position.split(" moves ")[1]
  for (const move of history?.split(" ") ?? []) board.move(move)
  return board
}

function sendFirstLegal({ position, send }) {
  const best = boardFor(position).moves({ verbose: true })[0].lan
  send(`info depth 12 multipv 1 score cp 25 nodes 20 pv ${best}`, `bestmove ${best}`)
}

test("reuses one engine and searches the initial position and every full-history prefix", async (t) => {
  const seen = []
  const moves = ["e2e4", "e7e5"]
  const { engine, histories, options, spawn } = mockStockfish(t, ({ position, command, send }) => {
    assert.equal(command, "go depth 12 movetime 150")
    if (position === "position startpos") {
      send(
        "info depth 9 multipv 1 score cp 18 nodes 200 pv e2e4 e7e5 g1f3 b8c6 f1b5 a7a6",
        "info depth 10 multipv 1 score cp 80 lowerbound nodes 250 pv e2e4 e7e5",
        "info depth 11 multipv 1 score cp 12 nodes 301 pv d2d4 d7d5",
        "bestmove e2e4 ponder e7e5",
      )
    } else if (position.endsWith("moves e2e4")) {
      send("info depth 12 multipv 1 score cp -18 pv c7c5 h8h7", "bestmove c7c5")
    } else {
      send("info depth 12 multipv 1 score mate -3 nodes 200 pv g1f3", "bestmove g1f3")
    }
  })
  const results = await evaluateGame(moves, new AbortController().signal, (...args) => seen.push(args))
  assert.deepEqual(histories, ["position startpos", "position startpos moves e2e4", "position startpos moves e2e4 e7e5"])
  assert.deepEqual(options, ["setoption name Threads value 1", "setoption name MultiPV value 1"])
  assert.equal(spawn.mock.callCount(), 1)
  assert.deepEqual(seen, [[1, 3], [2, 3], [3, 3]])
  assert.deepEqual(results, [
    { score: { type: "cp", value: 18 }, line: ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5"] },
    { score: { type: "cp", value: -18 }, line: ["c7c5"] },
    { score: { type: "mate", value: -3 }, line: ["g1f3"] },
  ])
  assert.equal(engine.kill.mock.callCount(), 1)
  assert.ok(engine.stdin.destroyed)
})

test("scores threefold repetition from game history without searching the terminal position", async (t) => {
  const { histories } = mockStockfish(t, sendFirstLegal)
  const moves = ["g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "g8f6", "f3g1", "f6g8"]
  const results = await evaluateGame(moves, new AbortController().signal, () => {})
  assert.equal(results.length, 9)
  assert.equal(histories.length, 8)
  assert.deepEqual(results[4].score, { type: "cp", value: 25 })
  assert.deepEqual(results[8], { score: { type: "cp", value: 0 }, line: [] })
})

test("scores checkmate as mate zero with an empty line", async (t) => {
  const { histories } = mockStockfish(t, sendFirstLegal)
  const moves = ["f2f3", "e7e5", "g2g4", "d8h4"]
  const results = await evaluateGame(moves, new AbortController().signal, () => {})
  assert.equal(histories.length, 4)
  assert.deepEqual(results[4], { score: { type: "mate", value: 0 }, line: [] })
})

test("honors an already aborted signal without starting Stockfish", async (t) => {
  const { spawn } = mockStockfish(t)
  const reason = new Error("Cancelled")
  await assert.rejects(evaluateGame([], AbortSignal.abort(reason), () => {}), (error) => error === reason)
  assert.equal(spawn.mock.callCount(), 0)
})

test("aborts a stalled search and cleans up the engine", async (t) => {
  const abort = new AbortController()
  const reason = new Error("Cancelled")
  const { engine } = mockStockfish(t, () => abort.abort(reason))
  await assert.rejects(evaluateGame([], abort.signal, () => assert.fail("Unexpected progress")), (error) => error === reason)
  assert.equal(engine.kill.mock.callCount(), 1)
  assert.ok(engine.stdin.destroyed)
})

test("bounds an unresponsive search and cleans up the engine", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { engine } = mockStockfish(t, () => t.mock.timers.tick(1_500))
  await assert.rejects(evaluateGame([], new AbortController().signal, () => {}), /Stockfish review timed out/)
  assert.equal(engine.kill.mock.callCount(), 1)
  assert.ok(engine.stdin.destroyed)
})

test("a canceled bot search kills Stockfish and an already aborted search never spawns it", async (t) => {
  const controller = new AbortController()
  const reason = new Error("Turn cancelled")
  const { engine, spawn } = mockStockfish(t, () => controller.abort(reason))
  const board = new Chess()

  await assert.rejects(
    rankLegalMoves(board, "intermediate", AbortSignal.abort(reason)),
    (error) => error === reason,
  )
  assert.equal(spawn.mock.callCount(), 0)

  await assert.rejects(rankLegalMoves(board, "intermediate", controller.signal), (error) => error === reason)
  assert.equal(spawn.mock.callCount(), 1)
  assert.equal(engine.kill.mock.callCount(), 1)
  assert.ok(engine.stdin.destroyed)
})

test("the bot still requests four candidates using its original search budget", async (t) => {
  const board = new Chess()
  board.move("e4")
  const { options } = mockStockfish(t, ({ position, command, send }) => {
    assert.match(position, /^position fen .+ moves e2e4$/)
    assert.equal(command, "go depth 12 movetime 450")
    send(
      "info depth 12 multipv 1 score cp 20 nodes 800 pv e7e5",
      "info depth 12 multipv 2 score cp 15 nodes 800 pv c7c5",
      "info depth 12 multipv 3 score cp 10 nodes 800 pv e7e6",
      "info depth 12 multipv 4 score cp 5 nodes 800 pv c7c6",
      "bestmove e7e5",
    )
  })
  const candidates = await rankLegalMoves(board)
  assert.deepEqual(options, ["setoption name Threads value 1", "setoption name MultiPV value 4"])
  assert.deepEqual(candidates.map(({ uci }) => uci), ["e7e5", "c7c5", "e7e6", "c7c6"])
})

const searchesByDifficulty = [
  ["beginner", 4, 75, 6],
  ["casual", 8, 220, 5],
  ["intermediate", 12, 450, 4],
  ["advanced", 15, 750, 3],
  ["expert", 18, 1_100, 2],
  ["grandmaster", 22, 1_600, 1],
]

for (const [difficulty, depth, timeMs, candidateCount] of searchesByDifficulty) {
  test(`${difficulty} requests its bounded Stockfish search`, async (t) => {
    const board = new Chess()
    const moves = board.moves({ verbose: true }).slice(0, candidateCount).map(({ lan }) => lan)
    const { engine, options } = mockStockfish(t, ({ command, send }) => {
      assert.equal(command, `go depth ${depth} movetime ${timeMs}`)
      send(
        ...moves.map((uci, i) => `info depth ${depth} multipv ${i + 1} score cp ${20 - i} pv ${uci}`),
        `bestmove ${moves[0]}`,
      )
    })
    assert.deepEqual((await rankLegalMoves(board, difficulty)).map(({ uci }) => uci), moves)
    assert.deepEqual(options, ["setoption name Threads value 1", `setoption name MultiPV value ${candidateCount}`])
    assert.equal(engine.kill.mock.callCount(), 1)
  })
}

test("a new best move in an unfinished search cannot inherit its older losing score", async (t) => {
  mockStockfish(t, ({ send }) => send(
    "info depth 9 multipv 1 score cp 5 nodes 800 pv e2e4",
    "info depth 9 multipv 2 score cp -10 nodes 800 pv d2d4",
    "info depth 9 multipv 3 score cp -90 nodes 800 pv g1f3",
    "info depth 9 multipv 4 score cp -160 nodes 800 pv a2a4",
    "info depth 10 multipv 1 score cp 120 nodes 900 pv a2a4",
    "bestmove a2a4",
  ))
  const ranked = await rankLegalMoves(new Chess())
  assert.deepEqual(ranked.map(({ uci }) => uci), ["a2a4"])
})

test("a bound from an unfinished MultiPV search is not an exact alternative", async (t) => {
  mockStockfish(t, ({ send }) => send(
    "info depth 7 multipv 1 score cp 25 nodes 800 pv d2d4",
    "info depth 7 multipv 2 score cp 22 upperbound nodes 800 pv e2e4",
    "info depth 7 multipv 3 score cp 10 nodes 800 pv g1f3",
    "info depth 7 multipv 4 score cp 5 nodes 800 pv c2c4",
    "bestmove d2d4",
  ))
  assert.deepEqual((await rankLegalMoves(new Chess())).map(({ uci }) => uci), ["d2d4"])
})
