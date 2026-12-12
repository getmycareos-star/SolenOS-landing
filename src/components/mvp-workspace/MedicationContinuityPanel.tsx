"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { ensureAnonymousSession, getJSON, postJSON } from "@/api/client";

type MedicationEventReport = {
  title: string;
  occurred_at?: string | null;
  recorded_at?: string | null;
  event_time_precision?: string;
  event_time_kind?: "administered_at" | "scheduled_for" | "reported_event_time";
  entered_by?: string;
  medication_name?: string | null;
  reported_status?: string;
  reported_dose?: string | null;
  note?: string | null;
};

function medicationEventLabel(item: MedicationEventReport, fallback: string) {
  const details = [
    item.medication_name,
    item.reported_status?.replace(/_/g, " "),
    item.reported_dose ? `Dose: ${item.reported_dose}` : null,
    item.note,
  ].filter((value): value is string => Boolean(value && value.trim()));
  const precision = (item.event_time_precision || "").toLowerCase();
  const eventTimeKnown = ["exact", "datetime", "time", "minute", "day", "date", "month"].includes(precision);
  const eventDate = item.occurred_at && eventTimeKnown
    ? new Date(item.occurred_at)
    : item.recorded_at ? new Date(item.recorded_at) : null;
  const validDate = eventDate && !Number.isNaN(eventDate.getTime()) ? eventDate : null;
  const dateLabel = validDate
    ? item.occurred_at && eventTimeKnown
      ? `${item.event_time_kind === "scheduled_for" ? "Scheduled for" : item.event_time_kind === "administered_at" ? "Reported given at" : "When"}: ${["day", "date", "month"].includes(precision) ? validDate.toLocaleDateString() : validDate.toLocaleString()}`
      : `Recorded: ${validDate.toLocaleString()}`
    : null;
  return [
    details.join(" — ") || item.title || fallback,
    item.entered_by ? `Entered by ${item.entered_by}` : "Entered by a caregiver",
    dateLabel,
  ].filter(Boolean).join(" · ");
}

function medicationChangeLabel(value: string) {
  const labels: Record<string, string> = {
    discontinuation_reported: "The report says the medicine was stopped",
    restart_or_resumption_reported: "The report says the medicine was started again",
    temporary_hold_reported: "The report says the medicine was put on hold",
    medication_instruction_change_reported: "The report says the medicine instructions changed",
  };
  return labels[value] || "A medicine change was reported";
}

