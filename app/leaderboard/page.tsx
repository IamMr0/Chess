import { Suspense } from "react";
import { Leaderboard } from "@/components/leaderboard";

export const metadata = { title: "Leaderboard | Pixel Gambit" };

export default function LeaderboardPage() {
  return <Suspense fallback={<main className="study-index" role="status">Loading leaderboard…</main>}>
    <Leaderboard />
  </Suspense>;
}
