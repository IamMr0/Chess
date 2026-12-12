export class RequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function messageFor(error: unknown) {
  if (error instanceof TypeError) return "Connection interrupted. Please try again.";
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

export async function request<T>(url: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new RequestError(data?.error || "The server could not complete this request.", response.status);
  }
  return data;
}

export async function readJsonLines<T>(body: ReadableStream<Uint8Array>, receive: (data: T) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (pending + decoder.decode(value, { stream: true })).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) receive(JSON.parse(line));
    }
    pending += decoder.decode();
    if (pending.trim()) receive(JSON.parse(pending));
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
