"use client";

import { useCallback, useEffect, useState } from "react";
import { ensureAnonymousSession, getJSON, patchJSON, postJSON } from "@/api/client";

type IncidentStatus = "open" | "under_review" | "action_planned" | "monitoring" | "resolved" | "dismissed";
type SupervisionReview = {
  review_id?: string;
  supervision_need: string;
  coverage_status: string;
  left_alone_outcome: string;
  coverage_window_start?: string | null;
  coverage_window_end?: string | null;
  context?: string | null;
  review_status?: string;
};
type FollowUp = {
  follow_up_id: string;
  next_step: string;
  status: string;
  assigned_to?: string | null;
  due_at?: string | null;
  status_note?: string | null;
};
type SafetyIncident = {
  id: string;
  category: string;
  summary: string;
  status: IncidentStatus;
  event_occurred_at?: string | null;
  event_time_precision?: string;
  source_review_state?: string;
  hazard_mitigation?: { status?: string; action_taken?: string } | null;
  current_supervision_reviews?: SupervisionReview[];
  supervision_reviews?: SupervisionReview[];
  follow_ups?: FollowUp[];
  updated_at?: string | null;
};

const CATEGORIES = [
  ["fall_or_near_fall", "Fall or near-fall"],
  ["wandering_or_getting_lost", "Wandering or getting lost"],
  ["mobility_or_transfer_change", "Change in moving around or transferring"],
  ["environmental_hazard", "Hazard at home or outside"],
  ["supervision_or_left_alone", "Concern about being left alone"],
  ["injury_or_physical_harm", "Injury or physical harm"],
  ["other_unsafe_situation", "Another unsafe situation"],
] as const;

const STATUS_LABELS: Record<string, string> = {
  open: "Needs review",
  under_review: "Being reviewed",
  action_planned: "Next step planned",
  monitoring: "Being monitored",
  resolved: "Resolved",
  dismissed: "Dismissed",
};

function toIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function formatWhen(value?: string | null): string {
  if (!value) return "Time not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time not recorded" : date.toLocaleString();
}

