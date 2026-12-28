"use client";

import Link from "next/link";
import { CalendarDays, FileSearch, MessageSquarePlus, UsersRound, type LucideIcon } from "lucide-react";
import styles from "./TaskAdaptiveNavigation.module.css";

export type CareTask = "quick-update" | "evidence" | "appointment" | "handoff";

const TASKS: Array<{
  id: CareTask;
  href: string;
  title: string;
  description: string;
  icon: LucideIcon;
}> = [
  {
    id: "quick-update",
    href: "/workspace/daily-care",
    title: "Add a care update",
    description: "Record something that happened or something you noticed.",
    icon: MessageSquarePlus,
  },
  {
    id: "evidence",
    href: "/workspace/care-continuity/clarification",
    title: "Investigate information",
    description: "Compare reports, review uncertainty and open original evidence.",
    icon: FileSearch,
  },
  {
    id: "appointment",
    href: "/workspace/appointments",
    title: "Prepare for an appointment",
    description: "Bring relevant history, changes and unanswered questions together.",
    icon: CalendarDays,
  },
  {
    id: "handoff",
    href: "/workspace/handoffs",
    title: "Prepare a care handoff",
    description: "Help the next caregiver understand what happened and what remains open.",
    icon: UsersRound,
  },
];

type TaskAdaptiveNavigationProps = {
  activeTask?: CareTask;
  variant: "launch" | "switch";
};

/**
 * Task navigation is driven only by the caregiver's explicit route choice.
 * It does not inspect inactivity, interaction frequency, emotional state,
 * inferred capacity or willingness. It changes navigation/presentation only;
 * the Living Care Record and its evidence remain the source of truth.
 */
export function TaskAdaptiveNavigation({
  activeTask,
  variant,
}: TaskAdaptiveNavigationProps) {
  if (variant === "switch") {
    return (
      <details className={styles.switchDetails}>
        <summary>Switch to another care task</summary>
        <nav className={styles.switchNav} aria-label="Choose another care task">
          {TASKS.map((task) => {
            const Icon = task.icon;
            const isCurrent = task.id === activeTask;
            return (
              <Link
                key={task.id}
                href={task.href}
                className={styles.switchLink}
                aria-current={isCurrent ? "page" : undefined}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{task.title}</span>
                {isCurrent ? <span className={styles.currentLabel}>Current task</span> : null}
              </Link>
            );
          })}
        </nav>
      </details>
    );
  }

  return (
    <section className={styles.launch} aria-labelledby="task-adaptive-heading">
      <div className={styles.launchIntro}>
        <h2 id="task-adaptive-heading">What would you like to do?</h2>
        <p>Choose what you need right now. Each task opens the information and tools for that job.</p>
      </div>
      <nav className={styles.taskGrid} aria-label="Choose a care task">
        {TASKS.map((task) => {
          const Icon = task.icon;
          const isCurrent = task.id === activeTask;
          return (
            <Link
              key={task.id}
              href={task.href}
              className={`${styles.taskCard}${isCurrent ? ` ${styles.taskCardCurrent}` : ""}`}
              aria-current={isCurrent ? "page" : undefined}
            >
              <span className={styles.taskIcon}><Icon size={19} aria-hidden="true" /></span>
              <span className={styles.taskCopy}>
                <strong>{task.title}</strong>
                <span>{task.description}</span>
              </span>
            </Link>
          );
        })}
      </nav>
    </section>
  );
}
