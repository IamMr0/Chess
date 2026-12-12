import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/auth";
import { GameError } from "@/lib/game";
import { gameRoute, seatTokens } from "@/lib/game-http";
import { playerHistory } from "@/lib/player-history";
import { parseProfileQuery } from "@/lib/profile";
import { readStandings } from "@/lib/standings";

export const runtime = "nodejs";

// Guest room cookies are deliberately scoped to /api/games.
export async function GET(request: NextRequest) {
  return gameRoute(async () => {
    const query = parseProfileQuery(request.nextUrl.searchParams);
    if (!query) throw new GameError(400, "Choose a valid history page and filters.");
    const user = await currentUser(request);
    const [history, standings] = await Promise.all([
      playerHistory(seatTokens(request), user?.id, query),
      user ? readStandings(user.id, null) : null,
    ]);
    return NextResponse.json({ username: user?.username ?? null, rating: standings?.viewer ?? null, ...history }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  });
}
