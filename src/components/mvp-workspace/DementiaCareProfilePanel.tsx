"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ensureAnonymousSession, getJSON, patchJSON, postJSON } from "@/api/client";
import { caregiverSafeGeneratedText } from "@/lib/caregiver-language";

type ProfileStatus = "known" | "unknown" | "not_applicable" | "uncertain" | "needs_clarification" | "conflicting" | "missing";
type ProfileField = {
  key: string;
  label: string;
  section: string;
};
type Assertion = {
  id: string;
  field: string;
  asserted_value: string;
  epistemic_state: string;
  assertion_status: string;
  source_text?: string | null;
  recorded_at: string;
  review_after_days?: number | null;
  is_baseline?: boolean;
  source_context?: { source_observation_id?: string | null } | null;
};

type PendingBaselineCandidate = {
  id: string;
  source_observation_id?: string | null;
  attribute?: string | null;
  value_text?: string | null;
  source_passage?: string | null;
  title?: string | null;
  description?: string | null;
  source?: string;
  evidence_ids?: string[];
  source_event_id?: string | null;
  observed_at?: string | null;
  observer_label?: string | null;
  observer_caregiver_id?: string | null;
  epistemic_status?: string | null;
  negated?: boolean | null;
  hedge_marker?: string | null;
  ambiguity_note?: string | null;
};

const FIELDS: ProfileField[] = [
  { section: "Background and care", key: "diagnosis_information", label: "Diagnosis, if a healthcare professional has shared one" },
  { section: "Background and care", key: "diagnosis_source_date", label: "Who provided the diagnosis information and when" },
  { section: "Background and care", key: "care_arrangements", label: "Current care arrangements" },
  { section: "Background and care", key: "care_team_contacts", label: "Important people and professional contacts" },
  { section: "Daily abilities and routines", key: "recorded_stage", label: "Dementia stage, if a healthcare professional has shared it" },
  { section: "Daily abilities and routines", key: "memory_orientation", label: "Memory and knowing where you are" },
  { section: "Daily abilities and routines", key: "communication_abilities", label: "Communication and understanding" },
  { section: "Daily abilities and routines", key: "attention_problem_solving", label: "Attention, planning and problem-solving" },
  { section: "Daily abilities and routines", key: "recognition", label: "Recognition of familiar people and places" },
  { section: "Daily abilities and routines", key: "daily_living", label: "Everyday activities and independence" },
  { section: "Daily abilities and routines", key: "mobility_coordination", label: "Moving around and balance" },
  { section: "Daily abilities and routines", key: "usual_sleep", label: "Usual sleep pattern" },
  { section: "Safety and supervision", key: "wandering_getting_lost", label: "Wandering or getting lost" },
  { section: "Safety and supervision", key: "leaving_home", label: "Leaving home and outdoor safety" },
  { section: "Safety and supervision", key: "driving", label: "Driving status and concerns" },
  { section: "Safety and supervision", key: "medication_support", label: "Help needed with medicines" },
  { section: "Safety and supervision", key: "medication_list", label: "Medicines listed in current care documents" },
  { section: "Safety and supervision", key: "treatment_therapies", label: "Treatments or therapies shared by the care team" },
  { section: "Safety and supervision", key: "medication_treatment_source", label: "Where medicine and treatment information came from" },
  { section: "Safety and supervision", key: "falls_mobility_safety", label: "Falls and mobility safety" },
  { section: "Safety and supervision", key: "home_safety", label: "Kitchen and household safety" },
  { section: "Safety and supervision", key: "financial_safety", label: "Financial safety concerns" },
  { section: "Safety and supervision", key: "supervision_needs", label: "When someone needs to stay nearby" },
  { section: "Behavior and emotional well-being", key: "distress_agitation", label: "Restlessness or distress" },
  { section: "Behavior and emotional well-being", key: "anxiety_fear", label: "Anxiety or fear" },
  { section: "Behavior and emotional well-being", key: "repeated_questions", label: "Repeated questions or repeated concerns" },
  { section: "Behavior and emotional well-being", key: "confusion_disorientation", label: "Confusion or disorientation" },
  { section: "Behavior and emotional well-being", key: "suspicion_unusual_beliefs", label: "Suspicion or unusual beliefs, as reported" },
  { section: "Behavior and emotional well-being", key: "withdrawal_engagement", label: "Spending less time with others or doing fewer activities" },
  { section: "Behavior and emotional well-being", key: "sundowning_observations", label: "Late-day or evening changes" },
  { section: "Behavior and emotional well-being", key: "mood_changes", label: "Mood and emotional changes" },
  { section: "Personal care and preferences", key: "food_eating", label: "Food, appetite and eating preferences" },
  { section: "Personal care and preferences", key: "hydration", label: "Usual fluid intake and help with drinking" },
  { section: "Personal care and preferences", key: "personal_care", label: "Personal care and hygiene routines" },
  { section: "Personal care and preferences", key: "activities_interests", label: "Activities and interests" },
  { section: "Personal care and preferences", key: "familiar_routines", label: "Familiar routines" },
  { section: "Personal care and preferences", key: "communication_preferences", label: "Preferred ways to communicate" },
  { section: "Personal care and preferences", key: "comfort_supports", label: "What the person finds comforting or helpful" },
  { section: "Personal care and preferences", key: "environment_preferences", label: "Preferred surroundings" },
];

