import { NextResponse, type NextRequest } from "next/server";
import type { AuthUser } from "@/lib/auth";
import { AuthError, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/auth-security";
import { GameError } from "@/lib/game";

const cacheHeaders = { "Cache-Control": "private, no-store" };

export function authResponse(request: NextRequest, user: AuthUser | null, token?: string | null): NextResponse {
  const response = NextResponse.json({ user: user && { username: user.username } }, { headers: cacheHeaders });
  if (token !== undefined) {
    response.cookies.set(SESSION_COOKIE, token ?? "", {
      httpOnly: true,
      sameSite: "strict",
      secure: request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https",
      path: "/api",
      maxAge: token === null ? 0 : SESSION_MAX_AGE,
    });
  }
  return response;
}

export async function authRoute(handler: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof AuthError || error instanceof GameError) {
      const headers = new Headers(cacheHeaders);
      if (error instanceof AuthError && error.retryAfter !== undefined) {
        headers.set("Retry-After", String(error.retryAfter));
      }
      return NextResponse.json({ error: error.message }, { status: error.status, headers });
    }
    console.error("Chess authentication request failed");
    return NextResponse.json({ error: "Authentication is temporarily unavailable." }, { status: 500, headers: cacheHeaders });
  }
}
