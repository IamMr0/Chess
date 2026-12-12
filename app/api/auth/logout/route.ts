import type { NextRequest } from "next/server";
import { logout } from "@/lib/auth";
import { authResponse, authRoute } from "@/lib/auth-http";
import { readBody } from "@/lib/game-http";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  return authRoute(async () => {
    await readBody(request);
    await logout(request);
    return authResponse(request, null, null);
  });
}
