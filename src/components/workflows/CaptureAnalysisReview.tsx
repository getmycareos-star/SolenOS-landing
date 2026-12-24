"use client";

import { useEffect, useState } from "react";
import { getJSON, postJSON } from "@/api/client";
import { caregiverSafeGeneratedText } from "@/lib/caregiver-language";

type CaptureCandidate = {
  subject?: string;
  observation?: string;
  source_quote?: string;
  corrected_subject?: string;
  corrected_observation?: string;
  review_status?: string;
};

function candidateReviewValues(candidate: CaptureCandidate) {
  const safeSubject = caregiverSafeGeneratedText(candidate.subject);
  const safeObservation = caregiverSafeGeneratedText(candidate.observation);
  const correctedSubject = typeof candidate.corrected_subject === "string" && candidate.corrected_subject.trim()
    ? candidate.corrected_subject
    : null;
  const correctedObservation = typeof candidate.corrected_observation === "string" && candidate.corrected_observation.trim()
    ? candidate.corrected_observation
    : null;
  const subject = correctedSubject ?? safeSubject ?? "";
  const observation = correctedObservation ?? safeObservation ?? "";
  return {
    safeSubject,
    safeObservation,
    subject,
    observation,
    needsRewrite: !subject.trim() || !observation.trim(),
  };
}

type CaptureAnalysisPayload = {
  analysis_id: string;
  source?: {
    recorded_by_you?: boolean;
    recorded_at?: string | null;
    event_time?: string | null;
    event_time_precision?: string | null;
    event_time_timezone?: string | null;
    time_provenance?: string | null;
    reported_by_label?: string | null;
    reported_by_current_caregiver?: boolean;
    source_text_sha256?: string | null;
  };
  candidates?: { observations?: CaptureCandidate[]; source_attribution?: {
    reporter_suggestion?: string | null;
    reporter_source_phrase?: string | null;
    reporter_ambiguity_note?: string | null;
    reporter_requires_confirmation?: boolean;
    reporter_confirmed?: boolean;
    event_time_phrase?: string | null;
    suggested_event_date?: string | null;
    event_time_timezone?: string | null;
    event_time_note?: string | null;
    event_time_requires_confirmation?: boolean;
    event_time_confirmed?: boolean;
    timezone_configured?: boolean;
  } };
  extraction_status?: string;
  review_required?: boolean;
  written_to_lcr?: boolean;
};

