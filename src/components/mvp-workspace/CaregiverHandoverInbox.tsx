"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRightLeft, Check } from "lucide-react";
import { ensureAnonymousSession, getCaregiverId, getJSON, postJSON } from "@/api/client";
import { Button } from "@/components/ui/Button";
import { caregiverSourceText } from "@/lib/caregiver-language";

type ResponsibilityTransfer = {
  id: string;
  responsibility_type: string;
  from_caregiver_name: string;
  from_caregiver_id: string | null;
  to_caregiver_id: string | null;
  reason?: string | null;
  status: string;
  completed_at?: string | null;
  completed_by_caregiver_id?: string | null;
  completion_evidence?: string | null;
};
type PrimaryTransfer = {
  id: string;
  from_caregiver_id: string;
  from_caregiver_name: string;
  to_caregiver_id: string;
  reason?: string | null;
  status: string;
};
type AcceptedHandoff = {
  id: string;
  responsibility_type: string;
  context?: string | null;
  acceptance_status: string;
  is_completed: boolean;
};

export function CaregiverHandoverInbox() {
  const [responsibilityTransfers, setResponsibilityTransfers] = useState<ResponsibilityTransfer[]>([]);
  const [completedTransfers, setCompletedTransfers] = useState<ResponsibilityTransfer[]>([]);
  const [primaryTransfers, setPrimaryTransfers] = useState<PrimaryTransfer[]>([]);
  const [acceptedHandoffs, setAcceptedHandoffs] = useState<AcceptedHandoff[]>([]);
  const [completionEvidenceById, setCompletionEvidenceById] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [failedTransferSources, setFailedTransferSources] = useState<Array<"responsibility" | "primary" | "accepted">>([]);
  const loadSequenceRef = useRef(0);
  const loadedScopeRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    const requestSequence = ++loadSequenceRef.current;
    const isCurrentRequest = () => loadSequenceRef.current === requestSequence;
    setLoading(true);
    setError("");
    setFailedTransferSources(["responsibility", "primary", "accepted"]);
    try {
      const session = await ensureAnonymousSession();
      if (!isCurrentRequest()) return;
      const caregiverId = session.caregiver.id || getCaregiverId();
      const personId = session.person?.id;
      if (!caregiverId || !personId) throw new Error("Caregiver account unavailable");
      const scopeKey = personId + ":" + caregiverId;
      if (loadedScopeRef.current && loadedScopeRef.current !== scopeKey) {
        setResponsibilityTransfers([]);
        setCompletedTransfers([]);
        setPrimaryTransfers([]);
        setAcceptedHandoffs([]);
        setCompletionEvidenceById({});
      }
      loadedScopeRef.current = scopeKey;
      const [responsibilities, primary, accepted] = await Promise.allSettled([
        getJSON("/caregiver-access/responsibility-transfers") as Promise<ResponsibilityTransfer[]>,
        getJSON("/caregiver-access/primary-transfers") as Promise<PrimaryTransfer[]>,
        getJSON(`/caregiver-handoffs/${encodeURIComponent(personId)}?status=accepted`) as Promise<AcceptedHandoff[]>,
      ]);
      if (!isCurrentRequest()) return;
      // A failed request must not clear requests already loaded from the other
      // source or from an earlier successful refresh.
      const failed: Array<"responsibility" | "primary" | "accepted"> = [];
      if (responsibilities.status === "fulfilled" && Array.isArray(responsibilities.value)) {
        setResponsibilityTransfers(responsibilities.value.filter(item => item.status === "pending" && item.to_caregiver_id === caregiverId));
        setCompletedTransfers(responsibilities.value.filter(item => item.status === "completed" && item.from_caregiver_id === caregiverId));
      } else {
        failed.push("responsibility");
      }
      if (primary.status === "fulfilled" && Array.isArray(primary.value)) {
        setPrimaryTransfers(primary.value.filter(item => item.status === "pending" && item.to_caregiver_id === caregiverId));
      } else {
        failed.push("primary");
      }
      if (accepted.status === "fulfilled" && Array.isArray(accepted.value)) {
        setAcceptedHandoffs(accepted.value.filter(item => item.acceptance_status === "accepted" && !item.is_completed));
      } else {
        failed.push("accepted");
      }
      setFailedTransferSources(failed);
      if (failed.length > 0) {
        setError("We couldn't check all pending care handovers. Please try again.");
      }
    } catch {
      if (isCurrentRequest()) {
        setResponsibilityTransfers([]);
        setCompletedTransfers([]);
        setPrimaryTransfers([]);
        setAcceptedHandoffs([]);
        setCompletionEvidenceById({});
        loadedScopeRef.current = null;
        setFailedTransferSources(["responsibility", "primary", "accepted"]);
        setError("We couldn't check for pending care handovers. Please try again.");
      }
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const refreshForSessionChange = () => void load();
    window.addEventListener("personIdChanged", refreshForSessionChange);
    void load();
    return () => window.removeEventListener("personIdChanged", refreshForSessionChange);
  }, [load]);

  const respond = async (kind: "responsibility" | "primary", id: string, decision: "accept" | "reject") => {
    setBusy(true);
    setError("");
    try {
      if (kind === "primary" && decision === "accept") {
        await postJSON(`/caregiver-access/primary-transfers/${encodeURIComponent(id)}/accept`, {});
      } else if (kind === "primary") {
        await postJSON(`/caregiver-access/primary-transfers/${encodeURIComponent(id)}/reject`, {});
      } else if (decision === "accept") {
        await postJSON(`/caregiver-access/responsibility-transfers/${encodeURIComponent(id)}/accept`, {});
      } else {
        await postJSON(`/caregiver-access/responsibility-transfers/${encodeURIComponent(id)}/reject`, {});
      }
      // Refresh the inherited care summary so the new responsibility owner and
      // primary-caregiver permissions are reflected immediately.
      window.location.reload();
    } catch {
      setError("We couldn't confirm whether your response was saved. Refresh the handover list before trying again.");
    } finally {
      setBusy(false);
    }
  };

  const completeAcceptedHandoff = async (id: string) => {
    const completionEvidence = (completionEvidenceById[id] ?? "").trim();
    if (!completionEvidence) {
      setError("Add a short note describing what you completed before closing this responsibility.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await postJSON(`/caregiver-handoffs/${encodeURIComponent(id)}/complete`, {
        completion_evidence: completionEvidence,
      });
      setAcceptedHandoffs(current => current.filter(item => item.id !== id));
      setCompletionEvidenceById(current => ({ ...current, [id]: "" }));
      setNotice("Your completion note was saved.");
      void load();
    } catch {
      setError("We couldn't confirm that the completion was saved. Refresh the list before trying again.");
    } finally {
      setBusy(false);
    }
  };

  if (responsibilityTransfers.length === 0 && completedTransfers.length === 0 && primaryTransfers.length === 0 && acceptedHandoffs.length === 0 && !error && !loading && !notice) return null;

  return (
    <section aria-labelledby="caregiver-handover-heading" className="mobile-settings-card" style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <ArrowRightLeft size={18} aria-hidden />
        <h2 id="caregiver-handover-heading" style={{ margin: 0, fontSize: "calc(17px * var(--solenos-text-scale, 1))" }}>Care responsibilities waiting for you</h2>
      </div>
      {loading && <p className="mobile-settings-hint">Checking for care handovers…</p>}
      {(responsibilityTransfers.length > 0 || primaryTransfers.length > 0) && <p className="mobile-settings-hint">Please review these requests. Your care responsibilities will not change unless you accept.</p>}
      {acceptedHandoffs.length > 0 && <p className="mobile-settings-hint">You have accepted these responsibilities. Acceptance does not mean the work is finished.</p>}
      {failedTransferSources.length > 0 && (responsibilityTransfers.length > 0 || primaryTransfers.length > 0 || acceptedHandoffs.length > 0) && <p className="mobile-settings-hint" role="status">Some requests shown here could not be refreshed and may be out of date. Refresh before responding or recording completion.</p>}
      {notice && <p className="mobile-settings-hint" role="status">{notice}</p>}
      {primaryTransfers.map(item => (
        <div key={item.id} style={{ borderTop: "1px solid var(--border)", paddingTop: 12, marginTop: 10 }}>
          <strong>{caregiverSourceText(item.from_caregiver_name) || "A caregiver"} has asked you to become the main caregiver.</strong>
          {item.reason && <p className="mobile-settings-hint">{caregiverSourceText(item.reason) || "No reason was recorded."}</p>}
          <div className="mobile-settings-buttons">
            <Button type="button" variant="primary" disabled={busy || failedTransferSources.includes("primary")} onClick={() => void respond("primary", item.id, "accept")}><Check size={15} aria-hidden /> Accept</Button>
            <Button type="button" variant="secondary" disabled={busy || failedTransferSources.includes("primary")} onClick={() => void respond("primary", item.id, "reject")}>Decline</Button>
          </div>
        </div>
      ))}
      {responsibilityTransfers.map(item => (
        <div key={item.id} style={{ borderTop: "1px solid var(--border)", paddingTop: 12, marginTop: 10 }}>
          <strong>{caregiverSourceText(item.from_caregiver_name) || "A caregiver"} has asked you to take over a care responsibility.</strong>
          {item.reason && <p className="mobile-settings-hint">{caregiverSourceText(item.reason) || "No reason was recorded."}</p>}
          <div className="mobile-settings-buttons">
            <Button type="button" variant="primary" disabled={busy || failedTransferSources.includes("responsibility")} onClick={() => void respond("responsibility", item.id, "accept")}><Check size={15} aria-hidden /> Accept</Button>
            <Button type="button" variant="secondary" disabled={busy || failedTransferSources.includes("responsibility")} onClick={() => void respond("responsibility", item.id, "reject")}>Decline</Button>
          </div>
        </div>
      ))}
      {completedTransfers.length > 0 && (
        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12, marginTop: 14 }}>
          <h3 style={{ margin: "0 0 8px", fontSize: "calc(14px * var(--solenos-text-scale, 1))" }}>Updates on responsibilities you handed over</h3>
          {completedTransfers.slice(0, 10).map(item => (
            <div key={item.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
              <strong>{caregiverSourceText(item.responsibility_type) || "Care responsibility"} — completed</strong>
              {item.completion_evidence && <p className="mobile-settings-hint">{caregiverSourceText(item.completion_evidence)}</p>}
              {item.completed_at && <p className="mobile-settings-hint">Recorded {new Date(item.completed_at).toLocaleString()}</p>}
            </div>
          ))}
        </div>
      )}
      {acceptedHandoffs.map(item => (
        <div key={item.id} style={{ borderTop: "1px solid var(--border)", paddingTop: 12, marginTop: 10 }}>
          <strong>{caregiverSourceText(item.responsibility_type) || "Care responsibility"}</strong>
          {item.context && <p className="mobile-settings-hint">{caregiverSourceText(item.context) || "No additional context was recorded."}</p>}
          <p className="mobile-settings-hint">You accepted this responsibility. When it is finished, record what you did so the family can see the outcome.</p>
          <label htmlFor={`handoff-completion-${item.id}`} className="mobile-settings-hint">What did you complete?</label>
          <textarea
            id={`handoff-completion-${item.id}`}
            aria-label="What did you complete?"
            value={completionEvidenceById[item.id] ?? ""}
            onChange={event => setCompletionEvidenceById(current => ({ ...current, [item.id]: event.target.value }))}
            maxLength={2000}
            rows={3}
            disabled={busy || failedTransferSources.includes("accepted")}
            placeholder="Describe the work you completed."
            style={{ width: "100%", marginTop: 6, padding: 10, border: "1px solid var(--border)", borderRadius: 8, font: "inherit" }}
          />
          <div className="mobile-settings-buttons">
            <Button
              type="button"
              variant="primary"
              disabled={busy || loading || failedTransferSources.includes("accepted") || !(completionEvidenceById[item.id] ?? "").trim()}
              onClick={() => void completeAcceptedHandoff(item.id)}
            >
              Record completion
            </Button>
          </div>
        </div>
      ))}
      {error && <div role="alert" className="mobile-settings-hint"><p>{error}</p><Button type="button" variant="secondary" disabled={loading || busy} onClick={() => void load()}>Try again</Button></div>}
    </section>
  );
}