const STATUS_OPTIONS: Array<{ value: ProfileStatus; label: string; disabled?: boolean }> = [
  { value: "known", label: "Known" },
  { value: "unknown", label: "Unknown" },
  { value: "not_applicable", label: "Not applicable" },
  { value: "uncertain", label: "Uncertain" },
  { value: "needs_clarification", label: "Needs clarification" },
  { value: "conflicting", label: "Conflicting information", disabled: true },
  { value: "missing", label: "Missing information", disabled: true },
];

const STATUS_TEXT: Record<ProfileStatus, string> = {
  known: "Known",
  unknown: "Unknown",
  not_applicable: "Not applicable",
  uncertain: "Uncertain",
  needs_clarification: "Needs clarification",
  conflicting: "Conflicting information",
  missing: "Missing information",
};

function statusFromAssertion(value: string, epistemicState: string): ProfileStatus {
  const normalized = value.trim().toLowerCase();
  if (normalized === "unknown") return "unknown";
  if (normalized === "not applicable") return "not_applicable";
  if (normalized === "needs clarification") return "needs_clarification";
  if (epistemicState === "conflicting") return "conflicting";
  if (epistemicState === "missing") return "missing";
  if (epistemicState === "uncertain") return "uncertain";
  return "known";
}

function valueFromAssertion(value: string, epistemicState: string): string {
  const normalized = value.trim().toLowerCase();
  if (["unknown", "not applicable", "needs clarification", "missing"].includes(normalized)) return "";
  if (epistemicState === "conflicting" && ["conflicting", "conflicting information"].includes(normalized)) return "";
  return value;
}

