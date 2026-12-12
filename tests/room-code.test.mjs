import assert from "node:assert/strict";
import test from "node:test";
import { normalizeRoomCode, parseRoomInput } from "../lib/room-code.ts";

const code = "ABCDJNPZ29";

test("normalizes only room codes for direct routes and resume storage", () => {
  assert.equal(normalizeRoomCode(code.toLowerCase()), code);
  for (const invalid of [null, "", "recent", `/room/${code}`, ` ${code}`, "ABCDINPZ29", "ABCDJNOZ29", "ABCDJNPZ01"]) {
    assert.equal(normalizeRoomCode(invalid), null, String(invalid));
  }
});

test("accepts a room code or room link, including LAN hosts and ports", () => {
  for (const input of [
    `  ${code.toLowerCase()}  `,
    `room/${code}`,
    `/room/${code.toLowerCase()}/?from=invite#board`,
    `http://192.168.1.25:8080/room/${code}`,
    `http://[::1]:3000/room/${code}`,
    "https://chess.local/room/%41BCDJNPZ29",
  ]) {
    assert.equal(parseRoomInput(input), code, input);
  }
});

test("rejects reserved routes, malformed escapes, and paths that are not room links", () => {
  for (const input of [
    "recent",
    "/room/recent",
    "/room/%GG",
    `/room/${code}%2F`,
    `/room/${code}/extra`,
    `/coach/${code}`,
    `https://chess.local/games/room/${code}`,
    `https://chess.local/?next=/room/${code}`,
    `https://name@chess.local/room/${code}`,
    `https://[bad/room/${code}`,
    `ftp://chess.local/room/${code}`,
    `javascript:/room/${code}`,
  ]) {
    assert.equal(parseRoomInput(input), null, input);
  }
});
