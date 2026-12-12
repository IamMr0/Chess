import assert from "node:assert/strict"
import test from "node:test"
import { Chess } from "chess.js"
import { chooseBotMove } from "../lib/chess-agent.ts"

const model = "qwen2.5:0.5b"
const noCall = () => assert.fail("Unexpected tool call")
const installed = { isInstalled: async () => true, analyze: noCall, select: noCall }

function candidate(position, san, value, type = "cp") {
  const move = position.moves({ verbose: true }).find((move) => move.san === san)
  assert.ok(move)
  return { move, uci: move.lan, score: { type, value } }
}

test("takes immediate mate and the only legal defense without engine or model calls", async () => {
  const mate = new Chess()
  for (const move of ["f3", "e5", "g4"]) mate.move(move)
  assert.equal((await chooseBotMove(mate, model, installed)).san, "Qh4#")
  const forced = new Chess("k7/8/1K6/8/8/8/8/7R b - - 0 1")
  assert.equal((await chooseBotMove(forced, model, installed)).lan, "a8b8")
})

test("uses the actual game history and offers only competitive moves to the selected model", async () => {
  const position = new Chess()
  position.move("e4")
  const ranked = [candidate(position, "e5", 15), candidate(position, "c5", -35), candidate(position, "f6", -36)]
  const move = await chooseBotMove(position, "gemma3:1b", {
    ...installed,
    analyze: async (board) => {
      assert.deepEqual(board.history(), ["e4"])
      return ranked
    },
    select: async (id, prompt, choices) => {
      assert.equal(id, "gemma3:1b")
      assert.match(prompt, /Play as Black/)
      assert.match(prompt, /oldest first\): e4/)
      assert.deepEqual(choices, ["e7e5", "c7c5"])
      return "c7c5"
    },
  })
  assert.equal(move.san, "c5")
  assert.deepEqual(position.history(), ["e4"])
})

test("successive levels tighten the shortlist and Grandmaster always takes the first legal engine choice", async (t) => {
  t.mock.method(Math, "random", () => 0.9)
  const board = new Chess()
  const ranked = [
    candidate(board, "e4", 25),
    candidate(board, "d4", 15),
    candidate(board, "Nf3", 5),
    candidate(board, "c4", -15),
    candidate(board, "b3", -50),
    candidate(board, "h3", -125),
  ]
  const profiles = [
    ["beginner", ["e2e4", "d2d4", "g1f3", "c2c4", "b2b3", "h2h3"]],
    ["casual", ["e2e4", "d2d4", "g1f3", "c2c4", "b2b3"]],
    ["intermediate", ["e2e4", "d2d4", "g1f3", "c2c4"]],
    ["advanced", ["e2e4", "d2d4", "g1f3"]],
    ["expert", ["e2e4", "d2d4"]],
    ["grandmaster", ["e2e4"]],
  ]
  for (const [difficulty, shortlist] of profiles) {
    const select = t.mock.fn(async (_model, _prompt, choices) => {
      assert.deepEqual(choices, shortlist)
      return choices.at(-1)
    })
    const move = await chooseBotMove(board, model, {
      ...installed,
      analyze: async (_board, level) => {
        assert.equal(level, difficulty)
        return [{ ...ranked[0], uci: "e2e8" }, ...ranked]
      },
      select,
    }, difficulty)
    assert.equal(move.lan, shortlist.at(-1), difficulty)
    assert.equal(select.mock.callCount(), shortlist.length > 1 ? 1 : 0, difficulty)
  }
  assert.deepEqual(board.history(), [])
})

test("Beginner and Casual can play unranked legal moves, with more mistakes on Beginner", async (t) => {
  let roll = 0.2
  t.mock.method(Math, "random", () => roll)
  const board = new Chess()
  const ranked = [candidate(board, "e4", 30), candidate(board, "d4", 10)]
  const select = t.mock.fn(async () => "d2d4")
  const agentTools = { ...installed, analyze: async () => ranked, select }

  function assertUnranked(move) {
    assert.ok(board.moves({ verbose: true }).some(({ lan }) => lan === move.lan))
    assert.ok(!ranked.some(({ uci }) => uci === move.lan))
  }

  assertUnranked(await chooseBotMove(board, model, agentTools, "beginner"))
  assert.equal((await chooseBotMove(board, model, agentTools, "casual")).lan, "d2d4")
  roll = 0.05
  assertUnranked(await chooseBotMove(board, model, agentTools, "casual"))
  assert.equal((await chooseBotMove(board, model, agentTools, "intermediate")).lan, "d2d4")
  assert.equal(select.mock.callCount(), 2)
})

