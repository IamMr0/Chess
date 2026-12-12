"use client";

import { useEffect, useState } from "react";
import type { Study } from "@/lib/studies";

const key = (slug: string) => `pixel-gambit:study:${slug}`;
const sessionCompletions = new Set<string>();

export function completeStudy(slug: string) {
  sessionCompletions.add(slug);
  try { localStorage.setItem(key(slug), "done"); } catch { /* Keep this session's progress in memory. */ }
  window.dispatchEvent(new Event("study-completed"));
}

export function useStudyProgress(studies: Study[]) {
  const [completed, setCompleted] = useState<Set<string>>(new Set());
  useEffect(() => {
    function read() {
      const result = new Set(sessionCompletions);
      try {
        for (const { slug } of studies) {
          if (localStorage.getItem(key(slug)) === "done") result.add(slug);
        }
      } catch { /* Browser storage is optional. */ }
      setCompleted(result);
    }
    read();
    window.addEventListener("study-completed", read);
    window.addEventListener("storage", read);
    window.addEventListener("pageshow", read);
    return () => {
      window.removeEventListener("study-completed", read);
      window.removeEventListener("storage", read);
      window.removeEventListener("pageshow", read);
    };
  }, [studies]);
  return completed;
}
