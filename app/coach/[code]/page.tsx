import { notFound } from "next/navigation";
import { GameReview } from "@/components/game-review";
import { normalizeRoomCode } from "@/lib/room-code";

export default async function ReviewPage({ params }: { params: Promise<{ code: string }> }) {
  const code = normalizeRoomCode((await params).code);
  if (!code) notFound();
  return <GameReview key={code} code={code} />;
}
