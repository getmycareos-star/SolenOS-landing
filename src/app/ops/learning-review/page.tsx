"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";

type Data = Record<string, unknown>;

export default function LearningReviewConsole() {
  const [token, setToken] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [reviewerRole, setReviewerRole] = useState<string | null>(null);
  const [reviewerId, setReviewerId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<Record<string, Data[]>>({});
  const [executionPlans, setExecutionPlans] = useState<Record<string, Data>>({});
  const [improvementMemory, setImprovementMemory] = useState<Data[]>([]);
  const canWrite = reviewerRole === "reviewer" || reviewerRole === "admin";

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const profileResponse = await fetch("/api/ops/learning-review/profile", { cache: "no-store" });
      if (profileResponse.status === 401) {
        setAuthenticated(false);
        setReviewerRole(null);
        setReviewerId(null);
        setExecutionPlans({});
        setImprovementMemory([]);
        setData({});
        throw new Error("Your reviewer session expired. Sign in again.");
      }
      const profile = await profileResponse.json();
      if (!profileResponse.ok) throw new Error(profile.detail || "Reviewer profile could not be loaded.");
      setReviewerRole(profile.role);
      setReviewerId(profile.reviewer_id);
      const names = ["aggregates", "decisions", "improvements", "signals", "feedback"];
      const responses = await Promise.all(names.map((name) =>
        fetch(`/api/ops/learning-review/${name}`, { cache: "no-store" })
      ));
      const next: Record<string, Data[]> = {};
      for (let i = 0; i < names.length; i++) {
        if (responses[i].status === 401) {
          setAuthenticated(false);
          setExecutionPlans({});
          setImprovementMemory([]);
          setData({});
          throw new Error("Your reviewer session expired. Sign in again.");
        }
        const body = await responses[i].json();
        if (!responses[i].ok) throw new Error(body.detail || `Could not load ${names[i]}.`);
        next[names[i]] = body[names[i]] || [];
      }
      const plans: Record<string, Data> = {};
      const verifiedImprovements = (next.improvements || []).filter((item) => item.status === "verified");
      const planResults = await Promise.all(verifiedImprovements.map(async (item) => {
        const id = String(item.id || "");
        if (!id) return null;
        const response = await fetch(`/api/ops/learning-review/improvements/${encodeURIComponent(id)}/execution-plan`, { cache: "no-store" });
        if (response.status === 404) return null;
        if (response.status === 401) throw new Error("Your reviewer session expired. Sign in again.");
        const body = await response.json();
        if (!response.ok) throw new Error(body.detail || "Execution plan could not be loaded.");
        return [id, body] as const;
      }));
      for (const result of planResults) {
        if (result) plans[result[0]] = result[1];
      }
      const memoryResponse = await fetch("/api/ops/learning-review/decisions/memory", { cache: "no-store" });
      if (memoryResponse.status === 401) {
        setAuthenticated(false);
        setExecutionPlans({});
        setImprovementMemory([]);
        setData({});
        throw new Error("Your reviewer session expired. Sign in again.");
      }
      const memoryBody = await memoryResponse.json();
      if (!memoryResponse.ok) throw new Error(memoryBody.detail || "Improvement memory could not be loaded.");
      setImprovementMemory(memoryBody.memory || []);
      setExecutionPlans(plans);
      setData(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Reviewer data could not be loaded.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void fetch("/api/ops/learning-review/profile", { cache: "no-store" }).then((r) => {
      if (r.ok) {
        setAuthenticated(true);
        void load();
      }
    }).catch(() => undefined);
  }, [load]);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/ops/learning-review/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail || "Reviewer login failed.");
      setToken("");
      setAuthenticated(true);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Reviewer login failed.");
    } finally {
      setBusy(false);
    }
  }

  async function recompute() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/ops/learning-review/aggregate", { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail || "Aggregate refresh failed.");
      const decisionsResponse = await fetch("/api/ops/learning-review/decisions/assess", { method: "POST" });
      const decisionsBody = await decisionsResponse.json();
      if (!decisionsResponse.ok) throw new Error(decisionsBody.detail || "Decision assessment failed.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Aggregate refresh failed.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await fetch("/api/ops/learning-review/session", { method: "DELETE" });
    setAuthenticated(false);
    setReviewerRole(null);
    setReviewerId(null);
    setExecutionPlans({});
    setImprovementMemory([]);
    setData({});
  }

  async function updateImprovement(id: string, status: string) {
    let payload: Record<string, unknown> = { status };
    if (status === "verified") {
      const raw = window.prompt("Paste verification JSON with result_metrics, verification_note and verification_evidence:");
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected a JSON object.");
        payload = { status, ...parsed };
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Invalid verification JSON.");
        return;
      }
    } else if (status === "rejected") {
      payload.verification_note = "Rejected during internal product-learning review.";
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/ops/learning-review/improvements/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail || "Improvement update failed.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Improvement update failed.");
    } finally {
      setBusy(false);
    }
  }


  async function setDecision(id: string, status: "accepted" | "deferred" | "rejected") {
    const decision_note = window.prompt("Required rationale for this decision:");
    if (!decision_note || decision_note.trim().length < 8) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/ops/learning-review/decisions/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, decision_note }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail || "Decision update failed.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Decision update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function createDecisionProposal(id: string, aggregateId: string) {
    const raw = window.prompt(
      "Enter proposal JSON with title, hypothesis, owner, test_window_start, test_window_end, cohort, guardrails, stop_conditions, evaluation_plan, success_criteria and baseline_metrics. Dates must be ISO 8601."
    );
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Expected a proposal JSON object.");
      }
      const payload = { ...parsed, aggregate_id: aggregateId };
      setBusy(true);
      setError("");
      const response = await fetch(`/api/ops/learning-review/decisions/${encodeURIComponent(id)}/proposal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail || "Proposal creation failed.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Proposal creation failed.");
    } finally {
      setBusy(false);
    }
  }


  async function createExecutionPlan(id: string) {
    const raw = window.prompt(
      "Enter execution-plan JSON: change_class, root_cause_summary, affected_components, implementation_spec, affected_quality_contracts, required_test_nodes, rollback_plan."
    );
    if (!raw) return;
    try {
      const payload = JSON.parse(raw);
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Expected an execution-plan JSON object.");
      setBusy(true);
      setError("");
      const response = await fetch(`/api/ops/learning-review/improvements/${encodeURIComponent(id)}/execution-plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail || "Execution plan could not be created.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Execution plan could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function recordImplementation(id: string) {
    const raw = window.prompt("Paste structured exact-main GitHub Actions verification evidence JSON.");
    if (!raw) return;
    try {
      const evidence = JSON.parse(raw);
      if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) throw new Error("Expected verification evidence JSON.");
      setBusy(true);
      setError("");
      const response = await fetch(`/api/ops/learning-review/improvements/${encodeURIComponent(id)}/implementation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ evidence }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail || "Implementation evidence could not be recorded.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Implementation evidence could not be recorded.");
    } finally {
      setBusy(false);
    }
  }

  async function authorizeRelease(id: string) {
    if (!window.confirm("Authorize release governance for this verified implementation? This action does not deploy.")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/ops/learning-review/improvements/${encodeURIComponent(id)}/release-approval`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail || "Release authorization failed.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Release authorization failed.");
    } finally {
      setBusy(false);
    }
  }

  async function updateRollback(id: string, status: "required" | "in_progress" | "verified") {
    const note = window.prompt("Required rollback governance note (at least 20 characters):");
    if (!note || note.trim().length < 20) return;
    const payload: Record<string, unknown> = { status, note };
    if (status === "verified") {
      const raw = window.prompt("Paste exact-commit GitHub Actions rollback verification evidence JSON:");
      if (!raw) return;
      try {
        payload.evidence = JSON.parse(raw);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Invalid rollback evidence JSON.");
        return;
      }
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/ops/learning-review/improvements/${encodeURIComponent(id)}/rollback`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail || "Rollback update failed.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Rollback update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function review(kind: "feedback" | "signals", id: string, status: string) {
    const resolution_note = status === "resolved" || status === "rejected"
      ? window.prompt("Required resolution note:") || ""
      : "";
    if ((status === "resolved" || status === "rejected") && !resolution_note.trim()) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/ops/learning-review/${kind}/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, resolution_note }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail || "Review update failed.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Review update failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!authenticated) {
    return (
      <main style={{ maxWidth: 520, margin: "8vh auto", padding: 24 }}>
        <p>INTERNAL · SOLENOS</p>
        <h1>Product learning review</h1>
        <p>Restricted reviewer access. Use an individually issued reviewer credential. Caregiver sessions cannot access this console.</p>
        <form onSubmit={signIn}>
          <label htmlFor="reviewer-token">Reviewer credential</label>
          <input id="reviewer-token" type="password" autoComplete="off" value={token}
            onChange={(event) => setToken(event.target.value)} required minLength={32} maxLength={512}
            style={{ display: "block", width: "100%", padding: 12, margin: "8px 0 16px" }} />
          <button type="submit" disabled={busy || token.length < 32}>{busy ? "Checking…" : "Sign in"}</button>
        </form>
        {error && <p role="alert">{error}</p>}
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 1100, margin: "3rem auto", padding: 24 }}>
      <header style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "center" }}>
        <div><p>INTERNAL · RESTRICTED</p><h1>Product learning review</h1><p>Signed in: {reviewerId} · {reviewerRole}</p></div>
        <div><button onClick={() => void load()} disabled={busy}>Refresh</button>{" "}{canWrite && <button onClick={() => void recompute()} disabled={busy}>Recompute aggregates</button>}{" "}<button onClick={() => void signOut()}>Sign out</button></div>
      </header>
      <p>Aggregates require at least five distinct care recipients. Product-learning records are not clinical facts and never update the Living Care Record.</p>
      {error && <p role="alert">{error}</p>}
      {busy && <p>Loading…</p>}
      <p>New proposals must originate from an accepted evidence-ranked decision. Each proposal then passes independent approval, controlled testing, success-criteria verification and exact-commit CI checks.</p>
      <section style={{ marginTop: 32 }}>
        <h2>Improvement memory</h2>
        <p>Prior interventions and their recorded outcomes. Rejected proposals are not treated as verified product failures.</p>
        {improvementMemory.length === 0 ? <p>No linked intervention history yet.</p> : (
          <div style={{ display: "grid", gap: 12 }}>
            {improvementMemory.map((item, index) => (
              <article key={String(item.decision_id || index)} style={{ border: "1px solid #8886", borderRadius: 10, padding: 16 }}>
                <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 12 }}>{JSON.stringify(item, null, 2)}</pre>
              </article>
            ))}
          </div>
        )}
      </section>
      {(["aggregates", "decisions", "improvements", "signals", "feedback"] as const).map((section) => (
        <section key={section} style={{ marginTop: 32 }}>
          <h2>{section.replaceAll("_", " ")}</h2>
          {(data[section] || []).length === 0 ? <p>No records available.</p> : (
            <div style={{ display: "grid", gap: 12 }}>
              {(data[section] || []).map((item, index) => {
                const id = String(item.id || index);
                const evidenceSnapshot = item.evidence_snapshot && typeof item.evidence_snapshot === "object" && !Array.isArray(item.evidence_snapshot)
                  ? item.evidence_snapshot as Record<string, unknown>
                  : {};
                const evidenceGaps = Array.isArray(item.evidence_gaps) ? item.evidence_gaps.map(String) : [];
                return (
                  <article key={id} style={{ border: "1px solid #8886", borderRadius: 10, padding: 16 }}>
                    <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 12 }}>{JSON.stringify(item, null, 2)}</pre>
                    {section === "decisions" && (
                      <div aria-label="Decision evidence summary" style={{ marginTop: 12, padding: 12, borderRadius: 8, background: "#8881" }}>
                        <p><strong>Priority:</strong> {String(item.priority_band || "unrated")} · {String(item.priority_score ?? "—")}/100 · {String(item.weakness_type || "unclassified")}</p>
                        <p><strong>Observed signal:</strong> {String(evidenceSnapshot.event_count ?? "—")} events across {String(evidenceSnapshot.distinct_people ?? "—")} distinct care recipients.</p>
                        {evidenceSnapshot.attempt_denominator_available === true ? (
                          <>
                          <p><strong>Matched task failure rate:</strong> {String(evidenceSnapshot.task_failure_rate_pct)}% ({String(evidenceSnapshot.tasks_with_failure)} of {String(evidenceSnapshot.terminal_task_count)} terminal task instances; {String(evidenceSnapshot.attempt_distinct_people)} distinct people). This measures task instances with at least one failed save, not caregiver harm or causality.</p>
                          {typeof evidenceSnapshot.median_task_elapsed_seconds === "number" && (
                            <p><strong>Median task elapsed time:</strong> {String(evidenceSnapshot.median_task_elapsed_seconds)} seconds across {String(evidenceSnapshot.elapsed_task_count)} measured tasks. This is browser wall-clock time from start to completion or rejection, not active caregiver effort or proof of improved outcomes.</p>
                          )}
                          </>
                        ) : (
                          <p><strong>Failure rate:</strong> Not calculated. A matched, privacy-thresholded task denominator is unavailable for this signal.</p>
                        )}
                        {evidenceGaps.length > 0 && <p><strong>Evidence gaps:</strong> {evidenceGaps.join(", ")}</p>}
                      </div>
                    )}
                    {canWrite && section === "decisions" && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        {item.status === "candidate" && (
                          <>
                            <button disabled={busy} onClick={() => void setDecision(id, "accepted")}>Accept priority</button>
                            <button disabled={busy} onClick={() => void setDecision(id, "deferred")}>Defer</button>
                            <button disabled={busy} onClick={() => void setDecision(id, "rejected")}>Reject</button>
                          </>
                        )}
                        {item.status === "accepted" && (
                          <button disabled={busy} onClick={() => void createDecisionProposal(id, String(item.aggregate_id || ""))}>Create controlled proposal</button>
                        )}
                      </div>
                    )}
                    {canWrite && (section === "feedback" || section === "signals") && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        <button disabled={busy} onClick={() => void review(section, id, "triaged")}>Triage</button>
                        <button disabled={busy} onClick={() => void review(section, id, "resolved")}>Resolve</button>
                        <button disabled={busy} onClick={() => void review(section, id, "rejected")}>Reject</button>
                      </div>
                    )}
                    {canWrite && section === "improvements" && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        {item.status === "proposed" && <button disabled={busy} onClick={() => void updateImprovement(id, "approved")}>Approve</button>}
                        {item.status === "approved" && <button disabled={busy} onClick={() => void updateImprovement(id, "testing")}>Start testing</button>}
                        {item.status === "testing" && <button disabled={busy} onClick={() => void updateImprovement(id, "verified")}>Submit verification</button>}
                        {!["verified", "rejected"].includes(String(item.status)) && <button disabled={busy} onClick={() => void updateImprovement(id, "rejected")}>Reject proposal</button>}
                        {item.status === "verified" && !executionPlans[id] && <button disabled={busy} onClick={() => void createExecutionPlan(id)}>Create execution plan</button>}
                        {item.status === "verified" && executionPlans[id] && (
                          <>
                            {executionPlans[id].release_status === "not_authorized" && (
                              executionPlans[id].implementation_commit_sha
                                ? <button disabled={busy} onClick={() => void authorizeRelease(id)}>Authorize release (no deploy)</button>
                                : <button disabled={busy} onClick={() => void recordImplementation(id)}>Record implementation evidence</button>
                            )}
                            {executionPlans[id].release_status === "authorized" && <button disabled={busy} onClick={() => void updateRollback(id, "required")}>Require rollback</button>}
                            {executionPlans[id].rollback_status === "required" && <button disabled={busy} onClick={() => void updateRollback(id, "in_progress")}>Start rollback</button>}
                            {executionPlans[id].rollback_status === "in_progress" && <button disabled={busy} onClick={() => void updateRollback(id, "verified")}>Verify rollback</button>}
                          </>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ))}
    </main>
  );
}
