"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { ensureAnonymousSession, getJSON } from "@/api/client";
import { RecordState } from "@/components/ui/RecordState";
import CareInformationQuestionNav from "@/components/mvp-workspace/CareInformationQuestionNav";
import { TaskAdaptiveNavigation } from "@/components/app-shell/TaskAdaptiveNavigation";
import { readTaskAdaptiveContext, updateTaskAdaptiveContext } from "@/lib/task-adaptive/context";
const ClarificationWorkflowPanel = dynamic(
  () => import("@/components/ClarificationWorkflowPanel"),
  { ssr: false, loading: () => <p role="status">Loading care questions…</p> },
);
const ConflictResolutionPanel = dynamic(
  () => import("@/components/ConflictResolutionPanel"),
  { ssr: false, loading: () => <p role="status">Loading reports to compare…</p> },
);
const EvidenceReviewPanel = dynamic(
  () => import("@/components/EvidenceReviewPanel"),
  { ssr: false, loading: () => <p role="status">Loading original notes and documents…</p> },
);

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
  const [careFactsStatus, setCareFactsStatus] = useState<"loading" | "available" | "unavailable">("loading");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadVersion, setLoadVersion] = useState(0);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [taskContextRestored, setTaskContextRestored] = useState(false);

  useEffect(() => {
    setEvidenceOpen(readTaskAdaptiveContext().evidenceOriginalsOpen ?? false);
    setTaskContextRestored(true);
  }, []);
  useEffect(() => {
    if (!taskContextRestored) return;
    updateTaskAdaptiveContext({ evidenceOriginalsOpen: evidenceOpen });
  }, [evidenceOpen, taskContextRestored]);

  useEffect(() => {
    let active = true;
    let requestSequence = 0;
    const loadScopedPerson = async () => {
      const requestId = ++requestSequence;
      setPersonId("");
      setCareFacts([]);
      setCareFactsStatus("loading");
      setLoading(true);
      setError("");
      try {
        const session = await ensureAnonymousSession();
        if (!active || requestId !== requestSequence) return;
        if (!session.person?.id) throw new Error("Care record unavailable");
        setPersonId(session.person.id);
        try {
          const result = await getJSON("/care-continuity/current-care?limit_per_source=50&source=assertions") as unknown;
          if (!active || requestId !== requestSequence) return;
          if (result && typeof result === "object") {
            const projection = result as { person_id?: unknown; items?: unknown };
            if (projection.person_id === session.person.id && Array.isArray(projection.items)) {
              const validItems = projection.items.filter((item): item is NonNullable<typeof item> & { id: string; title: string } =>
                Boolean(item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string" && typeof (item as { title?: unknown }).title === "string")
              );
              setCareFacts(validItems);
              setCareFactsStatus("available");
            } else {
              setCareFactsStatus("unavailable");
            }
          } else {
            setCareFactsStatus("unavailable");
          }
        } catch {
          if (active && requestId === requestSequence) {
            setCareFacts([]);
            setCareFactsStatus("unavailable");
          }
        }
      } catch {
        if (active && requestId === requestSequence) {
          setCareFacts([]);
          setCareFactsStatus("unavailable");
          setError("Saved care questions could not be opened. Check your connection and try again.");
        }
      } finally {
        if (active && requestId === requestSequence) setLoading(false);
      }
    };
    void loadScopedPerson();
    window.addEventListener("personIdChanged", loadScopedPerson);
    return () => {
      active = false;
      requestSequence += 1;
      window.removeEventListener("personIdChanged", loadScopedPerson);
    };
  }, [loadVersion]);

  return (
    <div className="mobile-screen lcr-screen">
      <header className="lcr-header">
        <div>
          <p className="lcr-eyebrow">YOUR CARE RECORD</p>
          <h1>What are we unsure about?</h1>
          <p className="lcr-intro">Review details that are missing, unclear or reported differently. SolenOS keeps competing accounts visible until a caregiver has enough information to review them.</p>
        </div>
      </header>
      <TaskAdaptiveNavigation activeTask="evidence" variant="switch" />
      <CareInformationQuestionNav activeId="clarification" />
      {loading ? <RecordState kind="loading" title="Loading details that may need checking" /> : error ? (
        <RecordState kind="error" description={error} onAction={() => setLoadVersion((version) => version + 1)} />
      ) : personId ? (
        <div className="lcr-question-view">
          <section data-task-unsaved className="lcr-question-view__section" aria-labelledby="clarification-questions-heading">
            <h2 id="clarification-questions-heading">Questions that still need answers</h2>
            <p>Answers are saved with who provided them and what evidence was used. A response remains a report until it is explicitly reviewed.</p>
            <ClarificationWorkflowPanel personId={personId} />
          </section>
          <section data-task-unsaved className="lcr-question-view__section" aria-labelledby="conflicting-reports-heading">
            <h2 id="conflicting-reports-heading">Reports that do not match</h2>
            <p>Different reports are shown together. Choosing a review status does not erase either original account.</p>
            {careFactsStatus === "unavailable" && (
              <div role="alert" style={{ border: "1px solid var(--theme-warning-border, var(--theme-panel-border))", borderRadius: 10, padding: 12, marginBottom: 12 }}>
                <p style={{ margin: 0 }}>Linked care reports could not be loaded. The reports shown below may be incomplete; an empty list does not mean there are no conflicting reports.</p>
                <button type="button" onClick={() => setLoadVersion((version) => version + 1)} style={{ marginTop: 8 }}>Try loading linked reports again</button>
              </div>
            )}
            <ConflictResolutionPanel personId={personId} careFacts={careFacts} />
          </section>
          <details
            open={evidenceOpen}
            data-task-unsaved
            className="lcr-question-view__section lcr-question-view__details"
            onToggle={(event) => setEvidenceOpen(event.currentTarget.open)}
          >
            <summary>Open the original notes and documents</summary>
            <p>Check the source material behind a care detail, including who shared it and when it was recorded.</p>
            {evidenceOpen ? <EvidenceReviewPanel personId={personId} /> : null}
          </details>
        </div>
      ) : <RecordState kind="unavailable" title="Care record unavailable" />}
    </div>
  );
}
