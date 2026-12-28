"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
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
  const router = useRouter();
  const navigateWithContext = (event: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    const context = new URLSearchParams(window.location.search).get("task_context");
    if (!context) return;
    event.preventDefault();
    router.push(href + "?task_context=" + encodeURIComponent(context));
  };
  useEffect(() => {
    if (variant !== "switch" || !activeTask) return;
    const dirtyKey = "solenosTaskUnsaved";
    const originals = new WeakMap<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, string>();
    const dirtyControls = new Set<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>();
    let lastKnownUrl = window.location.href;
    const valueOf = (target: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => {
      if (target instanceof HTMLInputElement && (target.type === "checkbox" || target.type === "radio")) return String(target.checked);
      return target.value;
    };
    const isFormControl = (target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement => {
      if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return false;
      if (!target.form && !target.closest("[data-task-unsaved]")) return false;
      if (target instanceof HTMLInputElement && ["button", "submit", "reset", "search"].includes(target.type)) return false;
      return true;
    };
    const onFocusIn = (event: Event) => {
      lastKnownUrl = window.location.href;
      const target = event.target;
      if (isFormControl(target) && !dirtyControls.has(target)) originals.set(target, valueOf(target));
    };
    const onEdit = (event: Event) => {
      lastKnownUrl = window.location.href;
      const target = event.target;
      if (!isFormControl(target)) return;
      const initial = originals.get(target);
      if (initial !== undefined && valueOf(target) !== initial) dirtyControls.add(target);
      else dirtyControls.delete(target);
      if (dirtyControls.size) document.documentElement.dataset[dirtyKey] = activeTask;
      else if (document.documentElement.dataset[dirtyKey] === activeTask) delete document.documentElement.dataset[dirtyKey];
    };
    const clearDirty = () => { for (const target of dirtyControls) originals.set(target, valueOf(target)); dirtyControls.clear(); if (document.documentElement.dataset[dirtyKey] === activeTask) delete document.documentElement.dataset[dirtyKey]; };
    const onDocumentClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin === window.location.origin && destination.pathname === window.location.pathname && destination.search === window.location.search) return;
      lastKnownUrl = window.location.href;
      if (document.documentElement.dataset[dirtyKey] !== activeTask) return;
      if (!window.confirm("You have unsaved changes in this task. Leave without saving them?")) { event.preventDefault(); event.stopImmediatePropagation(); }
      else clearDirty();
    };
    const onPopState = () => {
      if (document.documentElement.dataset[dirtyKey] === activeTask) {
        if (!window.confirm("You have unsaved changes in this task. Leave without saving them?")) {
          window.history.pushState(window.history.state, "", lastKnownUrl);
          return;
        }
        clearDirty();
      }
      lastKnownUrl = window.location.href;
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (document.documentElement.dataset[dirtyKey] !== activeTask) return;
      event.preventDefault();
      event.returnValue = "";
    };
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("input", onEdit, true);
    document.addEventListener("change", onEdit, true);
    const onTaskChangesSaved = (event: Event) => {
      const task = (event as CustomEvent<{ task?: string }>).detail?.task;
      if (task === activeTask) clearDirty();
    };
    document.addEventListener("click", onDocumentClick, true);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPopState);
    window.addEventListener("taskChangesSaved", onTaskChangesSaved);
    return () => {
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("input", onEdit, true);
      document.removeEventListener("change", onEdit, true);
      document.removeEventListener("click", onDocumentClick, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("taskChangesSaved", onTaskChangesSaved);
      clearDirty();
    };
  }, [activeTask, variant]);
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
                onClick={(event) => navigateWithContext(event, task.href)}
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
              onClick={(event) => navigateWithContext(event, task.href)}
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
