import type { NextRequest } from "next/server";
import { getGame } from "@/lib/game";
import { gameAccess, gameResponse, gameRoute, type GameContext } from "@/lib/game-http";

export const runtime = "nodejs";

export async function GET(request: NextRequest, context: GameContext) {
  return gameRoute(async () => {
    const { code, access } = await gameAccess(request, context);
    return gameResponse(await getGame(code, access), request);
  });
}
