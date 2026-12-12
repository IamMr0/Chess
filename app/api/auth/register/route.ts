import type { NextRequest } from "next/server";
import { register } from "@/lib/auth";
import { authResponse, authRoute } from "@/lib/auth-http";
import { readBody } from "@/lib/game-http";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  return authRoute(async () => {
    const { username, password } = await readBody(request);
    const { user, token } = await register(request, username, password);
    return authResponse(request, user, token);
  });
}
