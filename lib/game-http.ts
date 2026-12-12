import { NextResponse, type NextRequest } from "next/server";
import { GameError, normalizeCode } from "@/lib/game";
import type { GameView } from "@/lib/game-types";
import { currentUser } from "@/lib/auth";

export type GameContext = { params: Promise<{ code: string }> };

const headers = { "Cache-Control": "private, no-store" };

function cookieName(code: string): string {
  return `chess_seat_${code}`;
}

export function seatTokens(request: NextRequest) {
  const prefix = cookieName("");
  return new Map(request.cookies.getAll().filter(({ name }) => name.startsWith(prefix))
    .map(({ name, value }) => [name.slice(prefix.length), value]));
}

function requestProtocol(request: NextRequest): string {
  return request.headers.get("x-forwarded-proto") === "https"
    ? "https:"
    : request.nextUrl.protocol;
}

function enforceSameOrigin(request: NextRequest): void {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  const host = request.headers.get("host") ?? request.nextUrl.host;
  const expectedOrigin = new URL(`${requestProtocol(request)}//${host}`).origin;
  if ((fetchSite && fetchSite !== "same-origin") || (origin !== null && origin !== expectedOrigin)) {
    throw new GameError(403, "Requests must come from this site.");
  }
}

export async function readBody(request: NextRequest): Promise<Record<string, unknown>> {
  enforceSameOrigin(request);
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new GameError(415, "Send a JSON request body.");
  }

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new GameError(400, "Send a JSON object.");
  }
  return body as Record<string, unknown>;
}

export async function gameAccess(request: NextRequest, context: GameContext) {
  const code = normalizeCode((await context.params).code);
  const user = await currentUser(request);
  return { code, access: { userId: user?.id, token: request.cookies.get(cookieName(code))?.value } };
}

export function readVersion(version: unknown): number {
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) {
    throw new GameError(400, "Send the current game version.");
  }
  return version;
}

export function gameResponse(game: GameView, request: NextRequest, token?: string) {
  const response = NextResponse.json(game, { headers });
  if (token) {
    response.cookies.set(cookieName(game.code), token, {
      httpOnly: true,
      sameSite: "strict",
      secure: requestProtocol(request) === "https:",
      path: "/api/games",
      maxAge: 60 * 60 * 24 * 30,
    });
  }
  return response;
}

export async function gameRoute(handler: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof GameError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers });
    }
    console.error("Chess game request failed", error);
    return NextResponse.json({ error: "The game is temporarily unavailable." }, { status: 500, headers });
  }
}
