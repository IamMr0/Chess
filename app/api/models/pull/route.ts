import { isAllowedModel, listInstalledModels, ollamaRequest } from "@/lib/ollama"

export const runtime = "nodejs"

const PULL_TIMEOUT_MS = 20 * 60_000
const MAX_REQUEST_BYTES = 1_024
const MAX_EVENT_CHARS = 16_384
const MAX_QUEUED_EVENTS = 16
const INTERRUPTED = "The model download was interrupted. Try again."
const STREAM_HEADERS = {
  "Content-Type": "application/x-ndjson; charset=utf-8",
  "Cache-Control": "no-store, no-transform",
  "X-Accel-Buffering": "no",
}

type PullEvent = { status: string; completed?: number; total?: number; error?: string }

let pullInProgress = false

function errorResponse(status: number, error: string): Response {
  return new Response(JSON.stringify({ status: "error", error }) + "\n", {
    status,
    headers: STREAM_HEADERS,
  })
}

function sameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site")
  if (site && site !== "same-origin" && site !== "none") return false
  const origin = request.headers.get("origin")
  if (origin === null) return true

  const target = new URL(request.url)
  if (origin === target.origin) return true
  // Next can normalize the URL to its bind address while preserving the browser's Host.
  const host = request.headers.get("host")
  const protocol = request.headers.get("x-forwarded-proto") ?? target.protocol.slice(0, -1)
  return Boolean(host && (protocol === "http" || protocol === "https") && origin === `${protocol}://${host}`)
}

async function readModel(request: Request): Promise<unknown> {
  if (!request.body) return undefined
  const reader = request.body.getReader()
  const { signal } = request
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let text = ""
  let length = 0
  let canceled: Promise<void> | undefined
  const cancel = () => {
    canceled = reader.cancel(signal.reason).catch(() => {})
  }
  signal.addEventListener("abort", cancel, { once: true })
  try {
    signal.throwIfAborted()
    for (;;) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) return JSON.parse(text + decoder.decode())?.model
      length += value.byteLength
      if (length > MAX_REQUEST_BYTES) return undefined
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    signal.removeEventListener("abort", cancel)
    await (canceled ?? reader.cancel().catch(() => {}))
    reader.releaseLock()
  }
}

async function pullModel(model: string, signal: AbortSignal, emit: (event: PullEvent) => void): Promise<void> {
  signal.throwIfAborted()
  const response = await ollamaRequest("/api/pull", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, stream: true }),
    signal,
  })
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new Error("Ollama rejected the download. Check the local service and try again.")
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let pending = ""
  let lastProgress = 0
  let lastStatus = ""
  let canceled: Promise<void> | undefined
  const cancelReader = () => {
    canceled = reader.cancel(signal.reason).catch(() => {})
  }

  function consumeLine(line: string): boolean {
    if (!line.trim()) return false
    if (line.length > MAX_EVENT_CHARS) throw new Error("Ollama sent an invalid download event.")
    const event = JSON.parse(line) as Partial<PullEvent> | null
    if (!event || typeof event !== "object") throw new Error("Ollama sent an invalid download event.")
    const { status, completed, total, error } = event
    if (error || status === "error") throw new Error("Ollama reported a download error. Check its logs and try again.")
    if (status === "success") return true
    if (typeof status !== "string") throw new Error("Ollama sent an invalid download event.")

    // Ollama can send frequent progress events for the same layer.
    const now = Date.now()
    const validCompleted = typeof completed === "number" && Number.isFinite(completed) && completed >= 0
    const validTotal = typeof total === "number" && Number.isFinite(total) && total > 0
    if (status !== lastStatus || now - lastProgress >= 200 || (validTotal && completed === total)) {
      emit({
        status,
        ...(validCompleted ? { completed } : {}),
        ...(validTotal ? { total } : {}),
      })
      lastStatus = status
      lastProgress = now
    }
    return false
  }

  signal.addEventListener("abort", cancelReader, { once: true })
  try {
    signal.throwIfAborted()
    for (;;) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      try {
        pending += decoder.decode(value, { stream: !done })
      } catch {
        throw new Error("Ollama sent an invalid download event.")
      }
      const lines = pending.split("\n")
      pending = lines.pop() ?? ""
      if (lines.some(consumeLine) || (done && consumeLine(pending))) break
      if (done) throw new Error("The download ended before Ollama confirmed success. Try again.")
      if (pending.length > MAX_EVENT_CHARS) throw new Error("Ollama sent an invalid download event.")
    }
  } finally {
    signal.removeEventListener("abort", cancelReader)
    await (canceled ?? reader.cancel().catch(() => {}))
    reader.releaseLock()
  }

  signal.throwIfAborted()
  if (!(await listInstalledModels(signal)).has(model)) {
    throw new Error("Ollama has yet to list the downloaded model. Refresh the library and try again.")
  }
  signal.throwIfAborted()
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return errorResponse(403, "Downloads must be started from this app.")
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return errorResponse(415, "Send a JSON model selection.")
  }

  const model = await readModel(request).catch(() => undefined)
  if (request.signal.aborted) return errorResponse(400, INTERRUPTED)
  if (typeof model !== "string" || !isAllowedModel(model)) {
    return errorResponse(400, "Choose a model from the local library.")
  }
  if (pullInProgress) return errorResponse(409, "A model download is already in progress.")

  pullInProgress = true
  const cancellation = new AbortController()
  const timeout = AbortSignal.timeout(PULL_TIMEOUT_MS)
  const signal = AbortSignal.any([request.signal, cancellation.signal, timeout])
  const encoder = new TextEncoder()
  let disconnected = false
  let completion: Promise<void> | undefined
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const emit = (event: PullEvent) => {
        if (!disconnected) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"))
      }
      const finish = (event: PullEvent) => {
        pullInProgress = false
        if (disconnected) return
        emit(event)
        controller.close()
      }
      emit({ status: "starting" })
      completion = pullModel(model, signal, (event) => {
        if ((controller.desiredSize ?? 0) > 0) emit(event)
      }).then(
        () => finish({ status: "success" }),
        (error: unknown) => finish({
          status: "error",
          error: timeout.aborted
            ? "The model download timed out. Try again."
            : signal.aborted
              ? INTERRUPTED
              : error instanceof TypeError
                ? "Could not reach the local Ollama service. Try again."
                : error instanceof SyntaxError
                  ? "Ollama sent an invalid download event."
                  : error instanceof Error
                    ? error.message
                    : INTERRUPTED,
        }),
      )
    },
    cancel() {
      disconnected = true
      cancellation.abort()
      return completion
    },
  }, { highWaterMark: MAX_QUEUED_EVENTS })
  return new Response(stream, { headers: STREAM_HEADERS })
}
