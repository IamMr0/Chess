import { notFound } from "next/navigation";
import { StudyIndex } from "@/components/study-index";

export function generateStaticParams() { return [{ section: "learn" }, { section: "practice" }]; }

export default async function StudyPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (section !== "learn" && section !== "practice") notFound();
  return <StudyIndex key={section} section={section} />;
}