export default function SafetyIncidentPanel({ personId }: { personId: string }) {
  const [incidents, setIncidents] = useState<SafetyIncident[]>([]);
  const [category, setCategory] = useState<string>("fall_or_near_fall");
  const [summary, setSummary] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventPrecision, setEventPrecision] = useState<"unknown" | "date_only">("unknown");
  const [reviewFor, setReviewFor] = useState<string | null>(null);
  const [supervisionNeed, setSupervisionNeed] = useState("unknown");
  const [coverageStatus, setCoverageStatus] = useState("unknown");
  const [leftAloneOutcome, setLeftAloneOutcome] = useState("unknown");
  const [windowStart, setWindowStart] = useState("");
  const [windowEnd, setWindowEnd] = useState("");
  const [context, setContext] = useState("");
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const session = await ensureAnonymousSession();
      if (!session.person?.id || session.person.id !== personId) {
        throw new Error("The selected care record does not match this session.");
      }
      const response = await getJSON(
        `/safety/incidents/${encodeURIComponent(personId)}?include_closed=true`,
      );
      if (!response || !Array.isArray(response.incidents)) {
        throw new Error("Safety incident history could not be read.");
      }
      setIncidents(response.incidents as SafetyIncident[]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Safety information could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [personId]);

  useEffect(() => { void load(); }, [load]);

  async function createIncident() {
    if (!summary.trim()) {
      setError("Describe what happened or what felt unsafe.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await postJSON(`/safety/incidents/${encodeURIComponent(personId)}`, {
        category,
        summary: summary.trim(),
        event_occurred_at: eventPrecision === "date_only" && eventDate ? eventDate : null,
        event_time_precision: eventPrecision === "date_only" && eventDate ? "date_only" : "unknown",
        evidence_ids: [],
      });
      setSummary("");
      setEventDate("");
      setEventPrecision("unknown");
      setNotice("Safety concern saved to this Care Record.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The safety concern could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function recordSupervisionReview(incidentId: string) {
    if (Boolean(windowStart) !== Boolean(windowEnd)) {
      setError("Enter both the start and end of the period, or leave both blank.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await patchJSON(`/safety/incidents/${encodeURIComponent(incidentId)}`, {
        action: "record_supervision_review",
        supervision_need: supervisionNeed,
        coverage_status: coverageStatus,
        left_alone_outcome: leftAloneOutcome,
        coverage_window_start: toIso(windowStart),
        coverage_window_end: toIso(windowEnd),
        context: context.trim(),
        evidence_ids: [],
      });
      setReviewFor(null);
      setWindowStart("");
      setWindowEnd("");
      setContext("");
      setNotice("Supervision report saved. It remains a caregiver report, not an independently verified assessment.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The supervision report could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(incident: SafetyIncident, status: IncidentStatus) {
    const note = (resolutionNotes[incident.id] || "").trim();
    if (["resolved", "dismissed"].includes(status) && !note) {
      setError("Add a note before resolving or dismissing this concern.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await patchJSON(`/safety/incidents/${encodeURIComponent(incident.id)}`, {
        action: "change_status",
        status,
        resolution_note: note || null,
      });
      setNotice("Safety concern updated.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The safety concern could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-4 border-t border-[var(--border)] pt-4" aria-labelledby="safety-incidents-heading">
      <div className="mb-3">
        <h3 id="safety-incidents-heading" className="text-base font-semibold text-[var(--text)]">Safety concerns and follow-up</h3>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Record falls, wandering, hazards, injuries and supervision concerns. A missing report does not mean the person is safe.
        </p>
      </div>

      {error ? <p role="alert" className="mb-3 text-sm text-red-700">{error}</p> : null}
      {notice ? <p role="status" className="mb-3 text-sm text-[var(--text)]">{notice}</p> : null}

      <div className="grid gap-3 rounded-xl border border-[var(--border)] p-3">
        <h4 className="text-sm font-semibold text-[var(--text)]">Record a safety concern</h4>
        <label className="grid gap-1 text-sm text-[var(--text)]">
          What happened or what felt unsafe?
          <select value={category} onChange={(event) => setCategory(event.target.value)} className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
            {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm text-[var(--text)]">
          Describe what happened
          <textarea value={summary} onChange={(event) => setSummary(event.target.value)} rows={3} maxLength={2000} placeholder="Use your own words. Include what you saw, what was reported, or what remains uncertain." className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-sm text-[var(--text)]">
            Event date, if known
            <input type="date" value={eventDate} onChange={(event) => { setEventDate(event.target.value); setEventPrecision(event.target.value ? "date_only" : "unknown"); }} className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
          </label>
          <p className="self-end text-xs text-[var(--muted)]">Leave the date blank if you do not know it. The date you save this is not substituted for the event date.</p>
        </div>
        <div>
          <button type="button" onClick={() => void createIncident()} disabled={busy || !summary.trim()} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            {busy ? "Saving…" : "Save safety concern"}
          </button>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3">
        <h4 className="text-sm font-semibold text-[var(--text)]">Saved safety concerns</h4>
        <button type="button" className="text-sm font-medium text-[var(--accent)] underline underline-offset-2" onClick={() => void load()} disabled={loading || busy}>Refresh</button>
      </div>
      {loading ? <p role="status" className="mt-2 text-sm text-[var(--muted)]">Loading safety history…</p> : null}
      {!loading && incidents.length === 0 ? <p className="mt-2 text-sm text-[var(--muted)]">No safety concerns have been recorded here yet. This is not a confirmation that no concerns exist.</p> : null}

      <div className="mt-2 space-y-3">
        {incidents.map((incident) => {
          const supervision = incident.current_supervision_reviews?.length
            ? incident.current_supervision_reviews
            : incident.supervision_reviews || [];
          const latest = supervision[supervision.length - 1];
          const closed = ["resolved", "dismissed"].includes(incident.status);
          return (
            <article key={incident.id} className="rounded-xl border border-[var(--border)] p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[var(--muted)]">{CATEGORIES.find(([value]) => value === incident.category)?.[1] || "Safety concern"}</p>
                  <p className="mt-1 text-sm font-medium text-[var(--text)]">{incident.summary}</p>
                  <p className="mt-1 text-xs text-[var(--muted)]">Event: {formatWhen(incident.event_occurred_at)} · Saved: {formatWhen(incident.updated_at)}</p>
                </div>
                <span className="rounded-full border border-[var(--border)] px-2 py-1 text-xs text-[var(--text)]">{STATUS_LABELS[incident.status] || incident.status}</span>
              </div>
              {incident.source_review_state === "review_required" ? <p className="mt-2 text-xs text-amber-800">Some linked information needs to be checked again before it can support a current conclusion.</p> : null}
              {incident.category === "environmental_hazard" && incident.hazard_mitigation?.status !== "verified_complete" ? <p className="mt-2 text-xs text-[var(--muted)]">A hazard stays open until its mitigation has been checked and supported by current evidence.</p> : null}
              {latest ? (
                <div className="mt-2 rounded-lg bg-[var(--surface)] p-2 text-xs text-[var(--text)]">
                  <strong>Latest supervision report:</strong> {latest.supervision_need.replaceAll("_", " ")} · {latest.coverage_status.replaceAll("_", " ")} · {latest.left_alone_outcome.replaceAll("_", " ")}
                  {latest.coverage_window_start && latest.coverage_window_end ? <p className="mt-1 text-[var(--muted)]">Period: {formatWhen(latest.coverage_window_start)} – {formatWhen(latest.coverage_window_end)}</p> : null}
                </div>
              ) : null}
              {incident.follow_ups?.length ? (
                <div className="mt-2 space-y-1 text-xs text-[var(--text)]">
                  {incident.follow_ups.map((followUp) => <p key={followUp.follow_up_id}>Follow-up: {followUp.next_step} · {followUp.status.replaceAll("_", " ")}</p>)}
                </div>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {!closed && incident.status === "open" ? <button type="button" disabled={busy} onClick={() => void changeStatus(incident, "under_review")} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium">Start review</button> : null}
                {!closed && incident.status !== "monitoring" ? <button type="button" disabled={busy} onClick={() => void changeStatus(incident, "monitoring")} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium">Monitor</button> : null}
                {!closed && incident.category !== "environmental_hazard" ? (
                  <button type="button" disabled={busy} onClick={() => void changeStatus(incident, "resolved")} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium">Resolve</button>
                ) : null}
                {!closed ? <button type="button" disabled={busy} onClick={() => setReviewFor(reviewFor === incident.id ? null : incident.id)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium">Add supervision review</button> : null}
              </div>
              {!closed && ["resolved", "dismissed"].some((status) => status === "resolved") && incident.category !== "environmental_hazard" ? (
                <label className="mt-2 grid gap-1 text-xs text-[var(--muted)]">
                  Resolution note
                  <input value={resolutionNotes[incident.id] || ""} onChange={(event) => setResolutionNotes((current) => ({ ...current, [incident.id]: event.target.value }))} maxLength={2000} className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]" placeholder="What changed or was checked?" />
                </label>
              ) : null}
              {reviewFor === incident.id ? (
                <div className="mt-3 grid gap-2 rounded-lg border border-[var(--border)] p-3">
                  <h5 className="text-sm font-semibold text-[var(--text)]">What is known about supervision?</h5>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Supervision needed
                    <select value={supervisionNeed} onChange={(event) => setSupervisionNeed(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]">
                      <option value="unknown">Not sure</option><option value="independent">Can be alone</option><option value="periodic_check_ins">Needs check-ins</option><option value="continuous_presence">Needs someone nearby</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Was someone available?
                    <select value={coverageStatus} onChange={(event) => setCoverageStatus(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]">
                      <option value="unknown">Not sure</option><option value="confirmed">Yes, as planned</option><option value="unconfirmed">Not confirmed</option><option value="gap">There was a gap</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">What happened when left alone?
                    <select value={leftAloneOutcome} onChange={(event) => setLeftAloneOutcome(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]">
                      <option value="unknown">Not sure / not recorded</option><option value="no_concern_reported">No concern reported</option><option value="concern_reported">A concern was reported</option><option value="unsafe_situation_reported">An unsafe situation was reported</option>
                    </select>
                  </label>
                  <p className="text-xs text-[var(--muted)]">Optional: record the period this report covers. Both times must be supplied together.</p>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Period starts
                    <input type="datetime-local" value={windowStart} onChange={(event) => setWindowStart(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]" />
                  </label>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Period ends
                    <input type="datetime-local" value={windowEnd} onChange={(event) => setWindowEnd(event.target.value)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]" />
                  </label>
                  <label className="grid gap-1 text-xs text-[var(--muted)]">Anything else to add? (optional)
                    <textarea value={context} onChange={(event) => setContext(event.target.value)} rows={2} maxLength={1200} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]" />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy} onClick={() => void recordSupervisionReview(incident.id)} className="rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-medium text-white">Save supervision review</button>
                    <button type="button" disabled={busy} onClick={() => setReviewFor(null)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs">Cancel</button>
                  </div>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-[var(--muted)]">
        These records help the family keep track of what was reported and what still needs checking. They do not predict falls, diagnose a condition or replace urgent local help when someone may be in immediate danger.
      </p>
    </section>
  );
}
