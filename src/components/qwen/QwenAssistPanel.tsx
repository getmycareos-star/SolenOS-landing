"use client";

import { caregiverFieldLabel, caregiverSourceText, caregiverSafeAssistantText, caregiverSafeGeneratedText } from "@/lib/caregiver-language";
import { useEffect, useState } from "react";
import { ensureAnonymousSession, getJSON, postJSON } from "@/api/client";
import { LivingArchiveMark } from "@/components/brand";

export type QwenWorkflow =
  | "daily_capture" | "add_record" | "document" | "living_care_record"
  | "care_history_search" | "care_situation_change" | "delta_engine"
  | "evidence_provenance" | "uncertainty_contradictions" | "returning_caregiver"
  | "appointment" | "after_appointment" | "handoff" | "professional_summary"
  | "open_loops" | "two_week_review" | "decision_outcome" | "medication_day"
  | "reminders_notifications" | "care_coordination" | "companion"
  | "caregiver_feedback" | "sharing_export" | "roles_access" | "account_recovery"
  | "settings_security" | "record_lifecycle" | "offline_sync" | "ai_reliability"
  | "audit_review" | "care_transition" | "incident_follow_through"
  | "emergency_readiness" | "care_coverage_gap" | "care_instruction_change_tracker"
  | "critical_information_completeness" | "personal_preferences_distress_context"
  | "caregiver_strain_support" | "document_validity_renewal";

type QwenClaimSource = {
  record_type?: string;
  record_id?: string;
  label?: string;
  occurred_at?: string | null;
  recorded_at?: string | null;
  entered_by?: string | null;
  reported_by?: string | null;
  source_excerpt?: string | null;
  source_state_label?: string | null;
  related_evidence?: Array<{
    label?: string;
    reported_by?: string | null;
    entered_by?: string | null;
    recorded_at?: string | null;
    source_excerpt?: string | null;
    source_independence_status?: string | null;
    exact_wording_duplicate_count?: number;
    observations?: Array<{
      label?: string;
      attribute?: string;
      value?: string | null;
      occurred_at?: string | null;
      recorded_at?: string | null;
      reported_by?: string | null;
      source_excerpt?: string | null;
    }>;
  }>;
};
type QwenClaimProvenance = {
  coverage?: string;
  unmatched_statement_count?: number;
  claims?: Array<{
    claim_id: string;
    text: string;
    support_status: string;
    validation_basis?: string;
    aggregate?: { topic?: string; window_label?: string; count?: number; candidate_count?: number } | null;
    aggregate_review?: { status?: string; count?: number | null; interpretation_limit?: string } | null;
    source_references: QwenClaimSource[];
  }>;
};
type QwenBackgroundJobResult = {
  job_id: string;
  status: string;
  workflow?: QwenWorkflow | null;
  reply: string | null;
  error?: string | null;
  source_event_ids: string[];
  source_evidence_ids: string[];
  source_document_analysis_ids: string[];
  source_appointment_ids: string[];
  source_handoff_ids: string[];
  source_notification_ids: string[];
  source_freshness_assessment_ids: string[];
  claim_provenance?: QwenClaimProvenance | null;
  review_required: boolean;
  output_review_status?: string | null;
  review_history?: Array<{ decision: string; reviewed_at: string | null }>;
  output_id?: string | null;
  created_at?: string | null;
  written_to_lcr: false;
  persistence: "read_only_assistance";
};

type QwenLcrProposal = {
  id: string;
  status: string;
  proposed_change: { asserted_value?: string; workflow?: string };
};

type Props = {
  defaultWorkflow?: QwenWorkflow;
  contextText?: string;
  evidenceIds?: string[];
  appointmentId?: string | null;
  title?: string;
  description?: string;
  compact?: boolean;
};

/**
 * Sends the caregiver's request to a durable background queue. The backend
 * classifies the workflow internally; caregivers never select or see workflow
 * IDs. Qwen suggestions are read-only and never write to the LCR.
 */
