import { listInstalledModels, MODEL_CATALOG, ollamaRequest } from "./ollama.ts";
import { moveLabel, priorities, topics, type Plan, type ReviewMove } from "./review-types.ts";

// The model chooses between practice plans grounded in the actual review.
// It never supplies chess notation, evaluations or unverified tactical claims.
export async function coachPlan(
  moves: ReviewMove[], preferred: string | null, signal: AbortSignal,
  tools = { installed: listInstalledModels, generate: ollamaRequest },
): Promise<Plan> {
  const issues = priorities(moves);
  const examples = issues.length ? issues : moves.slice(-3).reverse();
  // Do not let a small model prioritize a routine opening tip over a lost game.
  const urgent = issues.filter((move) => move.grade === "Blunder");
  const themes = [...new Set((urgent.length ? urgent : examples).map((move) => move.topic))].slice(0, 3);
  const choices = themes.flatMap((topic) => topics[topic].habits.map((habit, index) => ({
    id: topic + index, topic, habit: index, description: habit,
  })));
  const fallback = { topic: themes[0], habit: 0, model: null };
  try {
    const installed = await tools.installed(signal);
    const model = MODEL_CATALOG.find(({ id }) => id === preferred && installed.has(id)) ??
      MODEL_CATALOG.find(({ id }) => installed.has(id));
    if (!model) return fallback;
    const prompt = [
      "Coach a beginner in chess. Pick one practical habit for their next game. Prioritize costly or repeated errors.",
      `Side: ${moves[0].color === "w" ? "White" : "Black"}. Reviewed ${moves.length} moves. Flagged ${issues.length}.`,
      ...examples.slice(0, 6).map((move) =>
        `${moveLabel(move)} (${move.grade}). ${move.why} Suggested: ${move.best[0]}. Theme: ${move.topic}.`),
      ...choices.map((choice) => choice.id + " = " + choice.description),
      'Return JSON with the chosen habit ID in "plan".',
    ].join("\n");
    const response = await tools.generate("/api/generate", {
      method: "POST", headers: { "Content-Type": "application/json" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
      body: JSON.stringify({
        model: model.id, prompt, stream: false,
        ...(model.id === "qwen3:8b" && { think: false }),
        format: {
          type: "object", properties: { plan: { type: "string", enum: choices.map(({ id }) => id) } },
          required: ["plan"], additionalProperties: false,
        },
        options: { temperature: 0, num_ctx: 2048, num_predict: 48 },
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return fallback;
    }
    const selected = JSON.parse((await response.json()).response).plan;
    const choice = choices.find(({ id }) => id === selected);
    if (choice) return { topic: choice.topic, habit: choice.habit, model: model.name };
  } catch {
    signal.throwIfAborted();
  }
  return fallback;
}
