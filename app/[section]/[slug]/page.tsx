import { notFound } from "next/navigation";
import { chapters, lessons, puzzles, studiesIn } from "@/lib/studies";
import { StudySession } from "@/components/study-session";

export function generateStaticParams() {
  return [...lessons.map(({ slug }) => ({ section: "learn", slug })), ...puzzles.map(({ slug }) => ({ section: "practice", slug }))];
}

export default async function ExercisePage({ params }: { params: Promise<{ section: string; slug: string }> }) {
  const { section, slug } = await params;
  if (section !== "learn" && section !== "practice") notFound();
  const studies = studiesIn(section);
  const index = studies.findIndex((entry) => entry.slug === slug);
  if (index < 0) notFound();
  const study = studies[index];
  const chapter = chapters.find(({ studies }) => studies.includes(study))?.title ?? "Tactics";
  return <StudySession key={slug} section={section} study={study} chapter={chapter} nextSlug={studies[index + 1]?.slug} />;
}
