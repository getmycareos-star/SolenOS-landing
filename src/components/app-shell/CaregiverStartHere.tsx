"use client";

import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  FileText,
  HandHeart,
  MessageCircle,
  NotebookPen,
  Search,
} from "lucide-react";
import styles from "./CaregiverStartHere.module.css";

/**
 * A small set of caregiver intentions, not a directory of product features.
 * Every destination is an existing workflow; this component does not create
 * care facts, infer urgency, or change the record.
 */
const OTHER_TASKS = [
  {
    href: "/workspace/care-continuity",
    title: "Understand the care picture",
    description: "See what is known, what changed and what still needs checking.",
    icon: Search,
  },
  {
    href: "/workspace/appointments",
    title: "Prepare for an appointment",
    description: "Bring together relevant details and questions.",
    icon: CalendarDays,
  },
  {
    href: "/workspace/handoffs",
    title: "Help someone take over care",
    description: "Prepare a clear summary for another caregiver or professional.",
    icon: HandHeart,
  },
  {
    href: "/workspace/documents",
    title: "Find or add a document",
    description: "Open a letter, report, prescription or other care document.",
    icon: FileText,
  },
] as const;

export function CaregiverStartHere() {
  return (
    <section className={styles.start} aria-labelledby="caregiver-start-heading">
      <header className={styles.intro}>
        <p className={styles.eyebrow}>START WITH WHAT YOU NEED</p>
        <h2 id="caregiver-start-heading">What would help right now?</h2>
        <p>You do not need to know where something belongs. Start with what is happening, and take it one step at a time.</p>
      </header>

      <Link className={styles.primary} href="/workspace/daily-care">
        <span className={styles.primaryIcon} aria-hidden="true">
          <NotebookPen size={21} />
        </span>
        <span className={styles.primaryCopy}>
          <strong>Tell us what is happening</strong>
          <span>Write in your own words. You can add details later.</span>
        </span>
        <ArrowRight className={styles.primaryArrow} size={20} aria-hidden="true" />
      </Link>

      <div className={styles.otherHeading}>
        <h3>Or go straight to what you need</h3>
      </div>
      <nav className={styles.grid} aria-label="Other ways to work with care information">
        {OTHER_TASKS.map(({ href, title, description, icon: Icon }) => (
          <Link className={styles.task} href={href} key={href}>
            <span className={styles.taskIcon} aria-hidden="true"><Icon size={18} /></span>
            <span className={styles.taskCopy}>
              <strong>{title}</strong>
              <span>{description}</span>
            </span>
            <ArrowRight className={styles.taskArrow} size={16} aria-hidden="true" />
          </Link>
        ))}
      </nav>
      <p className={styles.assistant}>
        Have a question about information already saved?
        {" "}
        <Link href="/workspace/companion"><MessageCircle size={15} aria-hidden="true" /> Ask the Care Assistant</Link>
      </p>
    </section>
  );
}
