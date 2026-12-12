"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ensureAnonymousSession, getCaregiverId, getJSON, getPersonId } from "@/api/client";

type BoardItem = {
  responsibility: {
    id: string;
    title: string;
    description: string;
    status: string;
    priority: string;
    owner_label?: string | null;
    owner_name?: string | null;
    assigned_caregiver_id?: string | null;
    owner_caregiver_id?: string | null;
    owner_assignment_active?: boolean | null;
    deadline_at?: string | null;
    source_type?: string | null;
    dependency_blocked?: boolean;
    dependency_review_required?: boolean;
    dependencies?: Array<{ id: string; prerequisite_id: string; title: string; status: string; mandatory: boolean; dependency_review_required?: boolean }>;
    missing_information?: string[];
  };
  configured: boolean;
  plan?: {
    task_statement: string;
    context_note?: string | null;
    expectations: Array<{
      id: string;
      outcome: string;
      acceptance_criteria: string[];
      status: string;
      evidence_ids: string[];
    }>;
    owner_caregiver_id?: string | null;
    due_at?: string | null;
    revision: number;
  } | null;
  context_sources: Array<{ type: string; id: string; availability: string; status?: string | null; label?: string | null; epistemic_status?: string | null; occurred_at?: string | null; recorded_at?: string | null; scheduled_at?: string | null; event_time_text?: string | null; validation_status?: string | null }>;
  supporting_sources: Array<{ evidence_id: string; availability: string }>;
  evaluation: { state: string; completion_is_proven: boolean; satisfied?: number; total?: number };
  actual_progress?: { latest_event_type?: string | null; latest_event_at?: string | null; outcome_status?: string | null; status?: string | null };
  deviations?: Array<{ kind: string; severity: string; detail: string }>;
};

function sourceTimeLabel(occurredAt?: string | null, recordedAt?: string | null, scheduledAt?: string | null, eventTimeText?: string | null) {
  const format = (value?: string | null) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toLocaleString();
  };
  const occurred = format(occurredAt);
  const recorded = format(recordedAt);
  const scheduled = format(scheduledAt);
  const eventTime = eventTimeText?.trim();
  return [
    occurred ? "Care time " + occurred : eventTime ? "Care time reported as " + eventTime : "Care time not recorded",
    scheduled ? "Scheduled " + scheduled : null,
    recorded ? "Saved " + recorded : null,
  ].filter(Boolean).join(" · ");
}