function displaySourceTime(value?: string | null, precision?: string | null, sourceTimezone?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  if (precision === "date") {
    if (!sourceTimezone) return "Date recorded (time zone unavailable)";
    try {
      return new Intl.DateTimeFormat(undefined, {
        timeZone: sourceTimezone,
        year: "numeric",
        month: "short",
        day: "numeric",
      }).format(date);
    } catch {
      return "Date recorded (time zone unavailable)";
    }
  }
  if (sourceTimezone) {
    try {
      return new Intl.DateTimeFormat(undefined, {
        timeZone: sourceTimezone,
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
    } catch {
      return "Recorded time (time zone unavailable)";
    }
  }
  return date.toLocaleString();
}

export default function CaptureAnalysisReview({
  analysisId,
  onClose,
  onReviewed,
  sourceAttributionOnly = false,
}: {
  analysisId: string;
  onClose: () => void;
  onReviewed?: () => void;
  sourceAttributionOnly?: boolean;
}) {
  const [analysis, setAnalysis] = useState<CaptureAnalysisPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [error, setError] = useState("");
  const [busyIndex, setBusyIndex] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<Record<number, { subject: string; observation: string }>>({});
  const [feedback, setFeedback] = useState("");
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [understandingConfirmed, setUnderstandingConfirmed] = useState<Record<number, boolean>>({});
  const [reporterDraft, setReporterDraft] = useState("");
  const [eventDateDraft, setEventDateDraft] = useState("");
  const [confirmReporter, setConfirmReporter] = useState(false);
  const [confirmEventDate, setConfirmEventDate] = useState(false);
  const [editingReporter, setEditingReporter] = useState(false);
  const [attributionBusy, setAttributionBusy] = useState(false);
  const [attributionFeedback, setAttributionFeedback] = useState("");
  const sourceEventTimePrecision = analysis?.source?.event_time_precision || "";
  const sourceEventTimeIsKnown = Boolean(analysis?.source?.event_time)
    && !["unknown", "legacy_unverified"].includes(sourceEventTimePrecision);
  const eventDateCorrectionRequired = analysis?.written_to_lcr === true
    && (!analysis?.source?.event_time || ["unknown", "legacy_unverified"].includes(sourceEventTimePrecision));
  const eventDateLocked = sourceEventTimeIsKnown || eventDateCorrectionRequired;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void getJSON(`/capture/analyses/${encodeURIComponent(analysisId)}`)
      .then((result) => {
        if (!active) return;
        const loaded = result as CaptureAnalysisPayload;
        setAnalysis(loaded);
        const attribution = loaded.candidates?.source_attribution;
        setReporterDraft((attribution?.reporter_requires_confirmation ? attribution.reporter_suggestion : null) || loaded.source?.reported_by_label || attribution?.reporter_suggestion || "");
        setEventDateDraft(attribution?.suggested_event_date || "");
        setConfirmReporter(false);
        setConfirmEventDate(false);
        setEditingReporter(false);
      })
      .catch(() => {
        if (active) setError("These suggested details could not be loaded. Your original care entry is still saved.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [analysisId, loadAttempt]);

  async function saveSourceAttribution() {
    const sourceHash = analysis?.source?.source_text_sha256;
    if (!sourceHash || (!confirmReporter && !confirmEventDate)) return;
    if (confirmEventDate && !eventDateDraft) {
      setAttributionFeedback("Choose the date before confirming when it happened.");
      return;
    }
    setAttributionBusy(true);
    setAttributionFeedback("");
    try {
      await postJSON(`/capture/analyses/${encodeURIComponent(analysisId)}/attribution`, {
        expected_source_text_sha256: sourceHash,
        confirm_reporter: confirmReporter,
        reported_by_label: confirmReporter ? reporterDraft.trim() || null : undefined,
        confirm_event_date: confirmEventDate,
        event_date: confirmEventDate ? eventDateDraft : undefined,
      });
      const refreshed = await getJSON(`/capture/analyses/${encodeURIComponent(analysisId)}`) as CaptureAnalysisPayload;
      setAnalysis(refreshed);
      setReporterDraft(refreshed.source?.reported_by_label || "");
      setEventDateDraft(refreshed.candidates?.source_attribution?.suggested_event_date || "");
      setConfirmReporter(false);
      setConfirmEventDate(false);
      setEditingReporter(false);
      setAttributionFeedback("Confirmed source details saved. The original wording has not been changed.");
      window.dispatchEvent(new Event("careRecordUpdated"));
    } catch {
      setAttributionFeedback("We couldn’t confirm those source details were saved. Reload the review before trying again.");
    } finally {
      setAttributionBusy(false);
    }
  }

  async function review(index: number, decision: "accept" | "correct" | "reject") {
    const candidate = analysis?.candidates?.observations?.[index];
    if (!candidate) return;
    const values = candidateReviewValues(candidate);
    const draft = drafts[index] || {
      subject: values.subject,
      observation: values.observation,
    };
    if (decision !== "reject" && understandingConfirmed[index] !== true) {
      setFeedback("Review the extracted wording and source quotation before accepting or correcting this suggestion.");
      return;
    }
    if (decision === "accept" && values.needsRewrite) {
      setFeedback("Check the original note and correct this suggestion before adding it to your Care Record.");
      return;
    }
    if (decision === "correct" && (!draft.subject.trim() || !draft.observation.trim())) {
      setFeedback("Enter both what this detail is about and what happened before saving a correction.");
      return;
    }
    setBusyIndex(index);
    setFeedback("");
    try {
      const expectedReviewStatus = decision === "accept"
        ? "accepted_by_caregiver"
        : decision === "correct"
          ? "corrected_pending_approval"
          : "rejected_by_caregiver";
      let writeMessage: string | undefined;
      let writeFailed = false;
      try {
        const result = await postJSON(`/capture/analyses/${encodeURIComponent(analysisId)}/review`, {
          candidate_index: index,
          decision,
          understanding_confirmed: decision !== "reject" && understandingConfirmed[index] === true,
          // Bind the caregiver decision to the exact source suggestion shown.
          // The backend compares all three values to reject stale review snapshots.
          expected_source_quote: candidate.source_quote ?? "",
          expected_subject: candidate.subject ?? "",
          expected_observation: candidate.observation ?? "",
          expected_corrected_subject: candidate.corrected_subject ?? "",
          expected_corrected_observation: candidate.corrected_observation ?? "",
          corrected_subject: decision === "correct" ? draft.subject.trim() || undefined : undefined,
          corrected_observation: decision === "correct" ? draft.observation.trim() || undefined : undefined,
        }) as { message?: string };
        writeMessage = result.message;
      } catch {
        // A lost response does not prove that the server transaction failed.
        writeFailed = true;
      }

      try {
        // The persisted analysis is the source of truth, not the POST receipt
        // or optimistic component state. This also resolves a lost response
        // without asking the caregiver to submit the same decision twice.
        const persisted = await getJSON(
          `/capture/analyses/${encodeURIComponent(analysisId)}`
        ) as CaptureAnalysisPayload;
        const persistedCandidate = persisted.candidates?.observations?.[index];
        if (
          !persistedCandidate
          || persistedCandidate.review_status !== expectedReviewStatus
          || (decision === "accept" && persisted.written_to_lcr !== true)
        ) {
          throw new Error("The saved review could not be independently verified");
        }
        setAnalysis(persisted);
        if (decision === "correct") setEditingIndex(null);
        setFeedback(writeFailed
          ? "Your review was saved and confirmed after reconnecting."
          : caregiverSafeGeneratedText(writeMessage) || (decision === "accept"
            ? "The reviewed detail was added to the care record."
            : decision === "correct"
              ? "Correction saved. It still needs approval before it becomes part of the care record."
              : "Suggestion dismissed. No care-record detail was added."));
        if (decision === "accept") {
          window.dispatchEvent(new Event("careRecordUpdated"));
        }
        onReviewed?.();
      } catch {
        setFeedback("We couldn’t confirm whether this review was saved. Your original care entry is still saved. Reopen the review before trying again.");
      }
    } finally {
      setBusyIndex(null);
    }
  }

  return (
    <section aria-label={sourceAttributionOnly ? "Review who reported this and when it happened" : "Review suggested care details"} style={{
      border: "1px solid var(--border)", borderRadius: 10, padding: 16,
      margin: "12px 0", background: "var(--surface)",
    }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: "calc(16px * var(--solenos-text-scale, 1))" }}>{sourceAttributionOnly ? "Check source details" : "Review suggested details"}</h3>
        <button type="button" onClick={onClose} aria-label="Close review">Close</button>
      </div>
      <p style={{ color: "var(--text-secondary)", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
        {sourceAttributionOnly ? "Check who reported this update and when it happened. These details do not add or change a care fact." : "These suggestions are not part of the care record until you accept them."}
      </p>
      {loading ? <p role="status">Loading saved suggestions…</p> : null}
      {error ? (
        <div role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Try loading again</button>
        </div>
      ) : null}
      {analysis?.source && !loading && !error ? (
        <div style={{ background: "var(--surface-muted, var(--surface))", border: "1px solid var(--border)", borderRadius: 8, padding: 12, margin: "10px 0" }}>
          <strong>About the original update</strong>
          <p style={{ margin: "6px 0 0", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
            Added by: {analysis.source.recorded_by_you ? "You" : "A caregiver"}
          </p>
          <p style={{ margin: "4px 0 0", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
            Reporter named in saved details: {analysis.candidates?.source_attribution?.reporter_confirmed ? (analysis.source.reported_by_label?.trim() || "Not separately identified") : analysis.candidates?.source_attribution?.reporter_suggestion ? `Not confirmed — the wording may refer to ${analysis.candidates.source_attribution.reporter_suggestion}` : (analysis.source.reported_by_label?.trim() && analysis.source.reported_by_label.trim().toLowerCase() !== "caregiver" ? analysis.source.reported_by_label : analysis.source.reported_by_current_caregiver ? "Recorded as you; check the original wording if someone else reported it" : "Not separately recorded; see the original wording below")}
          </p>
          <p style={{ margin: "4px 0 0", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
            When it happened: {displaySourceTime(analysis.source.event_time, analysis.source.event_time_precision, analysis.source.event_time_timezone)
              ? `${displaySourceTime(analysis.source.event_time, analysis.source.event_time_precision, analysis.source.event_time_timezone)}${analysis.source.event_time_precision === "exact" ? "" : ` (recorded precision: ${analysis.source.event_time_precision || "not confirmed"})`}`
              : "No separate event time was recorded. Check the original wording for timing."}
          </p>
          <p style={{ margin: "4px 0 0", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
            Added to SolenOS: {displaySourceTime(analysis.source.recorded_at) || "Time unavailable"}
          </p>
          {analysis.candidates?.source_attribution && (
            <details open={sourceAttributionOnly} style={{ borderTop: "1px solid var(--border)", marginTop: 10, paddingTop: 10 }}>
              <summary style={{ cursor: "pointer", fontWeight: 600, minHeight: 44, display: "flex", alignItems: "center", padding: "8px 0" }}>
                {analysis.candidates.source_attribution.reporter_suggestion || analysis.candidates.source_attribution.event_time_phrase
                  ? "Check suggested source details"
                  : "Add or correct source details (optional)"}
              </summary>
              <div style={{ paddingTop: 8 }}>
              {analysis.candidates.source_attribution.reporter_source_phrase ? (
                <p style={{ margin: "6px 0", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
                  Original wording: “{analysis.candidates.source_attribution.reporter_source_phrase}”
                </p>
              ) : null}
              {analysis.candidates.source_attribution.reporter_ambiguity_note ? (
                <p role="status" style={{ margin: "6px 0", color: "var(--text-secondary)", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
                  {analysis.candidates.source_attribution.reporter_ambiguity_note}
                </p>
              ) : null}
              <label style={{ display: "block", marginTop: 8 }}>
                Who saw or reported it?
                <input
                  aria-label="Who reported this care update"
                  value={reporterDraft}
                  maxLength={120}
                  disabled={attributionBusy || (analysis.candidates.source_attribution.reporter_confirmed === true && !editingReporter)}
                  onChange={(event) => { setReporterDraft(event.target.value); setConfirmReporter(true); }}
                  style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 4, minHeight: 44 }}
                  placeholder="For example, my sister or the nurse"
                />
              </label>
              {analysis.candidates.source_attribution.reporter_confirmed !== true || editingReporter ? (
                <label style={{ display: "block", marginTop: 6 }}>
                  <input type="checkbox" checked={confirmReporter} disabled={attributionBusy} onChange={(event) => setConfirmReporter(event.target.checked)} />
                  Confirm this reporter detail
                </label>
              ) : (
                <div>
                  <p role="status">Reporter detail confirmed.</p>
                  <button type="button" disabled={attributionBusy} onClick={() => {
                    setEditingReporter(true);
                    setConfirmReporter(false);
                  }}>Change reporter</button>
                </div>
              )}
              {analysis.candidates.source_attribution.event_time_phrase ? (
                <p style={{ margin: "8px 0 4px", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
                  Timing phrase in your update: “{analysis.candidates.source_attribution.event_time_phrase}”
                </p>
              ) : null}
              {analysis.candidates.source_attribution.event_time_note ? (
                <p style={{ margin: "4px 0", color: "var(--text-secondary)", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
                  {analysis.candidates.source_attribution.event_time_note}
                </p>
              ) : null}
              {analysis.candidates.source_attribution.timezone_configured !== true && analysis.candidates.source_attribution.event_time_confirmed !== true && !eventDateLocked ? (
                <p role="status" style={{ margin: "4px 0", color: "var(--text-secondary)", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
                  Confirm your time zone in Settings before saving an event date. SolenOS will not guess which local date you mean.
                </p>
              ) : null}
              {eventDateCorrectionRequired ? (
                <p role="status">A suggested detail has already been approved. Correct its event date through the Care Record correction workflow.</p>
              ) : sourceEventTimeIsKnown && analysis.candidates.source_attribution.event_time_confirmed !== true ? (
                <p role="status">An event date is already recorded. Use the Care Record correction workflow if it needs to change.</p>
              ) : null}
              {analysis.candidates.source_attribution.event_time_confirmed !== true && !eventDateLocked ? (
                <>
                  <label style={{ display: "block", marginTop: 8 }}>
                    Date this happened
                    <input
                      type="date"
                      aria-label="Date this care event happened"
                      value={eventDateDraft}
                      disabled={attributionBusy || analysis.candidates.source_attribution.timezone_configured !== true || (analysis.written_to_lcr === true && (!analysis.source?.event_time || ["unknown", "legacy_unverified"].includes(analysis.source.event_time_precision || "")))}
                      onChange={(event) => { setEventDateDraft(event.target.value); setConfirmEventDate(true); }}
                      style={{ display: "block", marginTop: 4, minHeight: 44 }}
                    />
                  </label>
                  <label style={{ display: "block", marginTop: 6 }}>
                    <input type="checkbox" checked={confirmEventDate} disabled={attributionBusy || analysis.candidates.source_attribution.timezone_configured !== true || (analysis.written_to_lcr === true && (!analysis.source?.event_time || ["unknown", "legacy_unverified"].includes(analysis.source.event_time_precision || "")))} onChange={(event) => setConfirmEventDate(event.target.checked)} />
                    Confirm this event date
                  </label>
                </>
              ) : analysis.candidates.source_attribution.event_time_confirmed === true ? (
                <p role="status">Event date confirmed. If this date is wrong, correct it through the Care Record correction workflow.</p>
              ) : null}
              {(analysis.candidates.source_attribution.reporter_confirmed !== true || (!eventDateLocked && analysis.candidates.source_attribution.event_time_confirmed !== true) || confirmReporter || confirmEventDate) ? (
                <button type="button" disabled={attributionBusy || (!confirmReporter && !confirmEventDate)} onClick={() => void saveSourceAttribution()} style={{ marginTop: 10 }}>
                  {attributionBusy ? "Saving…" : "Save confirmed source details"}
                </button>
              ) : null}
              {attributionFeedback ? <p role="status">{attributionFeedback}</p> : null}
              </div>
            </details>
          )}
        </div>
      ) : null}
      {!sourceAttributionOnly && !loading && !error && (analysis?.candidates?.observations || []).length === 0
        ? <p>No suggested details are waiting for review.</p>
        : null}
      {!sourceAttributionOnly && !loading && !error && (analysis?.candidates?.observations || []).map((candidate, index) => {
        const status = candidate.review_status || "pending_review";
        const final = status === "accepted_by_caregiver" || status === "rejected_by_caregiver";
        const values = candidateReviewValues(candidate);
        const draft = drafts[index] || {
          subject: values.subject,
          observation: values.observation,
        };
        return (
          <article key={index} style={{ borderTop: "1px solid var(--border)", paddingTop: 12, marginTop: 12 }}>
            <strong>AI suggestion {index + 1} — check before accepting</strong>
            <p style={{ color: "var(--text-secondary)", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
              {status === "accepted_by_caregiver" ? "Accepted and added to the care record"
                : status === "rejected_by_caregiver" ? "Dismissed"
                  : status === "corrected_pending_approval" || status === "corrected_by_caregiver"
                    ? "Correction saved — waiting for approval" : "Waiting for your review"}
            </p>
            {values.needsRewrite && !final ? (
              <p role="status" style={{ color: "var(--text-secondary)", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
                We could not show this suggestion clearly. Check the original note and correct it before adding it to your Care Record.
              </p>
            ) : null}
            <div style={{ marginBottom: 8 }}>
              <strong>What is this about?</strong>
              {editingIndex === index ? (
                <input
                  aria-label={`Suggested detail subject ${index + 1}`}
                  value={draft.subject}
                  disabled={busyIndex !== null}
                  onChange={(event) => setDrafts((current) => ({
                    ...current,
                    [index]: { ...draft, subject: event.target.value },
                  }))}
                  maxLength={160}
                  style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 4 }}
                />
              ) : <p>{draft.subject || "Not specified"}</p>}
            </div>
            <div style={{ marginBottom: 8 }}>
              <strong>SolenOS understood this as</strong>
              {editingIndex === index ? (
                <textarea
                  aria-label={`Suggested detail observation ${index + 1}`}
                  value={draft.observation}
                  disabled={busyIndex !== null}
                  onChange={(event) => setDrafts((current) => ({
                    ...current,
                    [index]: { ...draft, observation: event.target.value },
                  }))}
                  maxLength={500}
                  rows={3}
                  style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 4 }}
                />
              ) : <p>{draft.observation || "No details were provided."}</p>}
            </div>
            {candidate.source_quote ? (
              <blockquote style={{ margin: "8px 0", padding: "8px 12px", borderLeft: "3px solid var(--border)", color: "var(--text-secondary)", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
                <strong>Original words from your update</strong>
                <p style={{ margin: "4px 0 0" }}>{candidate.source_quote}</p>
              </blockquote>
            ) : (
              <p style={{ color: "var(--text-secondary)", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>The original quotation is not available in this review.</p>
            )}
            {!final ? (
              <>
                <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.45, margin: "10px 0" }}>
                  <input
                    type="checkbox"
                    checked={understandingConfirmed[index] === true}
                    onChange={(event) => setUnderstandingConfirmed((current) => ({ ...current, [index]: event.target.checked }))}
                    style={{ marginTop: 2 }}
                  />
                  I reviewed the extracted wording and original quotation. I understand this is a suggested report, not a verified care fact.
                </label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {editingIndex === index ? (
                  <>
                    <button type="button" disabled={busyIndex !== null || understandingConfirmed[index] !== true || !draft.subject.trim() || !draft.observation.trim()} onClick={() => void review(index, "correct")}>
                      Save correction
                    </button>
                    <button
                      type="button"
                      disabled={busyIndex !== null}
                      onClick={() => {
                        setDrafts((current) => ({
                          ...current,
                          [index]: {
                            subject: values.subject,
                            observation: values.observation,
                          },
                        }));
                        setEditingIndex(null);
                      }}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" disabled={busyIndex !== null || values.needsRewrite || understandingConfirmed[index] !== true} onClick={() => void review(index, "accept")}>
                      Accept and add to care record
                    </button>
                    <button type="button" disabled={busyIndex !== null} onClick={() => setEditingIndex(index)}>
                      Correct
                    </button>
                    <button type="button" disabled={busyIndex !== null} onClick={() => void review(index, "reject")}>
                      Dismiss
                    </button>
                  </>
                )}
                </div>
              </>
            ) : null}
          </article>
        );
      })}
      {!sourceAttributionOnly && feedback ? <p role="status">{feedback}</p> : null}
    </section>
  );
}
