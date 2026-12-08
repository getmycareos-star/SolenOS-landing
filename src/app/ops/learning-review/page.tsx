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
        setData({});
        throw new Error("Your reviewer session expired. Sign in again.");
      }
      const profile = await profileResponse.json();
      if (!profileResponse.ok) throw new Error(profile.detail || "Reviewer profile could not be loaded.");
      setReviewerRole(profile.role);
      setReviewerId(profile.reviewer_id);
      const names = ["aggregates", "improvements", "signals", "feedback"];
      const responses = await Promise.all(names.map((name) =>
        fetch(`/api/ops/learning-review/${name}`, { cache: "no-store" })
      ));
      const next: Record<string, Data[]> = {};
      for (let i = 0; i < names.length; i++) {
        if (responses[i].status === 401) {
          setAuthenticated(false);
          setData({});
          throw new Error("Your reviewer session expired. Sign in again.");
        }
        const body = await responses[i].json();
        if (!responses[i].ok) throw new Error(body.detail || `Could not load ${names[i]}.`);
        next[names[i]] = body[names[i]] || [];
      }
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
          <input id="reviewer-token" type="password" autoComplete="current-password" value={token}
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
      {(["aggregates", "improvements", "signals", "feedback"] as const).map((section) => (
        <section key={section} style={{ marginTop: 32 }}>
          <h2>{section.replaceAll("_", " ")}</h2>
          {(data[section] || []).length === 0 ? <p>No records available.</p> : (
            <div style={{ display: "grid", gap: 12 }}>
              {(data[section] || []).map((item, index) => {
                const id = String(item.id || index);
                return (
                  <article key={id} style={{ border: "1px solid #8886", borderRadius: 10, padding: 16 }}>
                    <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 12 }}>{JSON.stringify(item, null, 2)}</pre>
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
