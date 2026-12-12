import type { NextRequest } from "next/server";
import { joinGame } from "@/lib/game";
import { gameAccess, gameResponse, gameRoute, readBody, type GameContext } from "@/lib/game-http";

export const runtime = "nodejs";

export async function POST(request: NextRequest, context: GameContext) {
  return gameRoute(async () => {
    await readBody(request);
    const { code, access } = await gameAccess(request, context);
    const joined = await joinGame(code, access);
    return gameResponse(joined.game, request, joined.token);
  });
}