export default function QwenAssistPanel({
  defaultWorkflow,
  contextText = "",
  evidenceIds = [],
  appointmentId = null,
  title = "Help with your care information",
  description = "Get help understanding or organizing the information here. Suggestions are not added to your Care Record unless you choose to save and approve them.",
  compact = false,
}: Props) {
  const [question, setQuestion] = useState("");
  const [reply, setReply] = useState<QwenBackgroundJobResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [proposal, setProposal] = useState<QwenLcrProposal | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewMessage, setReviewMessage] = useState<string | null>(null);
  const [pastTwoWeekReviews, setPastTwoWeekReviews] = useState<QwenBackgroundJobResult[]>([]);
  const [pastReviewsLoading, setPastReviewsLoading] = useState(true);
  const [pastReviewsError, setPastReviewsError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await ensureAnonymousSession();
        const response = await getJSON("/assistant/reviews/two-week?limit=10") as { items?: QwenBackgroundJobResult[] };
        if (active) setPastTwoWeekReviews(Array.isArray(response.items) ? response.items : []);
      } catch {
        if (active) setPastReviewsError("Past two-week reviews could not be loaded.");
      } finally {
        if (active) setPastReviewsLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  async function askQwen() {
    const requestText = question.trim();
    if (!requestText) {
      setError("Enter a question or describe what you need help with.");
      return;
    }
    setLoading(true);
    setError(null);
    setReply(null);
    setProposal(null);
    setReviewMessage(null);
    try {
      await ensureAnonymousSession();
      const boundedContext = contextText.trim().slice(0, 3_000);
      const taskText = defaultWorkflow === "document"
        ? "Explain the document text and answer only from uploaded document evidence. Caregiver request: " + requestText
        : requestText;
      const created = (await postJSON("/assistant/jobs", {
        task_text: taskText.slice(0, 1_800),
        context_text: boundedContext,
        evidence_ids: [...new Set(evidenceIds)].slice(0, 10),
        ...(appointmentId ? { appointment_id: appointmentId } : {}),
      })) as { job_id: string; status: string };

      if (!created?.job_id || !["queued", "processing"].includes(created.status)) {
        throw new Error("The request could not be queued.");
      }

      // The backend classifies the task and runs Qwen in its durable worker.
      // Poll the job resource; never fall back to a canned or guessed response.
      let completed: QwenBackgroundJobResult | null = null;
      // Cold model starts and document-heavy jobs can take longer than a
      // short request timeout. Keep polling the durable job for up to 12
      // minutes; timing out here never cancels or overwrites the saved record.
      const maxPolls = 360;
      for (let attempt = 0; attempt < maxPolls; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        const status = (await getJSON("/assistant/jobs/" + encodeURIComponent(created.job_id))) as QwenBackgroundJobResult;
        if (status.status === "completed") {
          if (
            status.written_to_lcr !== false ||
            status.persistence !== "read_only_assistance" ||
            status.review_required !== true ||
            typeof status.reply !== "string" ||
            !status.reply.trim() ||
            !Array.isArray(status.source_event_ids) ||
            !Array.isArray(status.source_evidence_ids) ||
            !Array.isArray(status.source_document_analysis_ids) ||
            !Array.isArray(status.source_appointment_ids) ||
            !Array.isArray(status.source_handoff_ids) ||
            !Array.isArray(status.source_notification_ids) ||
            !Array.isArray(status.source_freshness_assessment_ids) ||
            !status.claim_provenance ||
            !Array.isArray(status.claim_provenance.claims) ||
            status.claim_provenance.claims.some((claim) =>
              typeof claim?.text !== "string" ||
              typeof claim?.support_status !== "string" ||
              !Array.isArray(claim?.source_references)
            )
          ) {
            throw new Error("The completed response failed safety checks.");
          }
          completed = status;
          break;
        }
        if (status.status === "failed") {
          throw new Error(status.error || "The background request failed.");
        }
      }
      if (!completed) {
        throw new Error("The request is taking longer than expected. You can try again shortly.");
      }
      setReply(completed);
    } catch {
      setError("We couldn’t complete that request. Your information has not been changed. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section
      aria-label={title}
      className="qwen-assist-panel"
      style={{
        border: "1px solid var(--theme-panel-border)",
        borderRadius: "12px",
        padding: compact ? "12px" : "16px",
        background: "var(--theme-panel-bg)",
        margin: "16px 0",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
        <div>
          <h2 style={{ fontSize: "15px", fontWeight: 650, margin: 0 }}>{title}</h2>
          <p style={{ color: "var(--theme-panel-muted)", fontSize: "12px", marginTop: "4px", lineHeight: 1.5 }}>
            {description}
          </p>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "10px", marginTop: "12px" }}>
        <label style={{ display: "grid", gap: "5px", fontSize: "12px", color: "var(--text-secondary)" }}>
          What would you like help with?
          <textarea
            value={question}
            onChange={(event) => { setQuestion(event.target.value); setError(null); }}
            rows={compact ? 2 : 3}
            maxLength={1800}
            placeholder="Ask a question about the information here…"
            style={{ width: "100%", boxSizing: "border-box", border: "2px solid var(--theme-panel-border)", borderRadius: "8px", padding: "10px", background: "var(--theme-field-bg)", color: "var(--theme-field-fg)", caretColor: "var(--theme-field-fg)", WebkitTextFillColor: "var(--theme-field-fg)", fontSize: "16px", resize: "vertical" }}
          />
        </label>
        <div>
          <button
            type="button"
            onClick={askQwen}
            disabled={loading || !question.trim()}
            style={{ border: "2px solid #8eae8a", borderRadius: "8px", padding: "10px 16px", minHeight: "44px", background: loading || !question.trim() ? "var(--theme-action-disabled-bg)" : "var(--theme-action-bg)", color: "var(--theme-action-fg)", fontSize: "14px", fontWeight: 750, opacity: 1, cursor: loading || !question.trim() ? "not-allowed" : "pointer" }}
          >
            {loading ? "Working…" : "Send"}
          </button>
        </div>
      </div>
      {loading && <div style={{ marginTop: 10 }}><LivingArchiveMark size="sm" label="Working on your request…" /></div>}

      {error && <p role="alert" style={{ color: "var(--theme-warning-fg)", background: "var(--theme-warning-bg)", border: "1px solid var(--theme-warning-border)", borderRadius: "8px", padding: "10px 12px", fontSize: "14px", lineHeight: 1.5, marginTop: "10px" }}>{error}</p>}
      {reply && (
        <div style={{ marginTop: "12px", border: "1px solid var(--border)", borderRadius: "9px", padding: "12px", background: "var(--bg)" }}>
          <p style={{ fontSize: "13px", lineHeight: 1.6, whiteSpace: "pre-wrap", margin: 0 }}>{caregiverSafeGeneratedText(reply.reply) || "This suggestion could not be shown in plain language."}</p>
          <div style={{ marginTop: "12px", display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {reply.workflow === "two_week_review" && reply.review_required && (
              <>
                <button
                  type="button"
                  disabled={reviewing}
                  onClick={async () => {
                    setReviewing(true);
                    setReviewMessage(null);
                    try {
                      const result = await postJSON("/assistant/jobs/" + encodeURIComponent(reply.job_id) + "/review", { decision: "reviewed" }) as { review_status?: string; review_required?: boolean; written_to_lcr?: boolean; review_history?: Array<{ decision: string; reviewed_at: string | null }> };
                      if (result.review_status !== "reviewed" || result.review_required !== false || result.written_to_lcr !== false) throw new Error("Review receipt not confirmed");
                      const updated = { ...reply, output_review_status: "reviewed", review_required: false, review_history: result.review_history ?? reply.review_history };
                      setReply(updated);
                      setPastTwoWeekReviews((items) => [updated, ...items.filter((item) => item.job_id !== reply.job_id)].slice(0, 10));
                      setReviewMessage("Review marked as read. Nothing was changed in the care record.");
                    } catch {
                      setReviewMessage("We couldn’t save that review decision. Please try again.");
                    } finally {
                      setReviewing(false);
                    }
                  }}
                  style={{ border: "1px solid var(--theme-panel-border)", borderRadius: "8px", padding: "9px 12px", minHeight: "40px", background: "var(--theme-action-bg)", color: "var(--theme-action-fg)", fontSize: "12px", fontWeight: 650, cursor: reviewing ? "wait" : "pointer" }}
                >Mark reviewed</button>
                <button
                  type="button"
                  disabled={reviewing}
                  onClick={async () => {
                    setReviewing(true);
                    setReviewMessage(null);
                    try {
                      const result = await postJSON("/assistant/jobs/" + encodeURIComponent(reply.job_id) + "/review", { decision: "needs_follow_up" }) as { review_status?: string; review_required?: boolean; written_to_lcr?: boolean; review_history?: Array<{ decision: string; reviewed_at: string | null }> };
                      if (result.review_status !== "needs_follow_up" || result.review_required !== false || result.written_to_lcr !== false) throw new Error("Review receipt not confirmed");
                      const updated = { ...reply, output_review_status: "needs_follow_up", review_required: false, review_history: result.review_history ?? reply.review_history };
                      setReply(updated);
                      setPastTwoWeekReviews((items) => [updated, ...items.filter((item) => item.job_id !== reply.job_id)].slice(0, 10));
                      setReviewMessage("Flagged for follow-up. No follow-up task has been created.");
                    } catch {
                      setReviewMessage("We couldn’t save that review decision. Please try again.");
                    } finally {
                      setReviewing(false);
                    }
                  }}
                  style={{ border: "1px solid var(--theme-panel-border)", borderRadius: "8px", padding: "9px 12px", minHeight: "40px", background: "transparent", color: "var(--text-primary)", fontSize: "12px", fontWeight: 600, cursor: reviewing ? "wait" : "pointer" }}
                >Flag for follow-up</button>
              </>
            )}
            {reply.workflow !== "two_week_review" && !proposal && (
              <button
                type="button"
                disabled={reviewing}
                onClick={async () => {
                  setReviewing(true);
                  setReviewMessage(null);
                  try {
                    const result = await postJSON("/assistant/jobs/" + encodeURIComponent(reply.job_id) + "/proposal", {}) as { proposal?: QwenLcrProposal };
                    if (!result?.proposal?.id || result.proposal.status !== "pending_authorization") throw new Error("Not reviewable");
                    setProposal(result.proposal);
                  } catch {
                    setReviewMessage("This suggestion cannot be added because we could not match it to the information you saved.");
                  } finally {
                    setReviewing(false);
                  }
                }}
                style={{ border: "1px solid var(--theme-panel-border)", borderRadius: "8px", padding: "9px 12px", minHeight: "40px", background: "var(--theme-action-bg)", color: "var(--theme-action-fg)", fontSize: "12px", fontWeight: 650, cursor: reviewing ? "wait" : "pointer" }}
              >
                {reviewing ? "Preparing review…" : "Review this suggestion"}
              </button>
            )}
            {proposal?.status === "pending_authorization" && (
              <>
                <button
                  type="button"
                  disabled={reviewing}
                  onClick={async () => {
                    setReviewing(true);
                    setReviewMessage(null);
                    try {
                      const result = await postJSON("/companion/care-updates/qwen/" + encodeURIComponent(proposal.id) + "/review", { decision: "accept" }) as { status?: string; written_to_lcr?: boolean };
                      if (result.status !== "accepted" || result.written_to_lcr !== true) throw new Error("Approval not confirmed");
                      setProposal({ ...proposal, status: "accepted" });
                      setReviewMessage("Added to your Care Record as a summary of the information you reviewed.");
                    } catch {
                      setReviewMessage("We couldn’t save the approved summary. Please check the care record before trying again.");
                    } finally {
                      setReviewing(false);
                    }
                  }}
                  style={{ border: "1px solid var(--theme-panel-border)", borderRadius: "8px", padding: "9px 12px", minHeight: "40px", background: "var(--theme-action-bg)", color: "var(--theme-action-fg)", fontSize: "12px", fontWeight: 650, cursor: reviewing ? "wait" : "pointer" }}
                >Approve and add to your Care Record</button>
                <button
                  type="button"
                  disabled={reviewing}
                  onClick={async () => {
                    setReviewing(true);
                    setReviewMessage(null);
                    try {
                      const result = await postJSON("/companion/care-updates/qwen/" + encodeURIComponent(proposal.id) + "/review", { decision: "reject" }) as { status?: string; written_to_lcr?: boolean };
                      if (result.status !== "rejected" || result.written_to_lcr !== false) throw new Error("Rejection not confirmed");
                      setProposal({ ...proposal, status: "rejected" });
                      setReviewMessage("Declined. Nothing was added to your Care Record.");
                    } catch {
                      setReviewMessage("We couldn’t record your decision. Please try again.");
                    } finally {
                      setReviewing(false);
                    }
                  }}
                  style={{ border: "1px solid var(--theme-panel-border)", borderRadius: "8px", padding: "9px 12px", minHeight: "40px", background: "transparent", color: "var(--text-primary)", fontSize: "12px", fontWeight: 600, cursor: reviewing ? "wait" : "pointer" }}
                >Decline</button>
              </>
            )}
          </div>
          {reviewMessage && <p role="status" style={{ fontSize: "12px", lineHeight: 1.5, margin: "8px 0 0", color: "var(--text-secondary)" }}>{reviewMessage}</p>}
          {reply.workflow === "two_week_review" && reply.review_required === false ? (
            <p style={{ fontSize: "11px", color: "var(--text-secondary)", marginTop: "10px" }}>
              {reply.output_review_status === "needs_follow_up" ? "Flagged for follow-up. This did not create a follow-up task or change the care record." : "Reviewed. This did not change the care record."}
            </p>
          ) : (
            <p style={{ fontSize: "11px", color: "var(--text-secondary)", marginTop: "10px" }}>
              Suggestion · Please review it. This does not change your care record.
            </p>
          )}
          {reply.claim_provenance?.claims && reply.claim_provenance.claims.length > 0 && (
            <div aria-label="What each statement is based on" style={{ marginTop: "12px", borderTop: "1px solid var(--border)", paddingTop: "10px", display: "grid", gap: "10px" }}>
              <p style={{ fontSize: "12px", fontWeight: 650, margin: 0 }}>What each statement is based on</p>
              {reply.claim_provenance.claims.map((claim) => (
                <section key={claim.claim_id} style={{ border: "1px solid var(--border)", borderRadius: "8px", padding: "9px", display: "grid", gap: "6px" }}>
                  <p style={{ fontSize: "12px", lineHeight: 1.5, margin: 0 }}>{caregiverSafeGeneratedText(claim.text) || "A possible care detail needs your review."}</p>
                  {claim.support_status === "matched_validated_aggregate" && (
                    <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: 0 }}>
                      Counted from {claim.aggregate?.count ?? claim.source_references.length} distinct saved care updates
                      {claim.aggregate?.window_label ? " during " + (caregiverSafeAssistantText(claim.aggregate?.window_label) || "the selected time period") : ""}.
                    </p>
                  )}
                  {claim.support_status === "aggregate_count_mismatch" && (
                    <p style={{ fontSize: "11px", color: "var(--theme-warning-fg)", margin: 0 }}>
                      The saved care updates do not support this number. The count check found {claim.aggregate_review?.count ?? "an unconfirmed number"} distinct updates in the requested time window.
                    </p>
                  )}
                  {claim.support_status === "aggregate_not_validated" && (
                    <p style={{ fontSize: "11px", color: "var(--theme-warning-fg)", margin: 0 }}>
                      {caregiverSafeGeneratedText(claim.aggregate_review?.interpretation_limit) || "This total could not be confirmed from the saved care updates. Check the reports before relying on a number."}
                    </p>
                  )}
                  {claim.support_status === "matched_saved_wording" && (
                    <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: 0 }}>This wording appears in the saved information below.</p>
                  )}
                  {claim.support_status === "matched_historical_only" && (
                    <p style={{ fontSize: "11px", color: "var(--theme-warning-fg)", margin: 0 }}>This wording appears only in an earlier or corrected record. It is not treated as current information.</p>
                  )}
                  {claim.support_status === "not_matched_to_saved_wording" && (
                    <p style={{ fontSize: "11px", color: "var(--theme-warning-fg)", margin: 0 }}>We could not match this statement to the wording in a saved record. Check it before relying on it.</p>
                  )}
                  {claim.source_references.map((source, index) => (
                    <div key={(source.record_type ?? "source") + "-" + (source.record_id ?? index)} style={{ borderTop: "1px solid var(--border)", paddingTop: "6px" }}>
                      <p style={{ fontSize: "11px", fontWeight: 600, margin: 0 }}>{caregiverSafeGeneratedText(source.label) || "Saved care information"}</p>
                      {source.occurred_at && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "3px 0 0" }}>When it happened: {new Date(source.occurred_at).toLocaleString()}</p>}
                      {source.recorded_at && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "3px 0 0" }}>When it was recorded: {new Date(source.recorded_at).toLocaleString()}</p>}
                      {source.reported_by && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "3px 0 0" }}>Reported by: {caregiverSafeAssistantText(source.reported_by) || "Not recorded"}</p>}
                      {source.entered_by && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "3px 0 0" }}>Recorded by: {caregiverSafeAssistantText(source.entered_by) || "Who added this was not recorded"}</p>}
                      {source.source_state_label && <p style={{ fontSize: "11px", color: "var(--theme-warning-fg)", margin: "3px 0 0" }}>{caregiverSafeGeneratedText(source.source_state_label) || "Status not available"}</p>}
                      {source.source_excerpt && <blockquote style={{ fontSize: "11px", lineHeight: 1.5, margin: "5px 0 0", paddingLeft: "8px", borderLeft: "2px solid var(--border)" }}>{caregiverSourceText(source.source_excerpt) || "The original wording could not be displayed."}</blockquote>}
                      {source.related_evidence?.map((evidence, evidenceIndex) => (
                        <div key={"linked-evidence-" + evidenceIndex} style={{ marginTop: "6px", padding: "7px", background: "var(--theme-panel-bg)", borderRadius: "6px" }}>
                          <p style={{ fontSize: "11px", fontWeight: 600, margin: 0 }}>Related {caregiverSafeGeneratedText(evidence.label) || "note or document"}</p>
                          {evidence.reported_by && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "3px 0 0" }}>Reported by: {caregiverSafeAssistantText(evidence.reported_by) || "Not recorded"}</p>}
                          {evidence.entered_by && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "3px 0 0" }}>Added by: {caregiverSafeAssistantText(evidence.entered_by) || "Who added this was not recorded"}</p>}
                          {evidence.source_independence_status === "independence_conflict" && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "3px 0 0" }}>Caregivers' reviews disagree about whether this came from a separate source. It is not being counted as independent until checked.</p>}
                          {evidence.source_independence_status === "shared_origin" && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "3px 0 0" }}>This note or document came from the same original as another saved item. It is not a separate report.</p>}
                          {evidence.source_independence_status === "independent" && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "3px 0 0" }}>A caregiver marked this as a separate report.</p>}
                          {evidence.source_independence_status === "not_assessed" && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "3px 0 0" }}>Whether this note is separate from other reports has not been checked.</p>}
                          {(evidence.exact_wording_duplicate_count ?? 0) > 0 && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "3px 0 0" }}>The same wording appears in {evidence.exact_wording_duplicate_count} other saved notes or documents. Do not count them as separate reports.</p>}
                          {evidence.recorded_at && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "3px 0 0" }}>Added on: {new Date(evidence.recorded_at).toLocaleString()}</p>}
                          {evidence.source_excerpt && <blockquote style={{ fontSize: "11px", lineHeight: 1.5, margin: "5px 0 0", paddingLeft: "8px", borderLeft: "2px solid var(--border)" }}>{caregiverSourceText(evidence.source_excerpt) || "The original wording could not be displayed."}</blockquote>}
                          {evidence.observations?.map((observation, observationIndex) => (
                            <div key={"observation-" + observationIndex} style={{ marginTop: "5px" }}>
                              <p style={{ fontSize: "11px", margin: 0 }}>{caregiverSafeGeneratedText(observation.label) || caregiverFieldLabel(observation.attribute) || "Recorded detail"}: {typeof observation.value === "number" && Number.isFinite(observation.value) ? String(observation.value) : caregiverSafeAssistantText(observation.value) || "Details not supplied"}</p>
                              {observation.reported_by && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "2px 0 0" }}>Reported by: {caregiverSafeAssistantText(observation.reported_by) || "Not recorded"}</p>}
                              {observation.occurred_at && <p style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "2px 0 0" }}>When it happened: {new Date(observation.occurred_at).toLocaleString()}</p>}
                              {observation.source_excerpt && <blockquote style={{ fontSize: "11px", lineHeight: 1.5, margin: "4px 0 0", paddingLeft: "8px", borderLeft: "2px solid var(--border)" }}>{caregiverSourceText(observation.source_excerpt) || "The original wording could not be displayed."}</blockquote>}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  ))}
                </section>
              ))}
            </div>
          )}
          {reply.workflow === "two_week_review" && (reply.review_history?.length ?? 0) > 0 && (
            <div style={{ marginTop: "12px", borderTop: "1px solid var(--border)", paddingTop: "9px" }}>
              <p style={{ fontSize: "12px", fontWeight: 650, margin: "0 0 6px" }}>Review history</p>
              {reply.review_history?.map((entry, index) => (
                <p key={entry.reviewed_at ?? index} style={{ fontSize: "11px", color: "var(--text-secondary)", margin: "4px 0" }}>
                  {entry.decision === "needs_follow_up" ? "Flagged for follow-up" : "Marked reviewed"}{entry.reviewed_at ? " · " + new Date(entry.reviewed_at).toLocaleString() : ""}
                </p>
              ))}
            </div>
          )}
          {/* Source details are shown beside the statements they support above; avoid a generic list of unrelated source IDs. */}
        </div>
      )}
      {pastReviewsLoading && <p style={{ fontSize: "12px", color: "var(--text-secondary)" }}>Loading past two-week reviews…</p>}
      {pastReviewsError && <p role="status" style={{ fontSize: "12px", color: "var(--text-secondary)" }}>{pastReviewsError}</p>}
      {pastTwoWeekReviews.length > 0 && (
        <section aria-label="Past two-week reviews" style={{ marginTop: "14px", borderTop: "1px solid var(--theme-panel-border)", paddingTop: "12px" }}>
          <h3 style={{ fontSize: "13px", fontWeight: 650, margin: "0 0 8px" }}>Past two-week reviews</h3>
          <div style={{ display: "grid", gap: "8px" }}>
            {pastTwoWeekReviews.map((item) => {
              const safeReply = caregiverSafeGeneratedText(item.reply) || "Earlier suggestion not available.";
              return (
                <button
                  key={item.job_id}
                  type="button"
                  onClick={() => { setReply(item); setProposal(null); setReviewMessage(null); }}
                  style={{ textAlign: "left", border: "1px solid var(--theme-panel-border)", borderRadius: "8px", padding: "9px 10px", background: "var(--theme-panel-bg)", color: "var(--text-primary)", cursor: "pointer" }}
                >
                  <span style={{ display: "block", fontSize: "11px", color: "var(--text-secondary)" }}>
                    {item.created_at ? new Date(item.created_at).toLocaleString() : "Saved review"} · {item.review_required ? "Needs review" : item.output_review_status === "needs_follow_up" ? "Flagged for follow-up" : "Reviewed"}
                  </span>
                  <span style={{ display: "block", fontSize: "12px", lineHeight: 1.5, marginTop: "4px" }}>{safeReply.slice(0, 180)}{safeReply.length > 180 ? "…" : ""}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </section>
  );
}