type MedicationIntelligence = {
  status?: string;
  medications?: Array<{
    medication_id: string;
    name: string | null;
    reported_status: string | null;
    reported_instructions: Record<string, string>;
    review_state: string;
    field_review_timestamp_sources?: Record<string, string>;
    assertion_sources?: Array<{
      assertion_id: string;
      field: string;
      asserted_value?: string;
      source_label: string;
      source_evidence_ids: string[];
      epistemic_state: string;
      assertion_status: string;
      observed_at?: string | null;
      recorded_at?: string | null;
      created_by_caregiver_id?: string | null;
    }>;
    conflict_count: number;
  }>;
  possible_duplicate_medication_records?: Array<{
    name: string;
    medication_ids: string[];
    strengths: Array<string | null>;
    doses: Array<string | null>;
    reason: string;
    requires_confirmation: true;
  }>;
  discrepancies?: Array<{
    medication_id: string;
    field: string;
    reported_values: string[];
    reason: string;
  }>;
  information_gaps?: Array<{
    medication_id: string;
    field: string;
    reason: string;
  }>;
  reported_given_doses?: Array<MedicationEventReport>;
  reported_missed_or_not_taken_doses?: Array<MedicationEventReport>;
  reported_withheld_doses?: Array<MedicationEventReport>;
  reported_refusals?: Array<MedicationEventReport>;
  reported_uncertain_administration?: Array<MedicationEventReport>;
  scheduled_doses_not_confirmed_as_given?: Array<MedicationEventReport>;
  reported_treatment_changes?: Array<MedicationEventReport & { requires_confirmation: true }>;
  reported_possible_side_effects?: Array<MedicationEventReport & { causation_established: false }>;
  reported_availability_issues?: Array<MedicationEventReport>;
  unresolved_treatment_questions?: Array<{
    question_id: string;
    subject_type?: string;
    subject_id: string;
    reported_medication_name?: string | null;
    required_fields?: string[];
    question: string;
    intended_answerer_label?: string | null;
    priority?: string;
    asked_at?: string | null;
    status: string;
    reported_change_kinds?: string[];
    source_fields?: string[];
  }>;
  source_coverage?: {
    assertions_may_be_truncated?: boolean;
    events_may_be_truncated?: boolean;
    appointment_workspaces_may_be_truncated?: boolean;
    appointment_records_may_be_truncated?: boolean;
    appointment_workspace_revisions_may_be_truncated?: boolean;
  };
  question_coverage?: {
    may_be_truncated?: boolean;
  };
  appointment_medication_context?: {
    records?: Array<{
      source_record_id: string;
      source_type: string;
      appointment_id?: string | null;
      revision_id?: string | null;
      revision_number?: number | null;
      status?: string;
      version_number?: number | null;
      updated_at?: string | null;
      reported_by_caregiver_id?: string | null;
      entered_by?: string;
      fields: Array<{ field: string; reported_text: string }>;
      source_evidence_ids?: string[];
      linked_medication_assertions?: Array<{
        assertion_id: string;
        medication_id: string;
        field: string;
        reported_value: string;
        assertion_status: string;
        epistemic_state: string;
        source_label: string;
        matched_evidence_ids: string[];
        current_instruction_authority: false;
      }>;
      interpretation_limit: string;
      current_instruction_authority: false;
    }>;
    source_coverage?: {
      records_may_be_truncated?: boolean;
    };
  };
  limitations?: string[];
};

const FIELD_LABELS: Record<string, string> = {
  dose: "Dose",
  strength: "Strength",
  formulation: "Form",
  route: "How it is taken",
  frequency: "How often",
  schedule: "Usual times",
  prescriber: "Who prescribed it",
  effective_from: "Start date",
  effective_to: "End date",
  pharmacy: "Pharmacy",
  medication_name: "Medicine name",
  medication_status: "Medicine status",
};

