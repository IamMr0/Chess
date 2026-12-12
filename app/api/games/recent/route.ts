import { NextResponse, type NextRequest } from "next/server";
import { recentGames } from "@/lib/game";
import { gameRoute, seatTokens } from "@/lib/game-http";
import { currentUser } from "@/lib/auth";
import { resumeGame } from "@/lib/player-history";

export async function GET(request: NextRequest) {
  return gameRoute(async () => {
    const user = await currentUser(request);
    const tokens = seatTokens(request);
    const data = request.nextUrl.searchParams.get("resume") === "1"
      ? { code: await resumeGame(tokens, user?.id), username: user?.username ?? null }
      : await recentGames(tokens, user?.id);
    return NextResponse.json(data, {
      headers: { "Cache-Control": "private, no-store" },
    });
  });
}
