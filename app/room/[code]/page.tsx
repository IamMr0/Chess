import { notFound } from "next/navigation";
import { ChessClub } from "@/components/chess-club";
import { normalizeRoomCode } from "@/lib/room-code";

export default async function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const code = normalizeRoomCode((await params).code);
  if (!code) notFound();
  return <ChessClub key={code} roomCode={code} />;
}