export default function DementiaCareProfilePanel({
  personId,
  pendingBaselineCandidates = [],
}: {
  personId: string;
  pendingBaselineCandidates?: PendingBaselineCandidate[];
}) {
  const [assertions, setAssertions] = useState<Assertion[]>([]);
  const [statuses, setStatuses] = useState<Record<string, ProfileStatus | "">>({});
  const [values, setValues] = useState<Record<string, string>>({});
  const [reviewDays, setReviewDays] = useState<Record<string, number | "">>({});
  const [loading, setLoading] = useState(true);
  const [savingField, setSavingField] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedBaselineCandidates, setSelectedBaselineCandidates] = useState<Record<string, PendingBaselineCandidate>>({});

  const loadSequenceRef = useRef(0);

  const load = useCallback(async () => {
    const requestSequence = ++loadSequenceRef.current;
    const isCurrentRequest = () => loadSequenceRef.current === requestSequence;
    setLoading(true);
    setError("");
    try {
      const session = await ensureAnonymousSession();
      if (!isCurrentRequest()) return;
      if (!session.person?.id || session.person.id !== personId) {
        throw new Error("The selected care record does not match the secure session.");
      }
      const profileRows: Assertion[] = [];
      let cursor: { recordedAt: string; id: string } | null = null;
      while (true) {
        const params = new URLSearchParams({ limit: "200", field_prefix: "dementia_profile." });
        if (cursor) {
          params.set("before_recorded_at", cursor.recordedAt);
          params.set("before_id", cursor.id);
        }
        const page = await getJSON(
          `/care-continuity/assertions/${encodeURIComponent(personId)}?${params.toString()}`,
        );
        if (!isCurrentRequest()) return;
        if (!Array.isArray(page)) throw new Error("The saved care profile could not be read.");
        profileRows.push(...(page as Assertion[]));
        if (page.length < 200) break;
        const last = page[page.length - 1] as Assertion;
        if (typeof last.recorded_at !== "string" || typeof last.id !== "string") {
          throw new Error("The saved care profile history could not be read safely.");
        }
        cursor = { recordedAt: last.recorded_at, id: last.id };
      }
      const latestByField = new Map<string, Assertion>();
      for (const row of profileRows) {
        if (["superseded", "retracted", "rejected", "withdrawn"].includes(row.assertion_status)) continue;
        const key = row.field.slice("dementia_profile.".length);
        const previous = latestByField.get(key);
        if (!previous || Date.parse(row.recorded_at) > Date.parse(previous.recorded_at)) {
          latestByField.set(key, row);
        }
      }
      const nextStatuses: Record<string, ProfileStatus> = {};
      const nextValues: Record<string, string> = {};
      const nextReviewDays: Record<string, number | ""> = {};
      for (const [key, row] of latestByField) {
        nextStatuses[key] = statusFromAssertion(row.asserted_value, row.epistemic_state);
        nextValues[key] = valueFromAssertion(row.asserted_value, row.epistemic_state);
        nextReviewDays[key] = typeof row.review_after_days === "number" ? row.review_after_days : "";
      }
      setAssertions(profileRows);
      setStatuses(nextStatuses);
      setValues(nextValues);
      setReviewDays(nextReviewDays);
    } catch {
      if (isCurrentRequest()) {
        setError("We couldn’t load this care profile. Check your connection and try again.");
      }
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }, [personId]);

  useEffect(() => {
    void load();
    return () => { loadSequenceRef.current += 1; };
  }, [load]);

  const historyCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of assertions) {
      const key = row.field.slice("dementia_profile.".length);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [assertions]);

  function selectBaselineCandidate(candidate: PendingBaselineCandidate, field: ProfileField) {
    const value = (candidate.value_text ?? "").trim();
    if (!value) return;
    setStatuses((current) => ({ ...current, [field.key]: "known" }));
    setValues((current) => ({ ...current, [field.key]: value }));
    setSelectedBaselineCandidates((current) => ({ ...current, [field.key]: candidate }));
    setNotice("Review the suggested value for " + field.label + ". Save it only if it accurately describes what is usual for this person.");
    setError("");
  }

  function profileFieldForCandidate(candidate: PendingBaselineCandidate): ProfileField | undefined {
    const attribute = (candidate.attribute ?? "").trim().replace(/^dementia_profile\./, "");
    return FIELDS.find((field) => field.key === attribute);
  }

  function candidateCanBecomeBaseline(candidate: PendingBaselineCandidate): boolean {
    const sourceId = candidate.source_observation_id || (candidate.source === "evidence_observations" ? candidate.id : null);
    const evidenceIds = candidate.evidence_ids ?? [];
    return Boolean(
      sourceId &&
      evidenceIds.length > 0 &&
      candidate.value_text?.trim() &&
      ["observed", "reported"].includes((candidate.epistemic_status ?? "").toLowerCase()) &&
      candidate.negated !== true &&
      !candidate.hedge_marker &&
      !candidate.ambiguity_note
    );
  }

  async function saveField(field: ProfileField) {
    const selectedStatus = statuses[field.key] ?? "";
    if (!selectedStatus) {
      setError(`Choose a status for “${field.label}” before saving.`);
      return;
    }
    const status: ProfileStatus = selectedStatus;
    if (status === "conflicting" || status === "missing") {
      setError("This information needs review in the Care Record before it can be used as a starting point. The original reports remain saved.");
      return;
    }
    const selectedReviewDays = reviewDays[field.key] ?? "";
    if (selectedReviewDays === "" || !Number.isInteger(selectedReviewDays) || selectedReviewDays < 1 || selectedReviewDays > 3650) {
      setError(`Choose when to review “${field.label}” again before saving.`);
      return;
    }
    const value = (values[field.key] ?? "").trim();
    if (status === "known" && !value) {
      setError(`Add the information for “${field.label}” or choose another status.`);
      return;
    }
    setError("");
    setNotice("");
    const assertedValue = status === "known" ? value : STATUS_TEXT[status];
    const epistemicState =
      status === "uncertain" || status === "unknown" || status === "needs_clarification"
        ? "uncertain"
        : "reported";
    const selectedCandidate = selectedBaselineCandidates[field.key];
    const selectedObservationId = selectedCandidate?.source_observation_id || selectedCandidate?.id;
    const existing = assertions
      .filter((row) => row.field === "dementia_profile." + field.key && !["superseded", "retracted", "rejected", "withdrawn"].includes(row.assertion_status))
      .sort((left, right) => Date.parse(right.recorded_at) - Date.parse(left.recorded_at))[0];
    const existingObservationId = existing?.source_context?.source_observation_id;
    const isBaseline = status === "known" || status === "not_applicable";
    if (existing?.asserted_value === assertedValue && existing.epistemic_state === epistemicState && existing.review_after_days === selectedReviewDays && Boolean(existing.is_baseline) === isBaseline && (!selectedObservationId || existingObservationId === selectedObservationId)) {
      if (["accepted", "caregiver_reviewed"].includes(existing.assertion_status)) {
        setNotice("No change to save for " + field.label + ".");
        return;
      }
      setSavingField(field.key);
      try {
        await patchJSON(`/care-continuity/assertions/${encodeURIComponent(existing.id)}/status`, {
          assertion_status: "accepted",
          expected_assertion_status: typeof existing.assertion_status === "string" ? existing.assertion_status : "reported",
          ...(typeof existing.asserted_value === "string" ? { expected_asserted_value: existing.asserted_value } : {}),
          expected_review_after_days: typeof existing.review_after_days === "number" ? existing.review_after_days : selectedReviewDays,
          review_after_days: selectedReviewDays,
        });
        window.dispatchEvent(new Event("careRecordUpdated"));
        setNotice("Reviewed and saved: " + field.label + ".");
        await load();
      } catch {
        setNotice("Your report is saved, but this detail is not yet confirmed as part of the care starting point. Try again after checking the record.");
        await load();
      } finally {
        setSavingField(null);
      }
      return;
    }
    setSavingField(field.key);
    const sourceText = selectedCandidate
      ? selectedCandidate.source_passage?.trim() || undefined
      : status === "known" ? value : "Caregiver marked this information as " + STATUS_TEXT[status].toLowerCase() + ".";
    try {
      const session = await ensureAnonymousSession();
      if (session.person?.id !== personId) {
        throw new Error("The selected care record does not match the secure session.");
      }
      const saved = await postJSON("/care-continuity/assertions", {
        subject_type: "person",
        subject_id: personId,
        field: `dementia_profile.${field.key}`,
        assertion_kind: "current_state",
        epistemic_state: epistemicState,
        asserted_value: assertedValue,
        source_label: selectedCandidate ? "Caregiver-reviewed saved care detail" : "Caregiver-provided care profile",
        source_text: sourceText,
        source_observation_id: selectedObservationId,
        source_event_id: selectedCandidate?.source_event_id ?? undefined,
        evidence_ids: selectedCandidate?.evidence_ids ?? [],
        observed_at: selectedCandidate?.observed_at ?? undefined,
        review_after_days: selectedReviewDays,
        is_baseline: isBaseline,
        replace_baseline: true,
      });
      window.dispatchEvent(new Event("careRecordUpdated"));
      const savedRecord = saved && typeof saved === "object"
        ? saved as { id?: unknown; assertion_status?: unknown; asserted_value?: unknown; review_after_days?: unknown }
        : {};
      const savedId = savedRecord.id;
      if (typeof savedId !== "string") {
        setNotice("Your report was saved, but it could not be confirmed as part of the care starting point. Please review it again.");
        await load();
        return;
      }
      try {
        await patchJSON(`/care-continuity/assertions/${encodeURIComponent(savedId)}/status`, {
          assertion_status: "accepted",
          review_after_days: selectedReviewDays,
        });
        setSelectedBaselineCandidates((current) => {
          const next = { ...current };
          delete next[field.key];
          return next;
        });
        setNotice(isBaseline
          ? `Reviewed and saved as part of the care starting point: ${field.label}.`
          : `Reviewed and saved: ${field.label}.`);
      } catch {
        setNotice("Your report was saved, but this update is not yet confirmed. The earlier starting point remains in place until you review this update.");
      }
      await load();
    } catch {
      setError("This information was not confirmed as saved. Please check the record before trying again.");
    } finally {
      setSavingField(null);
    }
  }

  const sections = Array.from(new Set(FIELDS.map((field) => field.section)));

  return (
    <section aria-label="About the person and their care" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="mb-3">
        <h3 className="text-base font-semibold text-[var(--text)]">About the person and their care</h3>
        {pendingBaselineCandidates.length > 0 ? (
          <section className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3" aria-labelledby="baseline-review-heading">
            <h4 id="baseline-review-heading" className="text-sm font-semibold text-[var(--text)]">Saved details waiting for your review</h4>
            <p className="mt-1 text-sm text-[var(--text-muted)]">These details came from saved notes or documents. They are not treated as the person’s usual pattern unless you review and save them.</p>
            <ul className="mt-3 space-y-3">
              {pendingBaselineCandidates.map((candidate) => {
                const field = profileFieldForCandidate(candidate);
                const canUse = Boolean(field && candidateCanBecomeBaseline(candidate));
                const sourceText = candidate.source_passage || candidate.description || candidate.title || "A saved care detail is waiting for review.";
                return (
                  <li key={candidate.id} className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3">
                    <p className="text-sm text-[var(--text)]">{sourceText}</p>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      {candidate.observer_label || candidate.observer_caregiver_id ? "First noticed by " + (candidate.observer_label || "Caregiver identity recorded") + " · " : ""}
                      {candidate.observed_at ? "When it happened: " + new Date(candidate.observed_at).toLocaleDateString("en-US", { dateStyle: "medium" }) + " · " : ""}
                      {candidate.evidence_ids?.length ? candidate.evidence_ids.length + " saved source" + (candidate.evidence_ids.length === 1 ? "" : "s") : "Source link not available"}
                    </p>
                    {canUse && field ? (
                      <button type="button" className="mt-2 text-sm font-medium text-[var(--accent)] underline underline-offset-2" onClick={() => selectBaselineCandidate(candidate, field)}>
                        Use this information for {field.label}
                      </button>
                    ) : (
                      <p className="mt-2 text-xs text-[var(--text-muted)]">
                        {field ? "This detail needs clarification before it can be used as a starting point." : "This detail does not match a care-profile field automatically, so it will not be added as a starting point."}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
        <p className="mt-1 text-sm text-[var(--muted)]">
          Add what is known. You can leave information unknown or come back to it later.
          Known details can become this person’s starting point after you review them. They remain caregiver-reported, not medically verified. Earlier reports remain in the care history.
        </p>
      </div>
      {loading ? <p role="status" className="text-sm text-[var(--muted)]">Loading saved information…</p> : null}
      {error ? <p role="alert" className="mb-3 text-sm text-red-700">{error}</p> : null}
      {notice ? <p role="status" className="mb-3 text-sm text-[var(--text)]">{notice}</p> : null}
      {!loading ? sections.map((section) => (
        <details key={section} className="border-t border-[var(--border)] py-3">
          <summary className="cursor-pointer text-sm font-medium text-[var(--text)]">{section}</summary>
          <div className="mt-3 space-y-4">
            {FIELDS.filter((field) => field.section === section).map((field) => {
              const status = statuses[field.key] ?? "";
              const fieldRows = assertions.filter((row) => row.field === "dementia_profile." + field.key);
              const activeFieldRows = fieldRows.filter((row) => !["superseded", "retracted", "rejected", "withdrawn"].includes(row.assertion_status));
              const historyCount = historyCounts.get(field.key) ?? 0;
              const hasDifferentReports = new Set(activeFieldRows.map((row) => row.asserted_value.trim().toLowerCase())).size > 1;
              return (
                <div key={field.key} className="grid gap-2">
                  <label htmlFor={`dementia-profile-${field.key}`} className="text-sm font-medium text-[var(--text)]">
                    {field.label}
                  </label>
                  <select
                    aria-label={`${field.label} status`}
                    value={status}
                    disabled={savingField !== null}
                    onChange={(event) => setStatuses((current) => ({ ...current, [field.key]: event.target.value as ProfileStatus }))}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]"
                  >
                    <option value="">Not recorded</option>
                    {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
                  </select>
                  <label htmlFor={`dementia-profile-review-${field.key}`} className="text-xs font-medium text-[var(--muted)]">Review this information again after</label>
                  <select
                    id={`dementia-profile-review-${field.key}`}
                    aria-label={`${field.label} review interval`}
                    value={reviewDays[field.key] ?? ""}
                    disabled={savingField !== null}
                    onChange={(event) => setReviewDays((current) => ({ ...current, [field.key]: event.target.value ? Number(event.target.value) : "" }))}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]"
                  >
                    <option value="">Choose a review interval</option>
                    <option value="30">30 days</option>
                    <option value="90">90 days</option>
                    <option value="180">6 months</option>
                    <option value="365">1 year</option>
                  </select>
                  <textarea
                    id={`dementia-profile-${field.key}`}
                    value={values[field.key] ?? ""}
                    disabled={savingField !== null || status !== "known"}
                    onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                    rows={2}
                    placeholder={status === "known" ? "Add the information in your own words" : "Choose a status first"}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] disabled:opacity-60"
                  />
                  <div className="flex items-center justify-between gap-3">
                    {hasDifferentReports
                      ? <span className="text-xs text-amber-700">Different reports are saved for this item. Check the care history before treating it as settled.</span>
                      : historyCount > 1
                        ? <span className="text-xs text-[var(--muted)]">Earlier reports are also kept in the care history.</span>
                        : <span />}
                    <button
                      type="button"
                      disabled={savingField !== null || !status || status === "conflicting" || status === "missing" || reviewDays[field.key] === undefined || reviewDays[field.key] === ""}
                      onClick={() => void saveField(field)}
                      className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium text-[var(--text)] disabled:opacity-50"
                    >
                      {savingField === field.key ? "Saving…" : "Save"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </details>
      )) : null}
    </section>
  );
}
