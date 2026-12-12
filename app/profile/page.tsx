import { Suspense } from "react";
import { Profile } from "@/components/profile";

export const metadata = { title: "My profile | Pixel Gambit" };

export default function ProfilePage() {
  return <Suspense fallback={<main className="study-index" role="status">Loading profile…</main>}>
    <Profile />
  </Suspense>;
}
