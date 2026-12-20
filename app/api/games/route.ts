import type { NextRequest } from "next/server";
import { createGame, GameError } from "@/lib/game";
import { gameResponse, gameRoute, readBody } from "@/lib/game-http";
import { currentUser } from "@/lib/auth";
import { DEFAULT_DIFFICULTY, isDifficulty } from "@/lib/difficulty";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  return gameRoute(async () => {
    const { mode, model, difficulty, rated, side } = await readBody(request);
    if (mode !== "local" && mode !== "friend" && mode !== "bot") {
      throw new GameError(400, "Choose a local, invite, or bot game.");
    }
    if (model !== undefined && (typeof model !== "string" || !model.trim() || model.length > 256)) {
      throw new GameError(400, "Send a valid model name.");
    }
    if (difficulty !== undefined && (mode !== "bot" || !isDifficulty(difficulty))) {
      throw new GameError(400, "Choose a valid computer difficulty for a bot game.");
    }
    if (rated !== undefined && (mode !== "friend" || typeof rated !== "boolean")) {
      throw new GameError(400, "Send a boolean rated setting for an invite game.");
    }
    if (side !== undefined && (mode === "local" || (side !== "w" && side !== "b" && side !== "random"))) {
      throw new GameError(400, "Choose White, Black, or Random for an invite or bot game.");
    }
    const selectedModel = mode === "bot"
      ? model?.trim() ?? (process.env.OLLAMA_MODEL?.trim() || "qwen2.5:3b")
      : null;
    const user = await currentUser(request);
    const selectedDifficulty = mode === "bot" ? difficulty ?? DEFAULT_DIFFICULTY : null;
    const created = await createGame(mode, selectedModel, selectedDifficulty, user?.id, rated, side);
    return gameResponse(created.game, request, created.token);
  });
}
