"use client";

import Link from "next/link";
import { chapters, studiesIn, type StudySection } from "@/lib/studies";
import { Icon } from "./icons";
import { PixelPiece } from "./pieces";
import { PieceGuide } from "./piece-guide";
import { useStudyProgress } from "./study-progress";

export function StudyIndex({ section }: { section: StudySection }) {
  const learning = section === "learn";
  const studies = studiesIn(section);
  const completed = useStudyProgress(studies);
  const count = studies.filter(({ slug }) => completed.has(slug)).length;
  const next = studies.find(({ slug }) => !completed.has(slug)) ?? studies[0];
  const unit = learning ? "lessons" : "puzzles";
  const groups = learning ? chapters : [{
    title: "Tactics collection", piece: "q" as const, intro: "Find the forcing move in each position.", studies,
  }];

  return <main className="study-index">
    <div className="study-intro">
      <div>
        <h1>{learning ? "Learn chess" : "Tactics practice"}</h1>
        <p>{learning ? "Start with your first move. Work through each phase of a game, one position at a time." : "Read the position and play the solution on the board. Ask for a hint whenever you get stuck."}</p>
      </div>
      <div className="study-progress">
        <label htmlFor="course-progress">{count} of {studies.length} {unit} completed</label>
        <progress id="course-progress" max={studies.length} value={count} />
        <Link className="button primary" href={`/${section}/${next.slug}`}>
          {count === studies.length ? "Practice again" : count ? (learning ? "Continue learning" : "Next puzzle") : learning ? "Start first lesson" : "Start first puzzle"}<Icon name="arrow" />
        </Link>
      </div>
    </div>
    <div className="chapter-grid">
      {groups.map((group) => <section className="chapter-card" key={group.title}>
        <div className="chapter-top"><span className="chapter-piece"><PixelPiece type={group.piece} color="w" /></span><div><h2>{group.title}</h2><p>{group.intro}</p></div></div>
        <ul>{group.studies.map((study) => <li key={study.slug}>
          <Link href={`/${section}/${study.slug}`}>
            <span>{study.title}</span>
            {completed.has(study.slug) ? <span className="done-mark"><Icon name="check" /> Done</span> : <Icon name="arrow" />}
          </Link>
        </li>)}</ul>
      </section>)}
    </div>
    {learning && <PieceGuide />}
  </main>;
}