test("a Beginner mistake can miss immediate mate while Intermediate takes it", async (t) => {
  t.mock.method(Math, "random", () => 0)
  const board = new Chess()
  for (const move of ["f3", "e5", "g4"]) board.move(move)
  const mate = candidate(board, "Qh4#", 1, "mate")
  const mistake = await chooseBotMove(board, model, { ...installed, analyze: async () => [mate] }, "beginner")
  assert.doesNotMatch(mistake.san, /#$/)
  assert.equal((await chooseBotMove(board, model, installed, "intermediate")).san, "Qh4#")
})

test("an invalid, out-of-shortlist, or empty proposal falls back to the first legal candidate", async () => {
  const position = new Chess()
  const ranked = [candidate(position, "e4", 20), candidate(position, "d4", 12)]
  for (const proposal of ["e2e8", "a2a3", null]) {
    const move = await chooseBotMove(position, model, { ...installed, analyze: async () => ranked, select: async () => proposal })
    assert.equal(move.lan, "e2e4")
  }
})

test("protects a forced mate and keeps promotion identity in returned moves", async () => {
  const board = new Chess()
  const ranked = [candidate(board, "d4", 3, "mate"), candidate(board, "e4", 6, "mate"), candidate(board, "a3", 120)]
  const move = await chooseBotMove(board, model, { ...installed, analyze: async () => ranked })
  assert.equal(move.lan, "d2d4")

  const promotion = new Chess("8/P6k/8/8/8/8/7K/8 w - - 0 1")
  const promotions = [candidate(promotion, "a8=Q", 600), candidate(promotion, "a8=R", 200)]
  assert.equal((await chooseBotMove(promotion, model, { ...installed, analyze: async () => promotions })).promotion, "q")
})

test("respects threefold repetition and the installed model requirement", async () => {
  const draw = new Chess()
  for (const move of ["Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8"]) draw.move(move)
  const offline = { ...installed, isInstalled: noCall }
  await assert.rejects(chooseBotMove(draw, model, offline), { code: "invalid-position" })
  await assert.rejects(chooseBotMove(new Chess(), "unknown", offline), { code: "unsupported-model" })
  await assert.rejects(chooseBotMove(new Chess(), model, { ...installed, isInstalled: async () => false }), { code: "not-installed" })
  await assert.rejects(chooseBotMove(new Chess(), model, { ...installed, isInstalled: async () => false }, "grandmaster"), { code: "not-installed" })
})

test("reports analysis and inference failures so the turn can be retried", async () => {
  const board = new Chess()
  await assert.rejects(chooseBotMove(board, model, { ...installed, analyze: async () => [] }), { code: "engine" })
  const ranked = [candidate(board, "e4", 10), candidate(board, "d4", 0)]
  await assert.rejects(chooseBotMove(board, model, {
    ...installed,
    analyze: async () => ranked,
    select: async () => { throw new Error("Ollama timed out") },
  }), /Ollama timed out/)
})

test("a canceled turn skips model lookup and preserves the cancellation reason from Stockfish", async () => {
  const reason = new Error("Turn cancelled")
  await assert.rejects(
    chooseBotMove(new Chess(), model, { ...installed, isInstalled: noCall }, "intermediate", AbortSignal.abort(reason)),
    (error) => error === reason,
  )

  const controller = new AbortController()
  const analyze = async (_position, _difficulty, signal) => {
    assert.equal(signal, controller.signal)
    controller.abort(reason)
    signal.throwIfAborted()
  }
  await assert.rejects(
    chooseBotMove(new Chess(), model, { ...installed, analyze }, "intermediate", controller.signal),
    (error) => error === reason,
  )
})

for (const endpoint of ["/api/tags", "/api/generate"]) {
  test(`canceling the bot interrupts ${endpoint} and preserves the reason`, async (t) => {
    const controller = new AbortController()
    const reason = new Error("Turn cancelled")
    const board = new Chess()
    const ranked = [candidate(board, "e4", 20), candidate(board, "d4", 12)]
    const started = Promise.withResolvers()
    t.mock.method(globalThis, "fetch", async (url, { signal }) => {
      if (url.pathname !== endpoint) {
        assert.equal(url.pathname, "/api/tags")
        return Response.json({ models: [{ model }] })
      }
      return new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true })
        started.resolve()
      })
    })
    const { isModelInstalled, requestMoveSelection } = await import("../lib/ollama.ts")
    const move = chooseBotMove(board, model, {
      isInstalled: isModelInstalled,
      analyze: async () => ranked,
      select: requestMoveSelection,
    }, "intermediate", controller.signal)
    await started.promise
    controller.abort(reason)
    await assert.rejects(move, (error) => error === reason)
  })
}
