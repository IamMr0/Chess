import type { Chess, Move } from "chess.js"
import { DEFAULT_DIFFICULTY, type Difficulty } from "./difficulty.ts"
import { rankLegalMoves, type EngineCandidate } from "./engine.ts"
import { BotMoveError, isAllowedModel, isModelInstalled, requestMoveSelection } from "./ollama.ts"

const moveSelection = {
  beginner: { maxCentipawnLoss: 200, mistakeChance: 0.35 },
  casual: { maxCentipawnLoss: 100, mistakeChance: 0.12 },
  intermediate: { maxCentipawnLoss: 50, mistakeChance: 0 },
  advanced: { maxCentipawnLoss: 25, mistakeChance: 0 },
  expert: { maxCentipawnLoss: 10, mistakeChance: 0 },
  grandmaster: { maxCentipawnLoss: null, mistakeChance: 0 },
} satisfies Record<Difficulty, { maxCentipawnLoss: number | null; mistakeChance: number }>

const tools = { isInstalled: isModelInstalled, analyze: rankLegalMoves, select: requestMoveSelection }

function shortlist(ranked: EngineCandidate[], maxCentipawnLoss: number | null): EngineCandidate[] {
  const best = ranked[0]
  const score = best.score
  if (maxCentipawnLoss === null || !score) return [best]
  if (score.type === "mate") {
    // Preserve the engine's mate distance, including the longest defense in a lost position.
    return ranked.filter((candidate) => candidate.score?.type === "mate" && candidate.score.value === score.value)
  }
  return ranked.filter((candidate) => candidate.score?.type === "cp" && candidate.score.value >= score.value - maxCentipawnLoss)
}

export async function chooseBotMove(
  position: Chess,
  model: string,
  agentTools = tools,
  difficulty: Difficulty = DEFAULT_DIFFICULTY,
  signal?: AbortSignal,
): Promise<Move> {
  signal?.throwIfAborted()
  if (position.isGameOver()) throw new BotMoveError("invalid-position", "The game is over.")
  if (!isAllowedModel(model)) throw new BotMoveError("unsupported-model", "Choose a model from the local library.")
  const installed = await agentTools.isInstalled(model, signal)
  signal?.throwIfAborted()
  if (!installed) throw new BotMoveError("not-installed", "Download this model before playing.")

  const legal = position.moves({ verbose: true })
  if (legal.length === 1) return legal[0]
  const { maxCentipawnLoss, mistakeChance } = moveSelection[difficulty]
  const makeMistake = mistakeChance > 0 && Math.random() < mistakeChance
  if (!makeMistake) {
    const mate = legal.find((move) => move.san.endsWith("#"))
    if (mate) return mate
  }

  const legalByUci = new Map(legal.map((move) => [move.lan, move]))
  const analysis = await agentTools.analyze(position, difficulty, signal).catch((cause) => {
    signal?.throwIfAborted()
    throw new BotMoveError("engine", "Stockfish could not analyze this position. Try again.", cause)
  })
  signal?.throwIfAborted()
  const ranked = analysis.filter(({ uci }) => legalByUci.has(uci))
  if (!ranked.length) throw new BotMoveError("engine", "Stockfish returned no legal candidates. Try again.")

  const candidates = shortlist(ranked, maxCentipawnLoss)
  if (makeMistake) {
    // A shallow shortlist still favors its best moves. Occasionally explore the other legal moves.
    const competitive = new Set(candidates.map(({ uci }) => uci))
    const alternatives = legal.filter((move) => !competitive.has(move.lan) && !move.san.endsWith("#"))
    if (alternatives.length > 0) return alternatives[Math.floor(Math.random() * alternatives.length)]
  }

  let choice = candidates[0].uci
  if (candidates.length > 1) {
    const prompt = [
      `Play as ${position.turn() === "w" ? "White" : "Black"}. Choose one of the listed moves.`,
      `Position (FEN): ${position.fen()}`,
      `Recent moves (SAN, oldest first): ${position.history().slice(-12).join(" ") || "Starting position"}`,
      "Candidates in Stockfish rank order, scored from your side. cp means centipawns.",
      ...candidates.map(({ uci, move, score }) => `${uci} (${move.san}): ${score?.type} ${score?.value}`),
      'Prefer sound development, king safety, or a concrete tactic. Return {"move":"<listed UCI move>"}.',
    ].join("\n")
    const choices = candidates.map(({ uci }) => uci)
    const proposed = await agentTools.select(model, prompt, choices, signal)
    signal?.throwIfAborted()
    if (proposed && choices.includes(proposed)) choice = proposed
  }
  return legalByUci.get(choice)!
}
