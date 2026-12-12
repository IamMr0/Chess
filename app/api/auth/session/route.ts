import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth";
import { authResponse, authRoute } from "@/lib/auth-http";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  return authRoute(async () => authResponse(request, await currentUser(request)));
}