export default function CareResponsibilitiesPanel() {
  const [items, setItems] = useState<BoardItem[]>([]);
  const [total, setTotal] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);

  const requestSequence = useRef(0);

  const loadBoard = useCallback(async (ensureSession: boolean) => {
    const sequence = ++requestSequence.current;
    setLoading(true);
    try {
      if (ensureSession) await ensureAnonymousSession();
      if (sequence !== requestSequence.current) return;
      const personId = getPersonId();
      const caregiverId = getCaregiverId();
      if (!personId || !caregiverId) {
        if (sequence === requestSequence.current) {
          setItems([]);
          setTotal(0);
          setUnavailable(true);
          setLoading(false);
        }
        return;
      }
      const result = await getJSON("/open-loops/intelligence/board?limit=50&offset=0");
      if (
        sequence !== requestSequence.current
        || personId !== getPersonId()
        || caregiverId !== getCaregiverId()
      ) return;
      const data = result as { items?: BoardItem[]; total?: number };
      setItems(Array.isArray(data.items) ? data.items : []);
      setTotal(typeof data.total === "number" ? data.total : 0);
      setUnavailable(false);
    } catch {
      if (sequence === requestSequence.current) setUnavailable(true);
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBoard(true);
    const refresh = () => { void loadBoard(false); };
    const resetForPersonChange = () => {
      requestSequence.current += 1;
      setItems([]);
      setTotal(0);
      setExpanded(false);
      setUnavailable(false);
      void loadBoard(false);
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("careRecordUpdated", refresh);
    window.addEventListener("careResponsibilitiesChanged", refresh);
    window.addEventListener("personIdChanged", resetForPersonChange);
    return () => {
      requestSequence.current += 1;
      window.removeEventListener("focus", refresh);
      window.removeEventListener("careRecordUpdated", refresh);
      window.removeEventListener("careResponsibilitiesChanged", refresh);
      window.removeEventListener("personIdChanged", resetForPersonChange);
    };
  }, [loadBoard]);

  if (loading && !items.length) return null;
  if (unavailable || (!total && !items.length)) return null;

  const outstanding = items;
  const dateLabel = (value?: string | null) => {
    if (!value) return "No due date recorded";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Due date unavailable" : "Due " + date.toLocaleString();
  };
  const progressLabel = (eventType?: string | null, outcomeStatus?: string | null) => {
    const labels: Record<string, string> = {
      created: "Responsibility recorded",
      created_from_appointment_follow_up: "Follow-up recorded from an appointment",
      created_from_document_review: "Follow-up recorded from a reviewed document",
      source_reconciled: "Related care information updated",
      action_recorded: "An action was recorded",
      outcome_reported: "Caregiver reported an outcome; it is not yet verified",
      closure_verified: "Caregiver verified the responsibility outcome",
      dependency_review_confirmed: "A prerequisite review was recorded",
      reopened: "Responsibility reopened",
      cancelled: "Responsibility cancelled, not resolved",
    };
    if (outcomeStatus === "outcome_reported") return "Caregiver reported an outcome; it is not yet verified";
    if (outcomeStatus === "outcome_verified") return "A verified outcome is recorded";
    return labels[eventType || ""] || "Care record updated";
  };

  return (
    <section className="care-responsibilities-panel" aria-labelledby="care-responsibilities-title">
      <div className="care-responsibilities-panel__header">
        <div>
          <p className="care-responsibilities-panel__eyebrow">CARE RESPONSIBILITIES</p>
          <h2 id="care-responsibilities-title">Responsibilities in progress</h2>
          <p>{total} saved {total === 1 ? "responsibility" : "responsibilities"} across the care journey. Actions are not treated as completed outcomes.</p>
        </div>
        <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>
          {expanded ? "Hide" : "Review"}
        </button>
      </div>
      {expanded && (
        <div className="care-responsibilities-panel__items">
          {outstanding.slice(0, 5).map((item) => (
            <article key={item.responsibility.id} className="care-responsibilities-panel__item">
              <h3>{item.plan?.task_statement || item.responsibility.title}</h3>
              {item.responsibility.description && <p>{item.responsibility.description}</p>}
              <p>{dateLabel(item.plan?.due_at || item.responsibility.deadline_at)}{item.responsibility.owner_name || item.responsibility.owner_label ? " · " + (item.responsibility.owner_name || item.responsibility.owner_label) : ""}</p>
              {item.plan?.context_note && <p>{item.plan.context_note}</p>}
              {item.responsibility.missing_information && item.responsibility.missing_information.length > 0 && <p>Still missing: {item.responsibility.missing_information.join("; ")}</p>}
              {item.responsibility.dependency_blocked && <p>This responsibility is waiting for another care step.</p>}
              {item.responsibility.dependencies?.map((dependency) => <p key={dependency.id}>Before this can move forward: {dependency.title} ({dependency.status.replaceAll("_", " ")}){dependency.mandatory ? " · required" : " · optional"}.</p>)}
              {item.responsibility.dependency_review_required && <p>A related care change needs review before this can be considered complete.</p>}
              {item.responsibility.owner_assignment_active === false && <p>The assigned caregiver no longer has access. Reassign this responsibility.</p>}
              {item.actual_progress && <p>{progressLabel(item.actual_progress.latest_event_type, item.actual_progress.outcome_status)}{item.actual_progress.latest_event_at ? " · " + new Date(item.actual_progress.latest_event_at).toLocaleString() : ""}.</p>}
              {item.deviations && item.deviations.length > 0 && <ul>{item.deviations.map((deviation) => <li key={deviation.kind}>{deviation.detail}</li>)}</ul>}
              {!item.configured && <p>The intended outcome and success conditions still need to be defined.</p>}
              {item.configured && item.plan?.expectations.map((expectation) => (
                <div key={expectation.id} className="care-responsibilities-panel__outcome">
                  <strong>{expectation.outcome}</strong>
                  <p>{expectation.status === "satisfied" && item.evaluation.completion_is_proven ? "Evidence supports this outcome; caregiver review is still required before closure." : expectation.status === "in_progress" ? "In progress — not yet confirmed." : expectation.status === "not_applicable" ? "Marked no longer applicable; review the recorded reason." : "Still needs to be addressed."}</p>
                  {expectation.acceptance_criteria.map((criterion, index) => <p key={expectation.id + ":" + index}>• {criterion}</p>)}
                </div>
              ))}
              {item.context_sources.length > 0 && <>
                <p>{item.context_sources.filter((source) => source.availability === "available").length} related care sources currently available; {item.context_sources.filter((source) => source.availability !== "available").length} need review.</p>
                {item.context_sources.slice(0, 3).map((source) => <p key={source.type + ":" + source.id}>{source.label || source.type.replaceAll("_", " ")} · {source.status || source.epistemic_status || source.availability}{source.validation_status ? " · Validation: " + source.validation_status.replaceAll("_", " ") : ""}<small style={{ display: "block" }}>{sourceTimeLabel(source.occurred_at, source.recorded_at, source.scheduled_at, source.event_time_text)}</small></p>)}
              </>}
            </article>
          ))}
          {outstanding.length > 5 && <p>Showing 5 of {total} responsibilities still needing attention.</p>}
          {outstanding.length === 0 && <p>No open care responsibilities need attention right now.</p>}
          <Link href="/workspace/open-loops">Review all care responsibilities</Link>
        </div>
      )}
      <style jsx global>{`
        .care-responsibilities-panel { margin: 12px 0 18px; padding: 14px; border: 1px solid var(--theme-panel-border, #d8e2dc); border-radius: 14px; background: var(--bg, #fff); color: var(--text, #24352b); }
        .care-responsibilities-panel__header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
        .care-responsibilities-panel__eyebrow { margin: 0 0 4px; font-size: 11px; letter-spacing: .08em; font-weight: 700; opacity: .72; }
        .care-responsibilities-panel h2 { margin: 0; font-size: 16px; }
        .care-responsibilities-panel__header p { margin: 5px 0 0; font-size: 13px; }
        .care-responsibilities-panel button { border: 1px solid var(--theme-panel-border, #d8e2dc); border-radius: 8px; padding: 7px 11px; background: transparent; color: inherit; font-weight: 600; }
        .care-responsibilities-panel__items { display: grid; gap: 12px; margin-top: 12px; }
        .care-responsibilities-panel__item { border-top: 1px solid var(--theme-panel-border, #d8e2dc); padding-top: 10px; }
        .care-responsibilities-panel__item h3 { margin: 0; font-size: 14px; }
        .care-responsibilities-panel__item p { margin: 5px 0; font-size: 13px; }
        .care-responsibilities-panel__outcome { margin: 9px 0; padding-left: 10px; border-left: 2px solid var(--theme-panel-border, #d8e2dc); }
        .care-responsibilities-panel__items a { font-size: 13px; font-weight: 600; text-decoration: underline; }
      `}</style>
    </section>
  );
}
