import { getDockerMemoryGB } from "@/lib/engine-memory"
import { listInstalledModels, MODEL_CATALOG } from "@/lib/ollama"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const [installed, memoryGB] = await Promise.all([
    listInstalledModels(request.signal).catch(() => null),
    getDockerMemoryGB(),
  ])
  return Response.json({
    online: installed !== null,
    memoryGB,
    models: MODEL_CATALOG.map((model) => ({
      ...model,
      installed: installed?.has(model.id) ?? false,
    })),
  }, { headers: { "Cache-Control": "no-store" } })
}
