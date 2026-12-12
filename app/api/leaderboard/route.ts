import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/auth";
import { GameError } from "@/lib/game";
import { gameRoute } from "@/lib/game-http";
import { standingsPage } from "@/lib/leaderboard";
import { readStandings } from "@/lib/standings";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  return gameRoute(async () => {
    const page = standingsPage(request.nextUrl.searchParams.get("page"));
    if (page === null) throw new GameError(400, "Choose a valid leaderboard page.");
    const user = await currentUser(request);
    return NextResponse.json(await readStandings(user?.id, page), {
      headers: { "Cache-Control": "private, no-store" },
    });
  });
}
