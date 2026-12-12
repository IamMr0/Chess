import { createHash } from "node:crypto";
import { normalizeRoomCode } from "./room-code.ts";

export function tokenHash(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

export function guestProofs(tokens: Map<string, string>) {
  const codes: string[] = [], hashes: string[] = [];
  for (const [code, token] of tokens) {
    if (normalizeRoomCode(code) !== code || !/^[A-Za-z0-9_-]{43}$/.test(token)) continue;
    codes.push(code);
    hashes.push(tokenHash(token).toString("hex"));
  }
  return { codes, hashes };
}
