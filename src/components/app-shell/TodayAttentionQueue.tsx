"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { getCaregiverId, getJSON, patchJSON, postJSON } from "@/api/client";
import styles from "./TodayAttentionQueue.module.css";

type AttentionItem = {
  id: string;
  source: "open_loop" | "care_reminder" | "responsibility_transfer" | "care_handoff" | "appointment" | "daily_care_review" | "document_review" | "companion_proposal_review" | "appointment_outcome_review" | "appointment_coverage" | "respite_handoff";
  title: string;
  description: string | null;
  why: string | null;
  workflow_status: string;
  outcome_status?: string;
  can_close?: boolean;
  attention_state: string;
  assigned_caregiver_id: string | null;
  can_delegate?: boolean;
  can_assign?: boolean;
  can_manage?: boolean;
  can_complete?: boolean;
  can_defer?: boolean;
  can_withdraw?: boolean;
  can_accept?: boolean;
  can_decline?: boolean;
  can_complete_transfer?: boolean;
  can_correct?: boolean;
  can_reject?: boolean;
  assigned_caregiver_name?: string | null;
  assigned_caregiver_access_active?: boolean;
  assignment_blocked?: boolean;
  blocking_reason?: string | null;
  dependency_blocked?: boolean;
  ownership_status: "assigned" | "named_owner" | "unassigned" | "pending_acceptance" | "waiting_for_acceptance";
  owner_label: string | null;
  owner_role: string | null;
  due_at: string | null;
  pending_candidate_count?: number;
  scheduled_date?: string | null;
  expires_at?: string | null;
  provider?: string | null;
  healthcare_org?: string | null;
  location?: string | null;
  booking_status?: string | null;
  booking_status_reason?: string | null;
  appointment_id?: string | null;
  coverage_role?: string | null;
  can_complete_coverage?: boolean;
  can_withdraw_coverage?: boolean;
  can_complete_respite?: boolean;
  can_report_respite_not_delivered?: boolean;
  support_scope?: string | null;
  planned_duration_hours?: number | null;
  is_expired?: boolean;
  can_update_booking?: boolean;
  review_at: string | null;
  priority: string | null;
  missing_information: string[];
  review_path: string;
  source_type?: string | null;
  source_id?: string | null;
  source_quote?: string | null;
  related_reminders?: Array<{ id: string; title: string; due_at: string | null; assigned_caregiver_id: string | null; assigned_caregiver_name: string | null; assigned_caregiver_access_active?: boolean; version: number; can_dismiss: boolean }>;
  completion_rule?: string | null;
  version: number | null;
  transfer_direction?: "incoming" | "outgoing";
  handoff_direction?: "incoming" | "outgoing";
  recipient_access_active?: boolean;
  from_caregiver_name?: string;
  to_caregiver_name?: string;
};

type AssignableMember = { caregiver_id: string; is_current?: boolean; name: string; role: string; can_complete_assigned_reminders?: boolean };

type QueueResponse = {
  items: AttentionItem[];
  limit: number;
  offset: number;
  count: number;
  has_more: boolean;
  sources: Record<string, { status: string; count: number | null }>;
  generated_at: string;
  clinical_urgency_assessed: false;
  display_timezone: string;
  timezone_configured: boolean;
};

const PAGE_SIZE = 30;

const STATE_LABELS: Record<string, string> = {
  due_today: "Due today",
  due_soon: "Due soon",
  overdue: "Overdue",
  awaiting_review: "Awaiting review",
  awaiting_acceptance: "Awaiting your response",
  waiting_for_another_person: "Waiting for another person",
  blocked_by_missing_information: "Blocked by missing information",
  blocked_by_dependency: "Blocked by an earlier step",
  in_progress: "In progress",
};

function dateLabel(value: string | null, timeZone: string): string {
  if (!value) return "No deadline recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone }).format(date);
}

function bookingStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    confirmed: "Booking confirmed",
    not_booked: "Not booked",
    booking_requested: "Booking requested · awaiting provider",
    cancelled: "Booking cancelled",
    rescheduled: "Rescheduled · review updated details",
    unverified_legacy: "Booking status not verified",
  };
  return labels[status] || status.replaceAll("_", " ");
}

function sourceLabel(source: AttentionItem["source"]): string {
  if (source === "care_reminder") return "Reminder";
  if (source === "responsibility_transfer") return "Delegated responsibility";
  if (source === "care_handoff") return "Incoming care handoff";
  if (source === "appointment") return "Appointment";
  if (source === "daily_care_review") return "Daily Care review";
  if (source === "document_review") return "Document review";
  if (source === "companion_proposal_review") return "Companion proposal";
  if (source === "appointment_outcome_review") return "Appointment outcome review";
  if (source === "appointment_coverage") return "Appointment coverage";
  if (source === "respite_handoff") return "Respite support request";
  return "Follow-up";
}

