import type { NextRequest } from "next/server";
import { resignGame } from "@/lib/game";
import { gameAccess, gameResponse, gameRoute, readBody, readVersion, type GameContext } from "@/lib/game-http";

export async function POST(request: NextRequest, context: GameContext) {
  return gameRoute(async () => {
    const { version } = await readBody(request);
    const { code, access } = await gameAccess(request, context);
    return gameResponse(await resignGame(code, access, readVersion(version)), request);
  });
}
