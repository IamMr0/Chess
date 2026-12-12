import type { NextRequest } from "next/server";
import { GameError, playMove } from "@/lib/game";
import { gameAccess, gameResponse, gameRoute, readBody, readVersion, type GameContext } from "@/lib/game-http";

export const runtime = "nodejs";

const squarePattern = /^[a-h][1-8]$/;
const promotionPattern = /^[qrbn]$/;

export async function POST(request: NextRequest, context: GameContext) {
  return gameRoute(async () => {
    const { from, to, promotion, version } = await readBody(request);
    if (typeof from !== "string" || !squarePattern.test(from) ||
        typeof to !== "string" || !squarePattern.test(to)) {
      throw new GameError(400, "Send valid starting and destination squares.");
    }
    if (promotion !== undefined && (typeof promotion !== "string" || !promotionPattern.test(promotion))) {
      throw new GameError(400, "Choose a queen, rook, bishop, or knight for promotion.");
    }
    const { code, access } = await gameAccess(request, context);
    const game = await playMove(code, access, readVersion(version), { from, to, promotion });
    return gameResponse(game, request);
  });
}
