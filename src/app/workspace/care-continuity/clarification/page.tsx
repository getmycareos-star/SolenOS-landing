"use client";

import { useEffect, useState } from "react";
import { ensureAnonymousSession, getJSON } from "@/api/client";
import { RecordState } from "@/components/ui/RecordState";
import CareInformationQuestionNav from "@/components/mvp-workspace/CareInformationQuestionNav";
import ClarificationWorkflowPanel from "@/components/ClarificationWorkflowPanel";
import ConflictResolutionPanel from "@/components/ConflictResolutionPanel";
import EvidenceReviewPanel from "@/components/EvidenceReviewPanel";

type CareFactForConflict = {
  id: string;
  title: string;
  description?: string;
  reported_by_label?: string | null;
  occurred_at?: string | null;
  reported_at?: string | null;
  recorded_at?: string | null;
  epistemic_status?: string | null;
};

export default function CareClarificationPage() {
  const [personId, setPersonId] = useState("");
  const [careFacts, setCareFacts] = useState<CareFactForConflict[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let requestSequence = 0;
    const load = async () => {
      const request = ++requestSequence;
      const isCurrent = () => active && request === requestSequence;
      setLoading(true);
      setError("");
      setPersonId("");
      setCareFacts([]);
      try {
        const session = await ensureAnonymousSession();
        if (!isCurrent()) return;
        if (!session.person?.id) throw new Error("Care record unavailable");
        const currentPersonId = session.person.id;
        setPersonId(currentPersonId);
        try {
          const result = await getJSON("/care-continuity/current-care?limit_per_source=50&source=assertions") as unknown;
          if (!isCurrent() || !result || typeof result !== "object") return;
          const projection = result as { person_id?: unknown; items?: unknown };
          if (projection.person_id !== currentPersonId || !Array.isArray(projection.items)) {
            throw new Error("The saved reports did not match the active care record.");
          }
          const validItems = projection.items.filter((item): item is CareFactForConflict => {
            if (!item || typeof item !== "object" || Array.isArray(item)) return false;
            const record = item as Record<string, unknown>;
            return typeof record.id === "string" && typeof record.title === "string";
          });
          setCareFacts(validItems);
        } catch {
          if (isCurrent()) setCareFacts([]);
        }
      } catch {
        if (isCurrent()) setError("Saved care questions could not be opened. Check your connection and try again.");
      } finally {
        if (isCurrent()) setLoading(false);
      }
    };
    void load();
    window.addEventListener("personIdChanged", load);
    return () => {
      active = false;
      requestSequence += 1;
      window.removeEventListener("personIdChanged", load);
    };
  }, []);

  return (
    <div className="mobile-screen lcr-screen">
      <header className="lcr-header">
        <div>
          <p className="lcr-eyebrow">YOUR CARE RECORD</p>
          <h1>What are we unsure about?</h1>
          <p className="lcr-intro">Review details that are missing, unclear or reported differently. SolenOS keeps competing accounts visible until a caregiver has enough information to review them.</p>
        </div>
      </header>
      <CareInformationQuestionNav activeId="clarification" />
      {loading ? <RecordState kind="loading" title="Loading details that may need checking" /> : error ? (
        <RecordState kind="error" description={error} />
      ) : personId ? (
        <div className="lcr-question-view">
          <section className="lcr-question-view__section" aria-labelledby="clarification-questions-heading">
            <h2 id="clarification-questions-heading">Questions that still need answers</h2>
            <p>Answers are saved with who provided them and what evidence was used. A response remains a report until it is explicitly reviewed.</p>
            <ClarificationWorkflowPanel personId={personId} />
          </section>
          <section className="lcr-question-view__section" aria-labelledby="conflicting-reports-heading">
            <h2 id="conflicting-reports-heading">Reports that do not match</h2>
            <p>Different reports are shown together. Choosing a review status does not erase either original account.</p>
            <ConflictResolutionPanel personId={personId} careFacts={careFacts} />
          </section>
          <details className="lcr-question-view__section lcr-question-view__details">
            <summary>Open the original notes and documents</summary>
            <p>Check the source material behind a care detail, including who shared it and when it was recorded.</p>
            <EvidenceReviewPanel personId={personId} />
          </details>
        </div>
      ) : <RecordState kind="unavailable" title="Care record unavailable" />}
    </div>
  );
}