export function TodayAttentionQueue() {
  const [items, setItems] = useState<AttentionItem[]>([]);
  const requestSequence = useRef(0);
  const [count, setCount] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [sources, setSources] = useState<QueueResponse["sources"]>({});
  const [displayTimezone, setDisplayTimezone] = useState("UTC");
  const [timezoneConfigured, setTimezoneConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [actionId, setActionId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [withdrawConfirmId, setWithdrawConfirmId] = useState<string | null>(null);
  const [companionCorrectionItemId, setCompanionCorrectionItemId] = useState<string | null>(null);
  const [companionCorrectedText, setCompanionCorrectedText] = useState("");
  const [companionCorrectionContext, setCompanionCorrectionContext] = useState("");
  const [companionDecisionConfirmId, setCompanionDecisionConfirmId] = useState<string | null>(null);
  const [dismissReminderConfirmId, setDismissReminderConfirmId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [outcomeItemId, setOutcomeItemId] = useState<string | null>(null);
  const [outcomeText, setOutcomeText] = useState("");
  const [delegateItemId, setDelegateItemId] = useState<string | null>(null);
  const [delegateMembers, setDelegateMembers] = useState<AssignableMember[]>([]);
  const [selectedRecipientId, setSelectedRecipientId] = useState("");
  const [delegateReason, setDelegateReason] = useState("");
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [assignmentItemId, setAssignmentItemId] = useState<string | null>(null);
  const [transferCompletionItemId, setTransferCompletionItemId] = useState<string | null>(null);
  const [transferCompletionEvidence, setTransferCompletionEvidence] = useState("");
  const [appointmentConfirmationItemId, setAppointmentConfirmationItemId] = useState<string | null>(null);
  const [appointmentConfirmationMethod, setAppointmentConfirmationMethod] = useState<"phone" | "in_person" | "provider_message" | "provider_portal" | "other">("phone");
  const [appointmentConfirmationContact, setAppointmentConfirmationContact] = useState("");
  const [appointmentConfirmationNotes, setAppointmentConfirmationNotes] = useState("");
  const [respiteDeclineItemId, setRespiteDeclineItemId] = useState<string | null>(null);
  const [respiteDeclineReason, setRespiteDeclineReason] = useState("");
  const [respiteCompletionItemId, setRespiteCompletionItemId] = useState<string | null>(null);
  const [respiteCompletionEvidence, setRespiteCompletionEvidence] = useState("");
  const [respiteFailureItemId, setRespiteFailureItemId] = useState<string | null>(null);
  const [respiteFailureReason, setRespiteFailureReason] = useState("");

  const loadPage = useCallback(async (offset: number, append: boolean) => {
    const requestId = ++requestSequence.current;
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError("");
    try {
      const response = await getJSON(
        `/open-loops/attention-queue?limit=${PAGE_SIZE}&offset=${offset}`,
      ) as QueueResponse;
      if (requestId !== requestSequence.current) return;
      if (
        !response ||
        !Array.isArray(response.items) ||
        !Number.isInteger(response.count) ||
        response.count < 0 ||
        response.items.length > PAGE_SIZE ||
        typeof response.has_more !== "boolean" ||
        !response.sources ||
        response.clinical_urgency_assessed !== false ||
        typeof response.display_timezone !== "string" ||
        typeof response.timezone_configured !== "boolean"
      ) {
        throw new Error("The attention queue response was incomplete.");
      }
      const ids = new Set<string>();
      for (const item of response.items) {
        if (
          !item ||
          typeof item.id !== "string" ||
          !item.id ||
          !["open_loop", "care_reminder", "responsibility_transfer", "care_handoff", "appointment", "daily_care_review", "document_review", "companion_proposal_review", "appointment_outcome_review", "appointment_coverage", "respite_handoff"].includes(item.source) ||
          typeof item.title !== "string" ||
          typeof item.attention_state !== "string" ||
          !["assigned", "named_owner", "unassigned", "pending_acceptance", "waiting_for_acceptance"].includes(item.ownership_status)
        ) {
          throw new Error("An attention item was missing required persisted fields.");
        }
        const key = `${item.source}:${item.id}`;
        if (ids.has(key)) throw new Error("The attention queue contained duplicate items.");
        ids.add(key);
      }
      if (append && count !== null && response.count !== count) {
        throw new Error("The outstanding responsibility count changed while pages were being loaded. Refresh the queue before continuing.");
      }
      if (append) {
        const existing = new Set(items.map((item) => `${item.source}:${item.id}`));
        if (response.items.some((item) => existing.has(`${item.source}:${item.id}`))) {
          throw new Error("The attention queue repeated an item across pages.");
        }
      }
      setItems((previous) => append ? [...previous, ...response.items] : response.items);
      setCount(response.count);
      setHasMore(response.has_more);
      setSources(response.sources);
      setDisplayTimezone(response.display_timezone);
      setTimezoneConfigured(response.timezone_configured);
    } catch {
      if (requestId === requestSequence.current) {
        setError("We couldn’t load the complete attention list. Your previous results, if any, are retained. Try again.");
      }
    } finally {
      if (requestId === requestSequence.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [items, count]);

  useEffect(() => {
    let active = true;
    const requestId = ++requestSequence.current;
    // Preserve the last successfully loaded page during an ordinary refresh.
    // A failed refresh must never turn previously visible work into an empty queue.
    setLoading(true);
    setError("");
    const run = async () => {
      try {
        const response = await getJSON(
          `/open-loops/attention-queue?limit=${PAGE_SIZE}&offset=0`,
        ) as QueueResponse;
        if (!active || requestId !== requestSequence.current) return;
        if (
          !response || !Array.isArray(response.items) ||
          !Number.isInteger(response.count) || response.count < 0 ||
          response.items.length > PAGE_SIZE || typeof response.has_more !== "boolean" ||
          !response.sources || response.clinical_urgency_assessed !== false ||
          typeof response.display_timezone !== "string" || typeof response.timezone_configured !== "boolean"
        ) throw new Error("Incomplete queue response");
        const seen = new Set<string>();
        for (const item of response.items) {
          if (!item || typeof item.id !== "string" || !item.id ||
              !["open_loop", "care_reminder", "responsibility_transfer", "care_handoff", "appointment", "daily_care_review", "document_review", "companion_proposal_review", "appointment_outcome_review", "appointment_coverage", "respite_handoff"].includes(item.source) ||
              typeof item.title !== "string" || typeof item.attention_state !== "string" ||
              !["assigned", "named_owner", "unassigned", "pending_acceptance", "waiting_for_acceptance"].includes(item.ownership_status)) {
            throw new Error("Invalid queue item");
          }
          const key = `${item.source}:${item.id}`;
          if (seen.has(key)) throw new Error("Duplicate queue item");
          seen.add(key);
        }
        setItems(response.items);
        setCount(response.count);
        setHasMore(response.has_more);
        setSources(response.sources);
          setDisplayTimezone(response.display_timezone);
        setTimezoneConfigured(response.timezone_configured);
      } catch {
        if (active && requestId === requestSequence.current) {
          setError("We couldn’t load the complete attention list. No empty state is being assumed. Try again.");
        }
      } finally {
        if (active && requestId === requestSequence.current) setLoading(false);
      }
    };
    void run();
    const refresh = () => setRetry((value) => value + 1);
    const refreshPerson = () => {
      // Invalidate every in-flight request synchronously before React schedules
      // the new effect. Otherwise an old-person response can win the race and
      // repopulate the queue after the visible scope has changed.
      requestSequence.current += 1;
      // Never carry the previous care recipient queue into a new person scope.
      setItems([]); setCount(null); setHasMore(false); setSources({});
      setDisplayTimezone("UTC"); setTimezoneConfigured(false);
      refresh();
    };
    const refreshWhenVisible = () => { if (document.visibilityState === "visible") refresh(); };
    window.addEventListener("personIdChanged", refreshPerson);
    window.addEventListener("focus", refresh);
    window.addEventListener("solenos:care-data-changed", refresh);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.removeEventListener("personIdChanged", refreshPerson);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("solenos:care-data-changed", refresh);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [retry]);

  const performAction = useCallback(async (item: AttentionItem, action: "complete" | "defer" | "withdraw" | "accept" | "acknowledge" | "decline") => {
    const key = item.source + ":" + item.id;
    setActionId(key); setActionError(""); setActionMessage("");
    try {
      const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()) + "-queue-action";
      if (item.source === "care_reminder") {
        if (!item.version) throw new Error("This reminder has no current version. Refresh before changing it.");
        if (action === "complete") await patchJSON("/reminders/" + item.id + "/complete", { completion_note: "Completed from the daily attention queue.", expected_version: item.version, idempotency_key: idempotencyKey });
        else if (action === "defer") await patchJSON("/reminders/" + item.id + "/snooze", { snooze_until: new Date(Date.now() + 86400000).toISOString(), expected_version: item.version, idempotency_key: idempotencyKey });
        else if (action === "withdraw") await patchJSON("/reminders/" + item.id + "/cancel", { reason: "Caregiver withdrew this reminder from the daily attention queue.", expected_version: item.version, idempotency_key: idempotencyKey });
      } else if (item.source === "open_loop") {
        if (!item.version) throw new Error("This follow-up has no current version. Open the original record before changing it.");
        if (action === "complete") await postJSON("/open-loops/" + item.id + "/close", { text: "Caregiver recorded completion from the daily attention queue. Verify the recorded outcome and supporting care evidence in the source workflow.", expected_version: item.version, idempotency_key: idempotencyKey });
        else if (action === "defer") await patchJSON("/open-loops/" + item.id, { status: "deferred", review_at: new Date(Date.now() + 86400000).toISOString(), deferred_reason: "Caregiver deferred from the daily attention queue.", expected_version: item.version, idempotency_key: idempotencyKey, reason: "Caregiver deferred from the daily attention queue." });
        else if (action === "withdraw") await postJSON("/open-loops/" + item.id + "/cancel", { text: "Caregiver marked this responsibility no longer applicable from the daily attention queue.", expected_version: item.version, idempotency_key: idempotencyKey });
      } else if (item.source === "care_handoff") {
        if (action === "accept") await postJSON("/handoffs/" + item.source_id + "/accept", {});
        else if (action === "acknowledge") await postJSON("/handoffs/" + item.source_id + "/acknowledge", { acknowledgement: "received" });
      } else if (item.source === "responsibility_transfer" && item.transfer_direction === "incoming") {
        if (action === "accept") await postJSON("/caregiver-access/responsibility-transfers/" + item.id + "/accept", {});
        else if (action === "decline") await postJSON("/caregiver-access/responsibility-transfers/" + item.id + "/reject", { reason: "Declined from the daily attention queue." });
      } else throw new Error("This action must be completed in the original workflow.");
      setActionMessage("The source workflow confirmed the change. Refreshing the attention queue.");
      await loadPage(0, false);
    } catch (error) { setActionError(error instanceof Error ? error.message : "The action could not be completed. The saved source record has not been assumed to change."); }
    finally { setActionId(null); }
  }, [loadPage]);
  const dismissLinkedReminder = useCallback(async (item: AttentionItem, reminderId: string) => {
    setActionId(item.source + ":" + item.id); setActionError(""); setActionMessage("");
    try {
      await patchJSON("/reminders/" + reminderId + "/cancel", {});
      setDismissReminderConfirmId(null);
      setActionMessage("The reminder was dismissed. The underlying Open Loop remains outstanding and still requires its own verified closure.");
      await loadPage(0, false);
    } catch (error) { setActionError(error instanceof Error ? error.message : "The reminder could not be dismissed. The underlying responsibility remains unchanged."); }
    finally { setActionId(null); }
  }, [loadPage]);

  const reviewCompanionProposal = useCallback(async (item: AttentionItem, decision: "accept" | "reject" | "withdraw") => {
    setActionId(item.source + ":" + item.id); setActionError(""); setActionMessage("");
    try {
      await postJSON("/companion/care-updates/" + item.id + "/review", { decision });
      setCompanionDecisionConfirmId(null);
      setActionMessage(decision === "accept" ? "The proposal was accepted through the Companion review workflow. The Care Record write is controlled by the backend." : decision === "reject" ? "The proposal was rejected and its decision retained in history." : "The proposal was withdrawn without writing it to the Care Record.");
      await loadPage(0, false);
    } catch (error) { setActionError(error instanceof Error ? error.message : "The Companion proposal decision could not be saved."); }
    finally { setActionId(null); }
  }, [loadPage]);

  const saveCompanionCorrection = useCallback(async (item: AttentionItem) => {
    if (!companionCorrectedText.trim()) { setActionError("Enter the corrected care statement."); return; }
    setActionId(item.source + ":" + item.id); setActionError(""); setActionMessage("");
    try {
      await postJSON("/companion/care-updates/" + item.id + "/review", { decision: "correct", corrected_text: companionCorrectedText.trim(), correction_context: companionCorrectionContext.trim() || undefined });
      setCompanionCorrectionItemId(null); setCompanionCorrectedText(""); setCompanionCorrectionContext("");
      setActionMessage("A corrected proposal was created as a new review version. It has not been accepted into the Care Record.");
      await loadPage(0, false);
    } catch (error) { setActionError(error instanceof Error ? error.message : "The corrected proposal could not be saved. The original proposal remains unchanged."); }
    finally { setActionId(null); }
  }, [companionCorrectedText, companionCorrectionContext, loadPage]);

  const saveCorrection = useCallback(async (item: AttentionItem) => {
    if (!item.version || !editTitle.trim()) { setActionError("A current version and non-empty title are required to correct this follow-up."); return; }
    const key = item.source + ":" + item.id;
    setActionId(key); setActionError(""); setActionMessage("");
    try {
      const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()) + "-queue-correction";
      await patchJSON("/open-loops/" + item.id, { title: editTitle.trim(), description: editDescription.trim() || editTitle.trim(), expected_version: item.version, idempotency_key: idempotencyKey, reason: "Caregiver corrected this follow-up from the daily attention queue." });
      setEditingId(null); setActionMessage("The corrected follow-up was saved by the backend. Refreshing the queue.");
      await loadPage(0, false);
    } catch (error) { setActionError(error instanceof Error ? error.message : "The correction could not be saved. The original record remains unchanged."); }
    finally { setActionId(null); }
  }, [editTitle, editDescription, loadPage]);
  const saveOutcome = useCallback(async (item: AttentionItem) => {
    if (!item.version || !outcomeText.trim()) { setActionError("Record what happened before saving the outcome."); return; }
    setActionId(item.source + ":" + item.id); setActionError(""); setActionMessage("");
    try {
      const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()) + "-open-loop-outcome";
      await postJSON("/open-loops/" + item.id + "/outcomes", { text: outcomeText.trim(), expected_version: item.version, idempotency_key: idempotencyKey });
      setOutcomeItemId(null); setOutcomeText("");
      setActionMessage("The caregiver-reported outcome was saved. The responsibility remains open until its supporting evidence is reviewed and verified.");
      await loadPage(0, false);
    } catch (error) { setActionError(error instanceof Error ? error.message : "The outcome could not be saved. The responsibility remains unchanged."); }
    finally { setActionId(null); }
  }, [outcomeText, loadPage]);

  const performRespiteAction = useCallback(async (item: AttentionItem, action: "accept" | "decline" | "complete" | "not_delivered") => {
    const key = item.source + ":" + item.id;
    setActionId(key); setActionError(""); setActionMessage("");
    try {
      if (action === "accept") {
        await postJSON("/caregiver-handoffs/" + encodeURIComponent(item.id) + "/accept", {});
      } else if (action === "decline") {
        if (!respiteDeclineReason.trim()) throw new Error("Explain why this respite request cannot be accepted.");
        await postJSON("/caregiver-handoffs/" + encodeURIComponent(item.id) + "/reject", { reason: respiteDeclineReason.trim() });
        setRespiteDeclineItemId(null); setRespiteDeclineReason("");
      } else if (action === "complete") {
        if (!respiteCompletionEvidence.trim()) throw new Error("Record what respite support was delivered before completing this request.");
        await postJSON("/caregiver-handoffs/" + encodeURIComponent(item.id) + "/complete", { completion_evidence: respiteCompletionEvidence.trim() });
        setRespiteCompletionItemId(null); setRespiteCompletionEvidence("");
      } else {
        if (!respiteFailureReason.trim()) throw new Error("Explain why the planned respite support was not delivered.");
        await postJSON("/caregiver/adaptation/respite-requests/" + encodeURIComponent(item.id) + "/not-delivered", { reason: respiteFailureReason.trim() });
        setRespiteFailureItemId(null); setRespiteFailureReason("");
      }
      setActionMessage(
        action === "accept"
          ? "Respite support accepted. The receiving caregiver must still report delivery or non-delivery."
          : action === "decline"
            ? "Respite request declined with a reason. The requester can review alternative support."
            : action === "complete"
              ? "Respite completion was recorded with caregiver-reported evidence. It has not been independently verified."
              : "Non-delivery was recorded separately from completion. Review what support is still needed.",
      );
      window.dispatchEvent(new Event("careRecordUpdated"));
      await loadPage(0, false);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "The respite request could not be updated. The existing handoff record remains authoritative.");
    } finally {
      setActionId(null);
    }
  }, [respiteDeclineReason, respiteCompletionEvidence, respiteFailureReason, loadPage]);

  const performCoverageAction = useCallback(async (item: AttentionItem, action: "accept" | "decline" | "complete" | "withdraw") => {
    if (!item.appointment_id) { setActionError("The appointment linked to this coverage record is unavailable. Open the source workflow before changing it."); return; }
    const key = item.source + ":" + item.id;
    setActionId(key); setActionError(""); setActionMessage("");
    try {
      const base = "/caregiver/adaptation/appointments/" + encodeURIComponent(item.appointment_id) + "/coverage/" + encodeURIComponent(item.id);
      if (action === "accept" || action === "decline") {
        await postJSON(base + "/respond", {
          decision: action === "accept" ? "accepted" : "declined",
          timezone: displayTimezone || "UTC",
        });
      } else if (action === "complete") {
        await postJSON(base + "/complete", {});
      } else {
        await postJSON(base + "/withdraw", {});
        setWithdrawConfirmId(null);
      }
      setActionMessage(
        action === "accept"
          ? "You accepted this appointment coverage responsibility. Report completion after the appointment; acceptance alone does not prove it occurred."
          : action === "decline"
            ? "You declined the coverage request. The care team can review and arrange replacement coverage."
            : action === "complete"
              ? "Coverage completion was recorded as a caregiver report. It has not been independently verified."
              : "You withdrew this coverage commitment. The care team should review whether replacement coverage is needed.",
      );
      window.dispatchEvent(new Event("careRecordUpdated"));
      await loadPage(0, false);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "The appointment coverage change could not be saved. The previous source state remains authoritative.");
    } finally {
      setActionId(null);
    }
  }, [displayTimezone, loadPage]);

  const saveAppointmentBookingStatus = useCallback(async (item: AttentionItem, status: "not_booked" | "booking_requested" | "cancelled") => {
    if (!item.version) { setActionError("The appointment revision is missing. Open and refresh the appointment before changing its booking status."); return; }
    const key = item.source + ":" + item.id;
    setActionId(key); setActionError(""); setActionMessage("");
    try {
      const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()) + "-appointment-booking";
      const reason = status === "booking_requested"
        ? "Caregiver recorded that a booking request has been made; provider confirmation is still outstanding."
        : status === "not_booked"
          ? "Caregiver clarified that this appointment is not booked with the provider."
          : "Caregiver recorded that the appointment booking was cancelled; review whether a new appointment is needed.";
      await patchJSON("/appointment-workspaces/appointments/" + encodeURIComponent(item.id) + "/booking-status", {
        status, expected_revision: item.version, reason, idempotency_key: idempotencyKey,
      });
      setActionMessage(status === "booking_requested"
        ? "Booking request recorded. The appointment is not marked confirmed; the provider response remains outstanding."
        : status === "not_booked"
          ? "Not booked is recorded. The appointment remains in the Care Record."
          : "Booking cancellation recorded. Review whether the appointment needs to be rescheduled.");
      window.dispatchEvent(new Event("careRecordUpdated"));
      await loadPage(0, false);
    } catch (error) { setActionError(error instanceof Error ? error.message : "The booking status could not be saved. The existing appointment record has not been assumed to change."); }
    finally { setActionId(null); }
  }, [loadPage]);

  const saveAppointmentConfirmation = useCallback(async (item: AttentionItem) => {
    if (!item.version) { setActionError("The appointment revision is missing. Refresh the appointment before recording provider confirmation."); return; }
    if (!appointmentConfirmationContact.trim() && !appointmentConfirmationNotes.trim()) { setActionError("Enter the provider contact name or a note describing what the provider confirmed."); return; }
    const key = item.source + ":" + item.id;
    setActionId(key); setActionError(""); setActionMessage("");
    try {
      const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()) + "-appointment-confirmation";
      await patchJSON("/appointment-workspaces/appointments/" + encodeURIComponent(item.id) + "/booking-status", {
        status: "confirmed", expected_revision: item.version,
        reason: "Caregiver reported that the provider confirmed the appointment.",
        idempotency_key: idempotencyKey,
        evidence: {
          confirmation_method: appointmentConfirmationMethod,
          provider_contact_name: appointmentConfirmationContact.trim() || null,
          confirmation_notes: appointmentConfirmationNotes.trim() || null,
          confirmed_at: new Date().toISOString(),
        },
      });
      setAppointmentConfirmationItemId(null); setAppointmentConfirmationContact(""); setAppointmentConfirmationNotes("");
      setActionMessage("Your report of provider confirmation was saved with its source details. SolenOS did not contact the provider or independently verify the booking.");
      window.dispatchEvent(new Event("careRecordUpdated"));
      await loadPage(0, false);
    } catch (error) { setActionError(error instanceof Error ? error.message : "Provider confirmation could not be saved. The appointment has not been marked confirmed by this action."); }
    finally { setActionId(null); }
  }, [appointmentConfirmationMethod, appointmentConfirmationContact, appointmentConfirmationNotes, loadPage]);

  const beginDelegation = useCallback(async (item: AttentionItem) => {
    setDelegateItemId(item.id); setDelegateMembers([]); setSelectedRecipientId(""); setDelegateReason(""); setActionError("");
    setLoadingMembers(true);
    try {
      const members = await getJSON("/caregiver-access/assignable-members") as AssignableMember[];
      if (!Array.isArray(members)) throw new Error("The authorised caregiver list could not be verified.");
      const eligible = members.filter((member) =>
        member
        && typeof member.caregiver_id === "string"
        && member.caregiver_id !== item.assigned_caregiver_id
        && (member.is_current !== true || item.can_assign === true),
      );
      setDelegateMembers(eligible);
      if (eligible.length === 0) setActionError("No other authorised caregiver is currently eligible to receive this responsibility.");
    } catch (error) { setActionError(error instanceof Error ? error.message : "The authorised caregiver list could not be loaded."); setDelegateItemId(null); }
    finally { setLoadingMembers(false); }
  }, []);

  const saveDelegation = useCallback(async (item: AttentionItem) => {
    if (!item.version || !selectedRecipientId || !delegateReason.trim()) { setActionError("Choose an authorised caregiver and provide a reason for delegation."); return; }
    const key = item.source + ":" + item.id;
    setActionId(key); setActionError(""); setActionMessage("");
    try {
      const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()) + "-queue-delegation";
      const expectedVersion = item.version;
      if (selectedRecipientId === getCaregiverId()) {
        await patchJSON("/open-loops/" + item.id, {
          assigned_caregiver_id: selectedRecipientId,
          expected_version: expectedVersion,
          idempotency_key: idempotencyKey + "-self",
        });
        setActionMessage("You explicitly accepted ownership of this follow-up.");
      } else {
        await postJSON("/open-loops/" + item.id + "/delegate", {
          to_caregiver_id: selectedRecipientId,
          reason: delegateReason.trim(),
          expected_version: expectedVersion,
          idempotency_key: idempotencyKey,
        });
        setActionMessage(
          item.assignment_blocked
            ? "A reassignment request was saved. The existing assignment remains recorded until the receiving caregiver explicitly accepts."
            : item.assigned_caregiver_id
              ? "Delegation request saved. The current owner remains responsible until the receiving caregiver accepts."
              : "Assignment request saved. This responsibility remains unassigned until the receiving caregiver accepts.",
        );
      }
      setDelegateItemId(null);
      await loadPage(0, false);
    } catch (error) { setActionError(error instanceof Error ? error.message : "The delegation request could not be saved."); }
    finally { setActionId(null); }
  }, [selectedRecipientId, delegateReason, loadPage]);
  const saveTransferCompletion = useCallback(async (item: AttentionItem) => {
    if (!transferCompletionEvidence.trim()) { setActionError("Describe what handover steps you completed before saving."); return; }
    const key = item.source + ":" + item.id;
    setActionId(key); setActionError(""); setActionMessage("");
    try {
      await postJSON("/caregiver-access/responsibility-transfers/" + item.id + "/complete", { completion_evidence: transferCompletionEvidence.trim() });
      setTransferCompletionItemId(null); setTransferCompletionEvidence("");
      setActionMessage("Handover completion was recorded. The underlying care responsibility remains open until its own workflow is completed.");
      await loadPage(0, false);
    } catch (error) { setActionError(error instanceof Error ? error.message : "Handover completion could not be recorded."); }
    finally { setActionId(null); }
  }, [transferCompletionEvidence, loadPage]);

  const beginReminderAssignment = useCallback(async (item: AttentionItem) => {
    setAssignmentItemId(item.id); setDelegateMembers([]); setSelectedRecipientId(""); setActionError("");
    setLoadingMembers(true);
    try {
      const members = await getJSON("/caregiver-access/assignable-members") as AssignableMember[];
      if (!Array.isArray(members)) throw new Error("The authorised caregiver list could not be verified.");
      const eligible = members.filter((member) => member && typeof member.caregiver_id === "string" && member.can_complete_assigned_reminders === true && member.caregiver_id !== item.assigned_caregiver_id);
      setDelegateMembers(eligible);
      if (eligible.length === 0) setActionError("No other authorised caregiver can currently complete assigned reminders.");
    } catch (error) { setActionError(error instanceof Error ? error.message : "The authorised caregiver list could not be loaded."); setAssignmentItemId(null); }
    finally { setLoadingMembers(false); }
  }, []);

  const saveReminderAssignment = useCallback(async (item: AttentionItem) => {
    if (!item.version || !selectedRecipientId) { setActionError("Choose an authorised caregiver before assigning this reminder."); return; }
    const key = item.source + ":" + item.id;
    setActionId(key); setActionError(""); setActionMessage("");
    try {
      const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()) + "-reminder-assignment";
      const result = await patchJSON("/reminders/" + item.id + "/assignment", { assigned_to_caregiver_id: selectedRecipientId, expected_version: item.version, idempotency_key: idempotencyKey }) as { pending_assignment_transfer_id?: string | null };
      setAssignmentItemId(null);
      setActionMessage(
        result.pending_assignment_transfer_id
          ? item.assigned_caregiver_id
            ? "Assignment request saved. The current owner remains responsible until the receiving caregiver explicitly accepts."
            : "Assignment request saved. This reminder remains unassigned until the receiving caregiver explicitly accepts."
          : "You explicitly accepted ownership of this reminder.",
      );
      await loadPage(0, false);
    } catch (error) { setActionError(error instanceof Error ? error.message : "The reminder could not be assigned."); }
    finally { setActionId(null); }
  }, [selectedRecipientId, loadPage]);
  const notIntegrated = Object.entries(sources)
    .filter(([, source]) => source.status === "not_integrated" || source.status === "partially_available")
    .map(([name]) => name.replaceAll("_", " "));
  const unavailableSources = Object.entries(sources)
    .filter(([, source]) => source.status === "unavailable")
    .map(([name]) => name.replaceAll("_", " "));
  const restrictedSources = Object.entries(sources)
    .filter(([, source]) => source.status === "restricted")
    .map(([name]) => name.replaceAll("_", " "));

  return (
    <section className={styles.panel} aria-labelledby="today-attention-title" aria-busy={loading || loadingMore}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>YOUR NEXT STEPS</p>
          <h2 id="today-attention-title">What needs attention</h2>
          <p>One view of persisted responsibilities and reviews across connected care workflows.</p>
        </div>
        <button type="button" className={styles.refresh} onClick={() => setRetry((value) => value + 1)} disabled={loading}>
          Refresh
        </button>
      </header>

      {count !== null && <p className={styles.count}>{count} outstanding {count === 1 ? "item" : "items"}{!timezoneConfigured ? " · Dates use UTC because no caregiver timezone is configured." : ""}</p>}
      {loading && <p className={styles.message} role="status">Loading saved responsibilities…</p>}
      {actionMessage && <p className={styles.message} role="status">{actionMessage}</p>}
      {actionError && <p className={styles.error} role="alert">{actionError}</p>}
      {error && <div className={styles.error} role="alert"><p>{error}</p><button type="button" onClick={() => setRetry((value) => value + 1)}>Try again</button></div>}

      {!loading && !error && items.length === 0 && (
        <p className={styles.message}>No outstanding follow-ups or reminders were found in the connected sources.</p>
      )}

      {items.length > 0 && (
        <ul className={styles.list}>
          {items.map((item) => (
            <li className={styles.item} key={item.source + ":" + item.id}>
              <div className={styles.itemTop}>
                <span className={styles.source}>{item.source === "care_handoff" && item.transfer_direction === "outgoing" ? "Shared care handoff" : sourceLabel(item.source)}</span>
                <span className={styles.state + (item.attention_state === "overdue" ? " " + styles.overdue : "")}>{STATE_LABELS[item.attention_state] || "Status needs review"}</span>
              </div>
              <h3>{item.title}</h3>
              {item.description && <p className={styles.why}>{item.description}</p>}
              {item.why && <p className={styles.why}>{item.why}</p>}
              {(item.source === "companion_proposal_review" || item.source === "appointment_outcome_review") && item.source_quote && <blockquote className={styles.why}>Original caregiver wording: “{item.source_quote}”</blockquote>}
              {item.related_reminders && item.related_reminders.length > 0 && <details className={styles.related}>
                <summary>Linked reminder{item.related_reminders.length > 1 ? "s" : ""} · separate from this responsibility</summary>
                {item.related_reminders.map((reminder) => <div key={reminder.id} className={styles.relatedItem}>
                  <p className={styles.meta}>{reminder.title} · Reminder time: {dateLabel(reminder.due_at, displayTimezone)}</p>
                  {reminder.assigned_caregiver_name && <p className={styles.meta}>Reminder assigned to {reminder.assigned_caregiver_name}; this does not change the Open Loop owner.</p>}
                  {reminder.assigned_caregiver_id && reminder.assigned_caregiver_access_active === false && <p className={styles.missing}>The reminder assignee no longer has verified active full-record access.</p>}
                  <p className={styles.why}>Dismissing this reminder does not complete or withdraw the underlying follow-up.</p>
                  {reminder.can_dismiss && (dismissReminderConfirmId === reminder.id ? <>
                    <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void dismissLinkedReminder(item, reminder.id)}>Confirm dismiss reminder</button>
                    <button type="button" onClick={() => setDismissReminderConfirmId(null)}>Keep reminder</button>
                  </> : <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => setDismissReminderConfirmId(reminder.id)}>Dismiss reminder only</button>)}
                </div>)}
              </details>}
              {item.source_type && <p className={styles.meta}>Origin: {item.source_type.replaceAll("_", " ")}</p>}
              {item.priority && <p className={styles.meta}>Priority: {item.priority}</p>}
              {item.completion_rule && <p className={styles.meta}>Complete when: {item.completion_rule}</p>}
              {item.source === "responsibility_transfer" && item.from_caregiver_name && item.to_caregiver_name && <p className={styles.why}>{item.from_caregiver_name} → {item.to_caregiver_name}</p>}
              {item.source === "care_handoff" && item.from_caregiver_name && <p className={styles.why}>Shared by {item.from_caregiver_name}.</p>}
              {(item.source === "daily_care_review" || item.source === "document_review") && (item.pending_candidate_count || 0) > 0 && <p className={styles.why}>{item.pending_candidate_count} extracted observation(s) await caregiver review. AI extraction is not accepted care-record information until reviewed.</p>}
              {item.source === "appointment" && (item.provider || item.healthcare_org || item.location) && <p className={styles.why}>{[item.provider, item.healthcare_org, item.location].filter(Boolean).join(" · ")}</p>}
              {item.source === "appointment" && item.booking_status && <p className={styles.meta}>{bookingStatusLabel(item.booking_status)}</p>}
              {item.source === "appointment" && item.can_update_booking === false && <p className={styles.meta}>Your current access allows review but not booking-status changes. Open the appointment workflow or ask a care-record administrator to review your permissions.</p>}
              {item.source === "appointment" && item.booking_status_reason && <p className={styles.why}>{item.booking_status_reason}</p>}
              {item.missing_information.length > 0 && <p className={styles.missing}>Missing: {item.missing_information.join(", ")}</p>}
              {item.assignment_blocked && <p className={styles.missing}>The assigned caregiver’s current access or permissions do not support this responsibility. Review access or request a transfer before relying on the assignment.</p>}
                            {item.blocking_reason && <p className={styles.missing}>{item.blocking_reason}</p>}
              <div className={styles.meta}>
                <span>{item.source === "care_handoff" && item.transfer_direction === "outgoing" && item.recipient_access_active === false ? "Recipient access is not active · handoff blocked" : item.source === "care_handoff" && item.transfer_direction === "outgoing" ? (item.workflow_status === "accepted" ? "Accepted by " + (item.assigned_caregiver_name || "recipient") + " · awaiting acknowledgement" : "Waiting for " + (item.assigned_caregiver_name || "recipient") + " to accept") : item.source === "care_handoff" && item.workflow_status === "accepted" ? "You accepted the shared snapshot · acknowledge receipt; no care task ownership is transferred" : item.ownership_status === "pending_acceptance" ? "Proposed to you · not yet accepted" : item.ownership_status === "waiting_for_acceptance" ? "Waiting for " + (item.assigned_caregiver_name || "the receiving caregiver") + " to accept" : item.source === "care_reminder" && item.ownership_status === "assigned" ? "Assigned to " + (item.assigned_caregiver_name || "caregiver") + " · acceptance is not tracked" : item.ownership_status === "assigned" ? (item.owner_label || item.assigned_caregiver_name || "Assigned caregiver") : item.ownership_status === "named_owner" ? (item.owner_label || item.owner_role || "Named owner; caregiver assignment not recorded") : "Not assigned"}</span>
                <span>{item.source === "care_handoff" && item.expires_at ? "Expires " + dateLabel(item.expires_at, displayTimezone) : item.scheduled_date ? "Date: " + item.scheduled_date : item.workflow_status === "deferred" && item.review_at ? "Review " + dateLabel(item.review_at, displayTimezone) : item.due_at ? (item.source === "appointment" ? "Scheduled " : "Due ") + dateLabel(item.due_at, displayTimezone) : item.review_at ? "Review " + dateLabel(item.review_at, displayTimezone) : "No deadline recorded"}</span>
              </div>
              <div className={styles.actions}>
                {item.source === "companion_proposal_review" && <>
                  {item.can_accept && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void reviewCompanionProposal(item, "accept")}>Accept proposal</button>}
                  {item.can_correct && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => { setCompanionCorrectionItemId(item.id); setCompanionCorrectedText(item.description || ""); setCompanionCorrectionContext(""); }}>Correct</button>}
                  {(item.can_reject || item.can_withdraw) && (companionDecisionConfirmId === item.id ? <>
                    {item.can_reject && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void reviewCompanionProposal(item, "reject")}>Confirm rejection</button>}
                    {item.can_withdraw && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void reviewCompanionProposal(item, "withdraw")}>Confirm withdrawal</button>}
                    <button type="button" onClick={() => setCompanionDecisionConfirmId(null)}>Cancel</button>
                  </> : <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => setCompanionDecisionConfirmId(item.id)}>Reject / withdraw</button>)}
                </>}
                {item.source === "care_reminder" && <>
                  {item.can_complete && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performAction(item, "complete")}>Complete</button>}
                  {item.can_defer && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performAction(item, "defer")}>Defer 1 day</button>}
                  {item.can_withdraw && (withdrawConfirmId === item.id ? <>
                    <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => { setWithdrawConfirmId(null); void performAction(item, "withdraw"); }}>Confirm withdrawal</button>
                    <button type="button" onClick={() => setWithdrawConfirmId(null)}>Keep reminder</button>
                  </> : <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => setWithdrawConfirmId(item.id)}>Withdraw</button>)}
                  {item.can_assign && <button type="button" disabled={actionId === item.source + ":" + item.id || loadingMembers} onClick={() => void beginReminderAssignment(item)}>Assign</button>}
                  {!item.can_complete && !item.can_defer && !item.can_withdraw && <p className={styles.meta}>You can review this reminder, but your current permissions do not allow changing it.</p>}
                </>}
                {item.source === "open_loop" && <>
                  {item.can_manage ? <>
                    {item.can_close ? <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performAction(item, "complete")}>Close verified responsibility</button> : <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => { setOutcomeItemId(item.id); setOutcomeText(""); }}>Record outcome</button>}
                    <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => { setEditingId(item.id); setEditTitle(item.title); setEditDescription(item.description || ""); }}>Correct details</button>
                    {item.can_assign && <button type="button" disabled={actionId === item.source + ":" + item.id || loadingMembers} onClick={() => void beginDelegation(item)}>Assign</button>}{item.can_delegate && <button type="button" disabled={actionId === item.source + ":" + item.id || loadingMembers} onClick={() => void beginDelegation(item)}>Delegate</button>}
                    <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performAction(item, "defer")}>Defer 1 day</button>
                    {withdrawConfirmId === item.id ? <>
                      <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => { setWithdrawConfirmId(null); void performAction(item, "withdraw"); }}>Confirm withdrawal</button>
                      <button type="button" onClick={() => setWithdrawConfirmId(null)}>Keep follow-up</button>
                    </> : <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => setWithdrawConfirmId(item.id)}>Withdraw</button>}
                  </> : <p className={styles.meta}>You can review this responsibility, but your current permissions do not allow changing it.</p>}
                </>}
                {item.source === "respite_handoff" && <>
                  {item.can_accept && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performRespiteAction(item, "accept")}>Accept respite request</button>}
                  {item.can_decline && (respiteDeclineItemId === item.id ? <div className={styles.editor}>
                    <label>Why can you not accept this support request?<textarea value={respiteDeclineReason} onChange={(event) => setRespiteDeclineReason(event.target.value)} rows={3} maxLength={2000} /></label>
                    <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performRespiteAction(item, "decline")}>Submit decline</button>
                    <button type="button" onClick={() => { setRespiteDeclineItemId(null); setRespiteDeclineReason(""); }}>Cancel</button>
                  </div> : <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => { setRespiteDeclineItemId(item.id); setRespiteDeclineReason(""); }}>Decline request</button>)}
                  {item.can_complete_respite && (respiteCompletionItemId === item.id ? <div className={styles.editor}>
                    <label>What respite support was delivered?<textarea value={respiteCompletionEvidence} onChange={(event) => setRespiteCompletionEvidence(event.target.value)} rows={3} maxLength={2000} /></label>
                    <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performRespiteAction(item, "complete")}>Record completion</button>
                    <button type="button" onClick={() => { setRespiteCompletionItemId(null); setRespiteCompletionEvidence(""); }}>Cancel</button>
                  </div> : <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => { setRespiteCompletionItemId(item.id); setRespiteCompletionEvidence(""); }}>Record respite completed</button>)}
                  {item.can_report_respite_not_delivered && (respiteFailureItemId === item.id ? <div className={styles.editor}>
                    <label>Why was the planned respite support not delivered?<textarea value={respiteFailureReason} onChange={(event) => setRespiteFailureReason(event.target.value)} rows={3} maxLength={2000} /></label>
                    <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performRespiteAction(item, "not_delivered")}>Report non-delivery</button>
                    <button type="button" onClick={() => { setRespiteFailureItemId(null); setRespiteFailureReason(""); }}>Cancel</button>
                  </div> : <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => { setRespiteFailureItemId(item.id); setRespiteFailureReason(""); }}>Report not delivered</button>)}
                  {item.handoff_direction === "incoming" && item.can_accept === false && item.can_decline === false && item.workflow_status === "unconfirmed" && <p className={styles.meta}>Your current access does not permit accepting or declining respite requests.</p>}
                </>}
                {item.source === "appointment_coverage" && <>
                  {item.can_accept && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performCoverageAction(item, "accept")}>Accept coverage</button>}
                  {item.can_decline && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performCoverageAction(item, "decline")}>Decline</button>}
                  {item.can_complete_coverage && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performCoverageAction(item, "complete")}>Record coverage completed</button>}
                  {item.can_withdraw_coverage && (withdrawConfirmId === item.id ? <>
                    <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performCoverageAction(item, "withdraw")}>Confirm withdrawal</button>
                    <button type="button" onClick={() => setWithdrawConfirmId(null)}>Keep coverage</button>
                  </> : <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => setWithdrawConfirmId(item.id)}>Withdraw coverage</button>)}
                </>}
                {item.source === "appointment" && item.can_update_booking && <>
                  {["not_booked", "unverified_legacy"].includes(item.booking_status || "") && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void saveAppointmentBookingStatus(item, "booking_requested")}>Record booking requested</button>}
                  {["not_booked", "unverified_legacy", "booking_requested", "rescheduled"].includes(item.booking_status || "") && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => { setAppointmentConfirmationItemId(item.id); setAppointmentConfirmationMethod("phone"); setAppointmentConfirmationContact(""); setAppointmentConfirmationNotes(""); }}>Record provider confirmation</button>}
                  {["booking_requested", "confirmed", "rescheduled", "unverified_legacy"].includes(item.booking_status || "") && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void saveAppointmentBookingStatus(item, "cancelled")}>Record booking cancelled</button>}
                  {["unverified_legacy", "booking_requested", "rescheduled", "cancelled"].includes(item.booking_status || "") && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void saveAppointmentBookingStatus(item, "not_booked")}>Record not booked</button>}
                </>}
                {appointmentConfirmationItemId === item.id && item.source === "appointment" && <div className={styles.editor}>
                  <p className={styles.why}>This records your report of what the provider confirmed. SolenOS does not contact the clinic or independently verify the booking.</p>
                  <label>How was confirmation received?<select value={appointmentConfirmationMethod} onChange={(event) => setAppointmentConfirmationMethod(event.target.value as typeof appointmentConfirmationMethod)}>
                    <option value="phone">Phone</option><option value="in_person">In person</option><option value="provider_message">Provider message</option><option value="provider_portal">Provider portal</option><option value="other">Other</option>
                  </select></label>
                  <label>Provider contact name<input value={appointmentConfirmationContact} onChange={(event) => setAppointmentConfirmationContact(event.target.value)} maxLength={240} /></label>
                  <label>What did the provider confirm?<textarea value={appointmentConfirmationNotes} onChange={(event) => setAppointmentConfirmationNotes(event.target.value)} rows={3} maxLength={4000} /></label>
                  <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void saveAppointmentConfirmation(item)}>Save provider confirmation report</button>
                  <button type="button" onClick={() => setAppointmentConfirmationItemId(null)}>Cancel</button>
                </div>}
                {item.source === "care_handoff" && item.transfer_direction !== "outgoing" && item.workflow_status === "pending" && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performAction(item, "accept")}>Accept handoff</button>}
                {item.source === "care_handoff" && item.transfer_direction !== "outgoing" && item.workflow_status === "accepted" && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performAction(item, "acknowledge")}>Acknowledge receipt</button>}
                {item.source === "responsibility_transfer" && item.transfer_direction === "incoming" && <>
                  {item.can_complete_transfer && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => { setTransferCompletionItemId(item.id); setTransferCompletionEvidence(""); }}>Record handover completion</button>}
                  {item.can_accept && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performAction(item, "accept")}>Accept responsibility</button>}
                  {item.can_decline && <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void performAction(item, "decline")}>Decline</button>}
                  {!item.can_accept && !item.can_decline && !item.can_complete_transfer && <p className={styles.meta}>This transfer is read-only or needs source review before a decision can be made.</p>}
                </>}
                {transferCompletionItemId === item.id && item.source === "responsibility_transfer" && <div className={styles.editor}>
                  <label>What handover steps have you completed? (required)<textarea value={transferCompletionEvidence} onChange={(event) => setTransferCompletionEvidence(event.target.value)} rows={3} maxLength={2000} /></label>
                  <p className={styles.why}>This records completion of the handover only. It does not mark the underlying care task or linked follow-up complete.</p>
                  <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void saveTransferCompletion(item)}>Save handover completion</button>
                  <button type="button" onClick={() => setTransferCompletionItemId(null)}>Cancel</button>
                </div>}
                <Link className={styles.open} href={item.review_path}>Review source</Link>
                {companionCorrectionItemId === item.id && item.source === "companion_proposal_review" && <div className={styles.editor}>
                  <label>Corrected care statement<textarea value={companionCorrectedText} onChange={(event) => setCompanionCorrectedText(event.target.value)} rows={3} maxLength={4000} /></label>
                  <label>Correction context (required if the corrected wording is not in the original message)<textarea value={companionCorrectionContext} onChange={(event) => setCompanionCorrectionContext(event.target.value)} rows={3} maxLength={4000} /></label>
                  <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void saveCompanionCorrection(item)}>Save corrected proposal</button>
                  <button type="button" onClick={() => setCompanionCorrectionItemId(null)}>Cancel</button>
                </div>}
                {assignmentItemId === item.id && item.source === "care_reminder" && <div className={styles.editor}>
                  <label>Assign to caregiver<select value={selectedRecipientId} onChange={(event) => setSelectedRecipientId(event.target.value)} disabled={loadingMembers}>
                    <option value="">Choose an authorised caregiver</option>
                    {delegateMembers.map((member) => <option key={member.caregiver_id} value={member.caregiver_id}>{member.name} · {member.role}</option>)}
                  </select></label>
                  <p className={styles.why}>Assignment does not prove that the receiving caregiver has accepted the reminder.</p>
                  <button type="button" disabled={actionId === item.source + ":" + item.id || loadingMembers} onClick={() => void saveReminderAssignment(item)}>Save assignment</button>
                  <button type="button" onClick={() => setAssignmentItemId(null)}>Cancel</button>
                </div>}
                {delegateItemId === item.id && item.source === "open_loop" && <div className={styles.editor}>
                  <label>Receiving caregiver<select value={selectedRecipientId} onChange={(event) => setSelectedRecipientId(event.target.value)} disabled={loadingMembers}>
                    <option value="">Choose an authorised caregiver</option>
                    {delegateMembers.map((member) => <option key={member.caregiver_id} value={member.caregiver_id}>{member.name} · {member.role}</option>)}
                  </select></label>
                  <label>{item.can_assign ? "Why are you assigning this?" : "Why are you delegating this?"} <textarea value={delegateReason} onChange={(event) => setDelegateReason(event.target.value)} rows={2} maxLength={2000} /></label>
                  <button type="button" disabled={actionId === item.source + ":" + item.id || loadingMembers} onClick={() => void saveDelegation(item)}>{item.can_assign ? "Request assignment" : "Send delegation request"}</button>
                  <button type="button" onClick={() => setDelegateItemId(null)}>Cancel</button>
                </div>}
                {outcomeItemId === item.id && item.source === "open_loop" && <div className={styles.editor}>
                  <label>What happened? (caregiver-reported outcome)<textarea value={outcomeText} onChange={(event) => setOutcomeText(event.target.value)} rows={3} maxLength={12000} /></label>
                  <p className={styles.why}>This records the reported outcome. It does not verify the outcome or close the responsibility. Review supporting evidence in the original workflow before closure.</p>
                  <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void saveOutcome(item)}>Save reported outcome</button>
                  <button type="button" onClick={() => setOutcomeItemId(null)}>Cancel</button>
                </div>}
                {editingId === item.id && item.source === "open_loop" && <div className={styles.editor}>
                  <label>Corrected title<input value={editTitle} onChange={(event) => setEditTitle(event.target.value)} maxLength={240} /></label>
                  <label>Corrected details<textarea value={editDescription} onChange={(event) => setEditDescription(event.target.value)} rows={3} maxLength={12000} /></label>
                  <button type="button" disabled={actionId === item.source + ":" + item.id} onClick={() => void saveCorrection(item)}>Save correction</button>
                  <button type="button" onClick={() => setEditingId(null)}>Cancel</button>
                </div>}
              </div>
            </li>
          ))}
        </ul>
      )}

      {!loading && !error && hasMore && (
        <button
          type="button"
          className={styles.more}
          disabled={loadingMore}
          onClick={() => void loadPage(items.length, true)}
        >
          {loadingMore ? "Loading…" : "Load more"}
        </button>
      )}

      {notIntegrated.length > 0 && (
        <p className={styles.coverage} role="note">
          This is not yet the complete SolenOS attention queue. Direct coverage is missing or partial for: {notIntegrated.join(", ")}. Existing follow-ups created by some of these workflows may already appear above.
        </p>
      )}
      {unavailableSources.length > 0 && (
        <p className={styles.coverage} role="alert">
          SolenOS could not confirm coverage for: {unavailableSources.join(", ")}. Do not treat their absence here as proof that nothing is outstanding.
        </p>
      )}
      {restrictedSources.length > 0 && (
        <p className={styles.coverage} role="note">
          Some workflow information is hidden by current access permissions: {restrictedSources.join(", ")}.
        </p>
      )}
      <nav className={styles.links} aria-label="Manage responsibilities">
        <Link href="/workspace/open-loops">All follow-ups</Link>
        <Link href="/workspace/reminders">All reminders</Link>
        <Link href="/workspace/handoffs">Care handoffs</Link>
        <Link href="/workspace/appointments">Appointments</Link>
      </nav>
    </section>
  );
}
