"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PRIMARY_CARE_INFORMATION_NAVIGATION } from "@/lib/workspace-navigation";

type QuestionId = (typeof PRIMARY_CARE_INFORMATION_NAVIGATION)[number]["id"];

function questionFromHash(fallback: QuestionId): QuestionId {
  if (typeof window === "undefined") return fallback;
  if (window.location.hash === "#care-changes") return "changes";
  if (window.location.hash === "#lcr-clarification-workflow") return "clarification";
  return fallback;
}

export default function CareInformationQuestionNav({ activeId }: { activeId: QuestionId }) {
  const [selectedId, setSelectedId] = useState<QuestionId>(activeId);

  useEffect(() => {
    const sync = () => setSelectedId(questionFromHash(activeId));
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [activeId]);

  return (
    <nav className="lcr-question-nav" aria-label="Five views of the care record">
      {PRIMARY_CARE_INFORMATION_NAVIGATION.map((item) => {
        const Icon = item.icon;
        const active = selectedId === item.id;
        return (
          <Link
            key={item.id}
            href={item.href}
            className={`lcr-question-nav__link${active ? " is-active" : ""}`}
            aria-label={item.label}
            aria-current={active ? "page" : undefined}
          >
            <span className="lcr-question-nav__icon" aria-hidden="true"><Icon size={16} /></span>
            <span className="lcr-question-nav__copy">
              <strong>{item.label}</strong>
              <small>{item.description.split(" — ").slice(-1)[0]}</small>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
