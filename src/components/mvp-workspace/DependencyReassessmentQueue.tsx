"use client";

import { useCallback, useEffect, useState } from "react";
import { ensureAnonymousSession, getJSON, postJSON } from "@/api/client";
import { caregiverSafeAssistantText, caregiverSafeGeneratedText } from "@/lib/caregiver-language";

type Reassessment = {
  id: string;
  correction_id: string;
  changed_record_type: string;
  changed_record_id: string;
  dependent_type: string;
  dependent_id: string;
  system_reconciliation_required?: boolean;
  consumer_kind: string;
  status: "pending" | "in_progress" | "completed" | "review_required" | "failed" | "no_longer_applicable" | "reviewed_current" | "reviewed_rejected" | "reviewed_corrected";
  review_rationale?: string | null;
  reason_code?: string | null;
  created_at?: string | null;
};

type QueueResponse = {
  items: Reassessment[];
  coverage: { total_current_items: number; returned_count: number; has_more: boolean };
};

const actions: Record<Reassessment["status"], Array<{ status: Reassessment["status"]; label: string }>> = {
  pending: [
    { status: "in_progress", label: "Start review" },
  ],
  in_progress: [
    { status: "reviewed_current", label: "Confirm dependent record remains current" },
    { status: "reviewed_rejected", label: "Reject dependent record" },
    { status: "completed", label: "Complete work without clearing the review block" },
    { status: "pending", label: "Return to pending" },
    { status: "review_required", label: "Needs further review" },
  ],
  failed: [
    { status: "pending", label: "Return to pending" },
    { status: "in_progress", label: "Retry review" },
    { status: "review_required", label: "Needs further review" },
  ],
  review_required: [
    { status: "in_progress", label: "Start review" },
  ],
  completed: [
    { status: "reviewed_current", label: "Confirm dependent record remains current" },
    { status: "reviewed_rejected", label: "Reject dependent record" },
  ],
  no_longer_applicable: [],
  reviewed_current: [],
  reviewed_rejected: [],
  reviewed_corrected: [],
};

function statusLabel(status: string): string {
  return status.replaceAll("_", " ");
}

export default function DependencyReassessmentQueue() {
  const [items, setItems] = useState<Reassessment[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [rationales, setRationales] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [permissionDenied, setPermissionDenied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setPermissionDenied(false);
    try {
      await ensureAnonymousSession();
      const result = await getJSON("/care-continuity/dependency-reassessments?limit=500") as QueueResponse;
      setItems(Array.isArray(result.items) ? result.items : []);
      setHasMore(result.coverage?.has_more === true);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      if (/403|not authorized|not authorised|permission/i.test(message)) {
        setPermissionDenied(true);
      } else {
        setError("The source-review queue could not be loaded. Retry when the care record is available.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const transition = async (item: Reassessment, status: Reassessment["status"]) => {
    const rationale = (rationales[item.id] || "").trim();
    if (rationale.length < 8) {
      setError("Add a short explanation of the review decision before changing its state.");
      return;
    }
    setBusyId(item.id);
    setError("");
    try {
      await postJSON(
        `/care-continuity/dependency-reassessments/${encodeURIComponent(item.id)}/transition`,
        { status, rationale },
      );
      setRationales((current) => ({ ...current, [item.id]: "" }));
      await load();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      if (/prerequisite changed|prerequisite revision|revision cannot be found/i.test(message)) {
        setError("A prerequisite changed or could not be verified. Rebuild or revalidate the dependent record in its owning workspace before resolving this review.");
      } else {
        setError("This review state could not be saved. The queue may have changed; refresh it before trying again.");
      }
    } finally {
      setBusyId("");
    }
  };

  return (
    <section className="lcr-current-fact dependency-reassessment-queue" aria-labelledby="dependency-reassessment-heading">
      <h3 id="dependency-reassessment-heading">Reviews required after a care correction</h3>
      <p>When a source is corrected, dependent summaries or follow-ups can require reassessment. Only an explicit reviewed outcome resolves this correction's review block; it does not independently verify a medical fact or override other unresolved dependencies.</p>
      {loading && <p role="status">Loading source-review work…</p>}
      {permissionDenied && <p role="status">This queue is available to caregivers with responsibility-management permission.</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !permissionDenied && !error && items.length === 0 && (
        <p>No current dependency reassessment work was returned.</p>
      )}
      {!loading && hasMore && (
        <p role="status">More than 500 current review items exist. This queue is showing the first 500; the remaining work is not represented here.</p>
      )}
      {!loading && items.length > 0 && (
        <ul className="lcr-current-facts">
          {items.map((item) => (
            <li key={item.id} className="lcr-current-fact">
              <strong>{caregiverSafeAssistantText(item.consumer_kind) || "Dependent care record"} review</strong>
              <p>Status: {statusLabel(item.status)}</p>
              {item.status === "in_progress" && <p>Choose a reviewed outcome only after checking the dependent record against the corrected source. If you have not established an outcome, keep it in review.</p>}
              {item.status === "completed" && <p>Review work is marked complete, but the dependency remains blocked until a reviewed outcome is recorded. completing a review does not automatically restore the dependent record.</p>}
              {["in_progress", "completed"].includes(item.status) && <p>If the dependent record needs correction, make and save that correction in its owning workspace first. This queue will not certify an unsaved correction.</p>}
              {item.status === "no_longer_applicable" && <p>This workflow state does not clear the dependent record's correction block. Resolve or close the dependent record in its owning workspace.</p>}
              {item.status === "reviewed_current" && <p>This correction's review block was resolved. This is a caregiver review outcome, not independent verification of a medical fact.</p>}
              {item.status === "reviewed_rejected" && <p>The dependent record was rejected during review. It must not be treated as a current accepted record.</p>}
              {item.status === "reviewed_corrected" && <p>The dependent record was corrected through its owning workspace and the review outcome was recorded.</p>}
              <small>Changed source: {caregiverSafeAssistantText(item.changed_record_type) || "Care record"}</small>
              <small>Dependent record: {caregiverSafeAssistantText(item.dependent_type) || "Care record"}</small>
              <small>Source reference: {caregiverSafeAssistantText(item.changed_record_id) || "Unavailable"}</small>
              <small>Dependent reference: {caregiverSafeAssistantText(item.dependent_id) || "Unavailable"}</small>
              {item.review_rationale && <p>{caregiverSafeGeneratedText(item.review_rationale) || "A review rationale was recorded."}</p>}
              {item.system_reconciliation_required && (
                <p>This is a person-wide safety barrier. It can only be cleared after the system completes a full dependency re-enumeration.</p>
              )}
              {!item.system_reconciliation_required && actions[item.status]?.length > 0 && (
                <>
                  <label>
                    Review note
                    <textarea
                      value={rationales[item.id] || ""}
                      onChange={(event) => setRationales((current) => ({ ...current, [item.id]: event.target.value }))}
                      rows={2}
                      maxLength={2000}
                      placeholder="What did you check, decide or find?"
                    />
                  </label>
                  <div className="dependency-reassessment-actions">
                    {actions[item.status].map((action) => (
                      <button
                        key={action.status}
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void transition(item, action.status)}
                      >
                        {busyId === item.id ? "Saving…" : action.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={() => void load()} disabled={loading || !!busyId}>
        Refresh review queue
      </button>
    </section>
  );
}
