// Download sizes are decimal GB from the corresponding tags in Ollama's library.
// RAM figures are estimates in GiB for the model and application using a short context.
export const MODEL_CATALOG = [
  {
    id: "qwen2.5:0.5b",
    name: "Qwen2.5 0.5B",
    downloadGB: 0.398,
    recommendedRamGB: 2,
    description: "Smallest download and lowest RAM requirement.",
  },
  {
    id: "gemma3:1b",
    name: "Gemma 3 1B",
    downloadGB: 0.806,
    recommendedRamGB: 3,
    description: "Google’s compact text model for CPU play on smaller machines.",
  },
  {
    id: "qwen2.5:1.5b",
    name: "Qwen2.5 1.5B",
    downloadGB: 0.986,
    recommendedRamGB: 3,
    description: "Compact model for everyday CPU play.",
  },
  {
    id: "qwen2.5:3b",
    name: "Qwen2.5 3B",
    downloadGB: 1.9,
    recommendedRamGB: 4,
    description: "Mid-sized model for machines with more memory.",
  },
  {
    id: "llama3.2:3b",
    name: "Llama 3.2 3B",
    downloadGB: 2.0,
    recommendedRamGB: 4,
    description: "Meta’s instruction-tuned model for mid-sized CPU setups.",
  },
  {
    id: "qwen2.5:7b",
    name: "Qwen2.5 7B",
    downloadGB: 4.7,
    recommendedRamGB: 8,
    description: "A larger Qwen2.5 model for higher-memory machines.",
  },
  {
    id: "qwen3:8b",
    name: "Qwen3 8B",
    downloadGB: 5.2,
    recommendedRamGB: 10,
    description: "A larger Qwen model using direct responses to keep turns shorter.",
  },
] as const

const allowedModels = new Set<string>(MODEL_CATALOG.map(({ id }) => id))
const TAGS_TIMEOUT_MS = 4_000
const INFERENCE_TIMEOUT_MS = 60_000

type BotMoveErrorCode = "unavailable" | "inference" | "engine" | "unsupported-model" | "not-installed" | "invalid-position"

export class BotMoveError extends Error {
  readonly code: BotMoveErrorCode
  readonly retryable: boolean

  constructor(code: BotMoveErrorCode, message: string, cause?: unknown) {
    super(message, { cause })
    this.name = "BotMoveError"
    this.code = code
    this.retryable = code === "unavailable" || code === "inference" || code === "engine"
  }
}

export function isAllowedModel(model: string): boolean {
  return allowedModels.has(model)
}

export function ollamaRequest(path: string, init: RequestInit): Promise<Response> {
  const baseUrl = process.env.OLLAMA_BASE_URL ?? "http://ollama:11434"
  return fetch(new URL(path, baseUrl), { ...init, cache: "no-store", redirect: "error" })
}

export async function listInstalledModels(signal?: AbortSignal): Promise<Set<string>> {
  signal?.throwIfAborted()
  const timeout = AbortSignal.timeout(TAGS_TIMEOUT_MS)
  try {
    const response = await ollamaRequest("/api/tags", {
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`Model list returned HTTP ${response.status}.`)
    }
    const data: { models?: { name?: string; model?: string }[] } = await response.json()
    signal?.throwIfAborted()
    if (!Array.isArray(data.models)) throw new Error("Invalid model list.")
    const installed = new Set<string>()
    for (const entry of data.models) {
      const names = [entry?.name, entry?.model].filter(
        (name): name is string => typeof name === "string" && name.trim().length > 0,
      )
      if (!names.length) throw new Error("Invalid model list entry.")
      for (const name of names) {
        if (isAllowedModel(name)) installed.add(name)
      }
    }
    return installed
  } catch (error) {
    signal?.throwIfAborted()
    throw new BotMoveError("unavailable", "Could not reach the local Ollama model library. Try again.", error)
  }
}

export async function isModelInstalled(model: string, signal?: AbortSignal): Promise<boolean> {
  if (!isAllowedModel(model)) return false
  return (await listInstalledModels(signal)).has(model)
}

export async function requestMoveSelection(
  model: string,
  prompt: string,
  choices: string[],
  signal?: AbortSignal,
): Promise<string | null> {
  signal?.throwIfAborted()
  const timeout = AbortSignal.timeout(INFERENCE_TIMEOUT_MS)
  let generated: string
  try {
    const response = await ollamaRequest("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      body: JSON.stringify({
        model,
        prompt,
        stream: false,
        ...(model === "qwen3:8b" && { think: false }),
        format: {
          type: "object",
          properties: { move: { type: "string", enum: choices } },
          required: ["move"],
          additionalProperties: false,
        },
        options: { temperature: 0, num_ctx: 2048, num_predict: 48 },
      }),
    })
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status === 404) {
        throw new BotMoveError("not-installed", "Download this model before playing.")
      }
      throw new Error(`Inference returned HTTP ${response.status}.`)
    }
    const result: { response?: unknown } = await response.json()
    signal?.throwIfAborted()
    if (typeof result.response !== "string") throw new Error("Invalid inference response.")
    generated = result.response
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof BotMoveError) throw error
    throw new BotMoveError("inference", "Ollama could not generate a move. Try again.", error)
  }

  try {
    const selected: unknown = JSON.parse(generated)?.move
    return typeof selected === "string" ? selected : null
  } catch {
    return null
  }
}