export function MedicationContinuityPanel() {
  const [data, setData] = useState<MedicationIntelligence | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, {
    confirmed_status: string;
    confirmation_source: "prescriber" | "pharmacist";
    confirmation_details: string;
    confirmed_instructions: Record<string, string>;
  }>>({});
  const [reviewingMedicationId, setReviewingMedicationId] = useState<string | null>(null);
  const [reviewSuccess, setReviewSuccess] = useState("");
  const [selectedMedicationLinks, setSelectedMedicationLinks] = useState<Record<string, string>>({});
  const [linkingReportId, setLinkingReportId] = useState<string | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      await ensureAnonymousSession();
      const result = await getJSON("/care-continuity/medications/intelligence") as MedicationIntelligence;
      setData(result);
    } catch {
      setError("Medicine information could not be loaded just now. Your saved care information has not been changed.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const refresh = () => { void load(true); };
    window.addEventListener("careRecordUpdated", refresh);
    window.addEventListener("personIdChanged", refresh);
    return () => {
      window.removeEventListener("careRecordUpdated", refresh);
      window.removeEventListener("personIdChanged", refresh);
    };
  }, [load]);

  const medications = data?.medications || [];
  const discrepancies = data?.discrepancies || [];
  const possibleDuplicates = data?.possible_duplicate_medication_records || [];
  const gaps = data?.information_gaps || [];
  const given = data?.reported_given_doses || [];
  const missed = data?.reported_missed_or_not_taken_doses || [];
  const withheld = data?.reported_withheld_doses || [];
  const refusals = data?.reported_refusals || [];
  const uncertainAdministration = data?.reported_uncertain_administration || [];
  const scheduledDoses = data?.scheduled_doses_not_confirmed_as_given || [];
  const treatmentChanges = data?.reported_treatment_changes || [];
  const sideEffects = data?.reported_possible_side_effects || [];
  const availability = data?.reported_availability_issues || [];
  const treatmentQuestions = data?.unresolved_treatment_questions || [];
  const unmatchedMedicationQuestions = treatmentQuestions.filter((entry) => entry.subject_type === "medication_report");
  const appointmentMedicationContext = data?.appointment_medication_context?.records || [];
  const partial = Boolean(data?.source_coverage?.assertions_may_be_truncated || data?.source_coverage?.events_may_be_truncated || data?.source_coverage?.appointment_workspaces_may_be_truncated || data?.source_coverage?.appointment_records_may_be_truncated || data?.source_coverage?.appointment_workspace_revisions_may_be_truncated || data?.appointment_medication_context?.source_coverage?.records_may_be_truncated || data?.question_coverage?.may_be_truncated);

  const updateReviewDraft = (
    draftKey: string,
    defaults: { confirmed_status: string; confirmation_source: "prescriber" | "pharmacist"; confirmation_details: string },
    patch: Partial<{ confirmed_status: string; confirmation_source: "prescriber" | "pharmacist"; confirmation_details: string; confirmed_instructions: Record<string, string> }>,
  ) => {
    setReviewDrafts((current) => ({
      ...current,
      [draftKey]: {
        ...defaults,
        ...current[draftKey],
        ...patch,
      },
    }));
  };

  const linkUnmatchedMedicationReport = async (questionId: string) => {
    const medicationId = selectedMedicationLinks[questionId];
    if (!medicationId) {
      setError("Choose the medication record this report belongs to.");
      return;
    }
    setLinkingReportId(questionId);
    setError("");
    setReviewSuccess("");
    try {
      await ensureAnonymousSession();
      await postJSON(
        `/care-continuity/medication-reports/${encodeURIComponent(questionId)}/link`,
        { medication_id: medicationId },
      );
      setReviewSuccess("The report is linked to the medicine record you chose. The reported change still needs to be checked with a doctor or pharmacist.");
      setSelectedMedicationLinks((current) => {
        const next = { ...current };
        delete next[questionId];
        return next;
      });
      await load(true);
    } catch {
      setError("The report was not linked. The existing care record has not been changed. Refresh and try again.");
    } finally {
      setLinkingReportId(null);
    }
  };

  const confirmMedicationChange = async (
    medicationId: string,
    questionId: string,
    draftKey: string,
    defaults: { confirmed_status: string; confirmation_source: "prescriber" | "pharmacist"; confirmation_details: string; confirmed_instructions: Record<string, string> },
    requiredFields: string[],
    requiresStatusConfirmation: boolean,
  ) => {
    const draft = reviewDrafts[draftKey] || defaults;
    if (requiresStatusConfirmation && !draft.confirmed_status) {
      setError("Choose the medicine status the doctor or pharmacist confirmed.");
      return;
    }
    if (draft.confirmation_details.trim().length < 8) {
      setError("Add a short note about what the doctor or pharmacist confirmed.");
      return;
    }
    const missingFields = requiredFields.filter((field) => !draft.confirmed_instructions?.[field]?.trim());
    if (!requiresStatusConfirmation && requiredFields.length === 0 && !Object.values(draft.confirmed_instructions || {}).some((value) => value.trim())) {
      setError("Choose the medicine instruction the doctor or pharmacist confirmed.");
      return;
    }
    if (missingFields.length > 0) {
      setError("Enter the confirmed " + missingFields.join(", ") + " before saving this medication change.");
      return;
    }
    const reviewKey = medicationId + ":" + questionId;
    setReviewingMedicationId(reviewKey);
    setReviewSuccess("");
    setError("");
    try {
      await ensureAnonymousSession();
      await postJSON(
        `/care-continuity/medications/${encodeURIComponent(medicationId)}/${requiresStatusConfirmation ? (requiredFields.length > 0 ? "change-questions" : "status-questions") : "instruction-questions"}/${encodeURIComponent(questionId)}/review`,
        {
          ...(requiresStatusConfirmation ? { confirmed_status: draft.confirmed_status } : {}),
          confirmation_source: draft.confirmation_source,
          confirmation_details: draft.confirmation_details.trim(),
          confirmed_instructions: Object.fromEntries(
            Object.entries(draft.confirmed_instructions || {}).filter(([, value]) => value.trim()),
          ),
        },
      );
      setReviewSuccess("Your update was saved. It records what you said the doctor or pharmacist confirmed. SolenOS has not checked the prescription itself.");
      setReviewDrafts((current) => {
        const next = { ...current };
        delete next[draftKey];
        return next;
      });
      await load(true);
    } catch {
      setError("The medication change was not saved. The previous care record remains unchanged. Try again.");
    } finally {
      setReviewingMedicationId(null);
    }
  };

  return (
    <section className="lcr-current-fact medication-continuity-panel" aria-labelledby="medication-continuity-heading">
      <header className="medication-continuity-panel__header">
        <div>
          <p className="lcr-eyebrow">MEDICINES AND TREATMENT</p>
          <h2 id="medication-continuity-heading">Medicine information</h2>
          <p>See what has been recorded, what does not match and what still needs checking.</p>
        </div>
        <button type="button" onClick={() => void load(true)} disabled={loading || refreshing} aria-label="Refresh medication information">
          <RefreshCw size={16} aria-hidden="true" /> {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      {loading && <p role="status">Loading medication information…</p>}
      {error && <p role="alert">{error}</p>}
      {reviewSuccess && <p role="status">{reviewSuccess}</p>}

      {!loading && !error && data && (
        <>
          {partial && <p role="status">This is a partial view. Some older information may not be shown.</p>}
          {medications.length === 0 ? (
            <p>No current medication record is established yet. This does not mean the person takes no medication.</p>
          ) : (
            <div className="medication-continuity-panel__list">
              {medications.map((item) => (
                <article key={item.medication_id} className="medication-continuity-panel__item">
                  <h3>{item.name || "Medicine name not recorded"}</h3>
                  <p>{item.reported_status ? `Status reported: ${item.reported_status.replace(/_/g, " ")}` : "We still need to check whether this medicine is being taken"}</p>
                  <p>{item.review_state === "caregiver_reviewed_report" ? "Checked by a caregiver" : item.review_state === "caregiver_review_expired_needs_confirmation" ? "This information is overdue for review" : item.review_state === "conflicting_instructions_need_confirmation" ? "The saved instructions are different" : "Includes information awaiting review"}</p>
                  {Object.values(item.field_review_timestamp_sources || {}).some((source) => source === "recorded_at_fallback" || source === "observed_at_fallback") && (
                    <small>For some details, the separate review date is not available. Timing is based on when the information was recorded or observed.</small>
                  )}
                  {Object.entries(item.reported_instructions || {}).map(([field, value]) => (
                    <p key={field}><strong>{FIELD_LABELS[field] || field}:</strong> {value}</p>
                  ))}
                  {item.conflict_count > 0 && <p role="status">The saved instructions do not match. Please check the current instructions with the doctor or pharmacist.</p>}
                  {(() => {
                    const questions = treatmentQuestions.filter((entry) => entry.subject_id === item.medication_id);
                    if (questions.length === 0) return null;
                    return (
                      <>
                        {questions.map((question) => {
                    const draftKey = item.medication_id + ":" + question.question_id;
                    const draft = reviewDrafts[draftKey] || {
                      // Never preselect a medication status. The caregiver
                      // must explicitly choose it when the reported change is a status change.
                      confirmed_status: "",
                      confirmation_source: "prescriber" as const,
                      confirmation_details: "",
                      confirmed_instructions: {},
                    };
                    const reportedChangeKinds = question.reported_change_kinds || [];
                    const hasInstructionChange = reportedChangeKinds.includes("medication_instruction_change_reported") || (question.required_fields || []).length > 0;
                    const requiresStatusConfirmation = reportedChangeKinds.some((kind) => kind !== "medication_instruction_change_reported") || !hasInstructionChange;
                    const instructionLabels: Record<string, string> = {
                      dose: "New dose",
                      strength: "New strength",
                      formulation: "New form",
                      route: "How it is taken",
                      frequency: "How often",
                      schedule: "Usual times",
                      prescriber: "Who prescribed it",
                      effective_from: "Start date",
                      effective_to: "End date",
                      pharmacy: "Pharmacy",
                    };
                    const genericInstructionField = Object.keys(draft.confirmed_instructions || {})[0] || "";
                    const genericInstructionValue = genericInstructionField ? draft.confirmed_instructions[genericInstructionField] || "" : "";
                    return (
                      <details key={question.question_id} className="medication-continuity-panel__section">
                        <summary>Check this medicine change</summary>
                        <p>{question.question}</p>
                        <p>Reported change: {(question.reported_change_kinds || []).map(medicationChangeLabel).join("; ") || "not specified"}. Use this only after speaking with the doctor or pharmacist. Choose what they told you. This saves what you told us about that conversation. SolenOS has not checked the prescription itself.</p>
                        {(question.source_fields || []).length > 0 && (
                          <small>Information being checked: {(question.source_fields || []).map((field) => FIELD_LABELS[field] || field.replace(/_/g, " ")).join(", ")}.</small>
                        )}
                        {requiresStatusConfirmation && (
                          <label>
                            Medicine status the doctor or pharmacist confirmed
                            <select
                              value={draft.confirmed_status}
                              onChange={(event) => updateReviewDraft(draftKey, draft, { confirmed_status: event.target.value })}
                            >
                              <option value="" disabled>Choose what they confirmed</option>
                              <option value="active">Currently being taken</option>
                              <option value="discontinued">Discontinued</option>
                              <option value="stopped">Stopped</option>
                              <option value="held">Temporarily held</option>
                              <option value="paused">Paused</option>
                            </select>
                          </label>
                        )}
                        <label>
                          Who confirmed this?
                          <select
                            value={draft.confirmation_source}
                            onChange={(event) => updateReviewDraft(draftKey, draft, { confirmation_source: event.target.value as "prescriber" | "pharmacist" })}
                          >
                            <option value="prescriber">Who prescribed it</option>
                            <option value="pharmacist">Pharmacist</option>
                          </select>
                        </label>
                        {!requiresStatusConfirmation && (question.required_fields || []).length === 0 && (
                          <>
                            <label>
                              Which medicine instruction did they confirm?
                              <select
                                value={genericInstructionField}
                                onChange={(event) => updateReviewDraft(draftKey, draft, {
                                  confirmed_instructions: event.target.value
                                    ? { [event.target.value]: "" }
                                    : {},
                                })}
                              >
                                <option value="">Choose an instruction</option>
                                {Object.entries(instructionLabels).map(([field, label]) => (
                                  <option key={field} value={field}>{label}</option>
                                ))}
                              </select>
                            </label>
                            {genericInstructionField && (
                              <label>
                                {instructionLabels[genericInstructionField]} confirmed
                                <textarea
                                  value={genericInstructionValue}
                                  onChange={(event) => updateReviewDraft(draftKey, draft, {
                                    confirmed_instructions: { [genericInstructionField]: event.target.value },
                                  })}
                                  rows={2}
                                  maxLength={240}
                                  placeholder="Enter the exact instruction confirmed."
                                />
                              </label>
                            )}
                          </>
                        )}
                        {(question.required_fields || []).filter((field) => instructionLabels[field]).map((field) => (
                          <label key={field}>
                            {instructionLabels[field]} (required)
                            <textarea
                              value={draft.confirmed_instructions?.[field] || ""}
                              onChange={(event) => updateReviewDraft(draftKey, draft, {
                                confirmed_instructions: {
                                  ...(draft.confirmed_instructions || {}),
                                  [field]: event.target.value,
                                },
                              })}
                              rows={2}
                              maxLength={240}
                              placeholder={`Enter the exact ${instructionLabels[field].toLowerCase()} confirmed.`}
                            />
                          </label>
                        ))}
                        <label>
                          What did they confirm?
                          <textarea
                            value={draft.confirmation_details}
                            onChange={(event) => updateReviewDraft(draftKey, draft, { confirmation_details: event.target.value })}
                            rows={3}
                            maxLength={1000}
                            placeholder="Add a short note about what they confirmed."
                          />
                        </label>
                        <button
                          type="button"
                          disabled={reviewingMedicationId === draftKey}
                          onClick={() => void confirmMedicationChange(item.medication_id, question.question_id, draftKey, draft, question.required_fields || [], requiresStatusConfirmation)}
                        >
                          {reviewingMedicationId === draftKey ? "Saving…" : "Save confirmed information"}
                        </button>
                      </details>
                          );
                        })}
                      </>
                    );
                  })()}
                  {(item.assertion_sources || []).length > 0 && (
                    <details>
                      <summary>Where this information came from</summary>
                      {(item.assertion_sources || []).slice(0, 12).map((source) => (
                        <p key={source.assertion_id}>
                          <strong>{FIELD_LABELS[source.field] || source.field}:</strong> {source.source_label}
                          {" · "}{source.epistemic_state.replace(/_/g, " ")}
                          {source.observed_at ? " · Reported for " + new Date(source.observed_at).toLocaleDateString() : ""}
                          {source.recorded_at ? " · Saved " + new Date(source.recorded_at).toLocaleDateString() : ""}
                        </p>
                      ))}
                    </details>
                  )}
                  <small>A caregiver has checked this information. A doctor or pharmacist has not independently confirmed it.</small>
                </article>
              ))}
            </div>
          )}

          {unmatchedMedicationQuestions.length > 0 && (
            <section className="medication-continuity-panel__section" aria-labelledby="unmatched-medication-reports-heading">
              <h3 id="unmatched-medication-reports-heading">Medicine changes not linked to a medicine record</h3>
              <p>These reports have not been matched to a saved medicine. Choose a record only when the medicine name is an exact match.</p>
              {unmatchedMedicationQuestions.map((question) => {
                const reportedName = question.reported_medication_name || "";
                const normalize = (value: string) => value.toLowerCase().trim().replace(/\s+/g, " ");
                const exactMatches = medications.filter((item) => reportedName && item.name && normalize(item.name) === normalize(reportedName));
                return (
                  <article key={question.question_id}>
                    <p><strong>{reportedName || "Medicine name not recorded"}</strong></p>
                    <p>{question.question}</p>
                    {(question.reported_change_kinds || []).length > 0 && (
                      <small>Reported change: {(question.reported_change_kinds || []).map(medicationChangeLabel).join("; ")}.</small>
                    )}
                    {exactMatches.length > 0 ? (
                      <>
                        <label>
                          Choose the matching medicine record
                          <select
                            value={selectedMedicationLinks[question.question_id] || ""}
                            onChange={(event) => setSelectedMedicationLinks((current) => ({ ...current, [question.question_id]: event.target.value }))}
                          >
                            <option value="">Choose a record</option>
                            {exactMatches.map((item) => (
                              <option key={item.medication_id} value={item.medication_id}>
                                {(item.name || "Medicine") + " — " + (item.reported_status || "status not recorded").replace(/_/g, " ")}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          disabled={!selectedMedicationLinks[question.question_id] || linkingReportId === question.question_id}
                          onClick={() => void linkUnmatchedMedicationReport(question.question_id)}
                        >
                          {linkingReportId === question.question_id ? "Linking…" : "Link this report"}
                        </button>
                      </>
                    ) : (
                      <p>No exact medicine-name match is saved. Add the medicine to the medication record first. Do not choose a similar name.</p>
                    )}
                  </article>
                );
              })}
            </section>
          )}

          {possibleDuplicates.length > 0 && (
            <div className="medication-continuity-panel__section">
              <h3>More than one record for the same medicine</h3>
              {possibleDuplicates.map((item, index) => (
                <p key={item.medication_ids.join("-") + index}>
                  <strong>{item.name}</strong>
                  {item.strengths.some(Boolean) ? ` · strengths: ${item.strengths.filter(Boolean).join(" / ")}` : ""}
                  {item.doses.some(Boolean) ? ` · prescribed doses: ${item.doses.filter(Boolean).join(" / ")}` : ""}
                  . These may be separate prescriptions or duplicate entries. Confirm before combining, changing or removing any record.
                </p>
              ))}
            </div>
          )}

          {discrepancies.length > 0 && (
            <div className="medication-continuity-panel__section" aria-labelledby="medication-conflicts-heading">
              <h3 id="medication-conflicts-heading">Instructions that are different</h3>
              {discrepancies.map((item, index) => (
                <p key={item.medication_id + item.field + index}>
                  <strong>{FIELD_LABELS[item.field] || item.field}:</strong> {item.reported_values.join(" / ")}. Please confirm which instruction is current with the doctor or pharmacist.
                </p>
              ))}
            </div>
          )}

          {gaps.length > 0 && (
            <details className="medication-continuity-panel__section">
              <summary>Information not recorded ({gaps.length})</summary>
              <ul>
                {gaps.slice(0, 12).map((item, index) => (
                  <li key={item.medication_id + item.field + index}>{FIELD_LABELS[item.field] || item.field} has not been recorded for a medicine.</li>
                ))}
              </ul>
              <p>These details may exist outside SolenOS. Missing information does not mean an instruction was never given.</p>
            </details>
          )}

          {given.length > 0 && (
            <div className="medication-continuity-panel__section">
              <h3>Doses reported as given</h3>
              {given.slice(0, 8).map((item, index) => <p key={index}>{medicationEventLabel(item, "A dose was reported as given.")}</p>)}
            </div>
          )}

          {missed.length > 0 && (
            <div className="medication-continuity-panel__section">
              <h3>Doses reported as not taken</h3>
              {missed.slice(0, 5).map((item, index) => <p key={index}>{medicationEventLabel(item, "A dose was reported as not taken or given.")}</p>)}
            </div>
          )}

          {withheld.length > 0 && (
            <div className="medication-continuity-panel__section">
              <h3>Doses not given on purpose</h3>
              {withheld.slice(0, 5).map((item, index) => <p key={index}>{medicationEventLabel(item, "A dose was reported as withheld.")} This is recorded separately from a missed dose.</p>)}
            </div>
          )}

          {refusals.length > 0 && (
            <div className="medication-continuity-panel__section">
              <h3>Doses the person did not want to take</h3>
              {refusals.slice(0, 5).map((item, index) => <p key={index}>{medicationEventLabel(item, "A dose was reported as refused.")}</p>)}
            </div>
          )}

          {uncertainAdministration.length > 0 && (
            <div className="medication-continuity-panel__section">
              <h3>Not sure whether the dose was taken</h3>
              {uncertainAdministration.slice(0, 5).map((item, index) => <p key={index}>{medicationEventLabel(item, "The caregiver was unsure whether a dose was given.")}</p>)}
            </div>
          )}

          {scheduledDoses.length > 0 && (
            <div className="medication-continuity-panel__section">
              <h3>Planned doses (not confirmed as taken)</h3>
              {scheduledDoses.slice(0, 5).map((item, index) => <p key={index}>{medicationEventLabel(item, "A dose was scheduled.")} A planned dose is not evidence that it was administered.</p>)}
            </div>
          )}

          {treatmentChanges.length > 0 && (
            <div className="medication-continuity-panel__section">
              <h3>Reported changes to treatment</h3>
              {treatmentChanges.slice(0, 5).map((item, index) => <p key={index}>{medicationEventLabel(item, "A treatment change was reported.")} Please check the current instructions with the doctor or pharmacist.</p>)}
            </div>
          )}

          {sideEffects.length > 0 && (
            <div className="medication-continuity-panel__section">
              <h3>Possible side effects reported</h3>
              {sideEffects.slice(0, 5).map((item, index) => <p key={index}>{medicationEventLabel(item, "A possible side effect was reported.")} A connection to a medicine has not been established.</p>)}
            </div>
          )}

          {availability.length > 0 && (
            <div className="medication-continuity-panel__section">
              <h3>Problems getting this medicine</h3>
              {availability.slice(0, 5).map((item, index) => <p key={index}>{medicationEventLabel(item, "A medicine supply concern was reported.")}</p>)}
            </div>
          )}

          {appointmentMedicationContext.length > 0 && (
            <div className="medication-continuity-panel__section">
              <h3>Medicine notes from appointments</h3>
              {appointmentMedicationContext.slice(0, 12).map((record) => (
                <article key={record.source_type + ":" + (record.revision_id || record.source_record_id)}>
                  {record.fields.map((field, index) => (
                    <p key={field.field + index}>
                      <strong>{field.field === "medicationReconciliation" ? "Medicine information" : field.field === "medicationQuestions" || field.field === "medication_questions" ? "Question to confirm" : field.field === "preparation_notes" ? "Appointment preparation note" : field.field === "clinicianFindings" ? "What was recorded about the visit" : field.field === "changes" ? "Reported change" : field.field === "instructions" ? "Recorded instructions" : field.field === "decisions" ? "Recorded decision" : "Unanswered question"}:</strong> {field.reported_text}
                    </p>
                  ))}
                  <small>{record.source_type === "historical_appointment_workspace_revision" ? "Earlier saved appointment note" : record.source_type === "appointment_record" ? "Appointment record" : "Appointment workspace"}. {record.updated_at ? "Updated " + new Date(record.updated_at).toLocaleDateString() : "Date not recorded"}. Added by {record.entered_by || "a caregiver"}. These notes are not confirmed current medication instructions.</small>
                  {(record.source_evidence_ids || []).length > 0 && (record.linked_medication_assertions || []).length === 0 && (
                    <p>No matching medication details are linked in this view yet. This does not mean the document contains no medication instructions.</p>
                  )}
                  {(record.linked_medication_assertions || []).length > 0 && (
                    <details>
                      <summary>Related medicine information from the same document</summary>
                      {(record.linked_medication_assertions || []).slice(0, 6).map((link) => (
                        <p key={link.assertion_id}>
                          {FIELD_LABELS[link.field] || "Medicine information"}: {link.reported_value}. Source: {link.source_label}. Status: {link.assertion_status.replace(/_/g, " ")}.
                        </p>
                      ))}
                      <small>These links come from shared document evidence. They do not confirm that the instructions are current or correct.</small>
                    </details>
                  )}
                </article>
              ))}
            </div>
          )}

          {treatmentQuestions.length > 0 && (
            <div className="medication-continuity-panel__section">
              <h3>Medication questions still to confirm</h3>
              {treatmentQuestions.slice(0, 8).map((item) => (
                <article key={item.question_id}>
                  <p>{item.question}</p>
                  <small>{item.intended_answerer_label || "Doctor or pharmacist"}</small>
                </article>
              ))}
            </div>
          )}

          <p className="medication-continuity-panel__safety">
            SolenOS does not change prescriptions or recommend dose changes. Do not change or skip a medicine based on this summary. Confirm unclear instructions with the doctor or pharmacist. Seek urgent medical help for sudden or severe symptoms.
          </p>
          <p><Link href="/workspace/daily-care">Add or update medication information</Link></p>
        </>
      )}
    </section>
  );
}
