"use client";

import { useEffect, useRef, useState } from "react";
import { getCaregiverId, getPersonId, getJSON, postJSON, recordProductUsageEvent } from "@/api/client";
import { caregiverSafeAssistantText, caregiverSafeErrorMessage, caregiverSourceText } from "@/lib/caregiver-language";
import { sendQueuedCareWrite } from "@/lib/offline-sync/send-queued-care-write";
import CaptureAnalysisReview from "@/components/workflows/CaptureAnalysisReview";
import {
  deliverDurableWrite,
  discardDurableWrite,
  durableWriteId,
  enqueueDurableWrite,
  getDurableWriteSummary,
  hasDurableWrite,
  syncDurableWrites,
} from "@/lib/offline-sync/durable-write-queue";

const QWEN_JOB_POLL_INTERVAL_MS = 5_000;
const QWEN_JOB_MAX_WAIT_MS = 12 * 60 * 1000;
const QWEN_JOB_MAX_POLLS = Math.ceil(QWEN_JOB_MAX_WAIT_MS / QWEN_JOB_POLL_INTERVAL_MS);

type SaveReceipt = {
  id: string | null;
  jobId: string | null;
  processingStatus: "queued" | "processing" | "completed" | "failed" | "unavailable";
  extractionStatus: string;
  assessmentStatus: string;
  analysisId: string | null;
  medicationNeedsConfirmation: boolean;
  medicationContext: string | null;
};

export default function NaturalLanguageDailyUpdate({ adaptationVersion = null }: { adaptationVersion?: number | null }) {
  const [report, setReport] = useState("");
  const reportRef = useRef(report);
  reportRef.current = report;
  const savingRef = useRef(false);
  const pendingLocalRef = useRef(false);
  const [reporterKind, setReporterKind] = useState<"self" | "family_member" | "healthcare_professional" | "other" | "unsure">("unsure");
  const [reporterLabel, setReporterLabel] = useState("");
  const [eventTimePrecision, setEventTimePrecision] = useState<"unknown" | "date" | "exact" | "approximate">("unknown");
  const [eventTimeValue, setEventTimeValue] = useState("");
  const [requestKey, setRequestKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<SaveReceipt | null>(null);
  const [reviewAnalysisId, setReviewAnalysisId] = useState<string | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState("");
  const [duplicateMatches, setDuplicateMatches] = useState<Array<{ event_id: string; recorded_at: string | null; match_type: string; preview?: string }>>([]);
  const [duplicateCheckReport, setDuplicateCheckReport] = useState<string | null>(null);
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false);
  const [duplicateHistoryTruncated, setDuplicateHistoryTruncated] = useState(false);
  const [pendingLocal, setPendingLocal] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [attentionCount, setAttentionCount] = useState(0);
  const [syncNotice, setSyncNotice] = useState("");
  const [identityChangeNotice, setIdentityChangeNotice] = useState("");
  const pendingQueueId = useRef<string | null>(null);
  const pendingAnalysisId = useRef<string | null>(null);
  const measuredTaskInstance = useRef<string | null>(null);
  // Keep only an in-memory normalized comparison with the last successful save.
  // No care text or content fingerprint is sent to telemetry or persisted here.
  const lastSuccessfullySavedReport = useRef<string | null>(null);
  const pendingQueueIdempotencyKey = useRef<string | null>(null);
  const repeatedEntryCandidateReported = useRef(false);
  const measuredTaskAdaptationVersion = useRef<number | null>(null);
  const measuredTaskStartedAt = useRef<number | null>(null);
  const measuredTaskElapsedProperty = (): Record<string, string | number | boolean> => {
    const startedAt = measuredTaskStartedAt.current;
    const elapsed = startedAt === null ? -1 : Date.now() - startedAt;
    const properties: Record<string, string | number | boolean> = {};
    if (elapsed >= 0 && elapsed <= 30 * 60 * 1000) properties.task_elapsed_ms = elapsed;
    return properties;
  };

  // savingRef is managed synchronously by saveUpdate; mirroring React state
  // in an effect could overwrite the lock during rapid successive submissions.

  useEffect(() => {
    pendingLocalRef.current = pendingLocal;
  }, [pendingLocal]);

  useEffect(() => {
    const jobId = receipt?.jobId;
    if (!jobId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    const poll = async () => {
      try {
        const status = await getJSON(`/assistant/jobs/${jobId}`) as {
          status?: string;
          daily_capture?: { assessment_status?: string; observation_count?: number; analysis_id?: string | null };
        };
        if (!active) return;
        if (status.status === "completed") {
          const assessmentStatus = status.daily_capture?.assessment_status || "completed";
          const assessmentFailed = assessmentStatus === "failed" || assessmentStatus === "unavailable";
          setReceipt((current) => current?.jobId === jobId
            ? {
                ...current,
                processingStatus: assessmentFailed ? "failed" : "completed",
                extractionStatus: assessmentFailed ? assessmentStatus : "available",
                assessmentStatus,
                analysisId: status.daily_capture?.analysis_id || current.analysisId,
              }
            : current);
          const completedAnalysisId = status.daily_capture?.analysis_id || pendingAnalysisId.current;
          if (completedAnalysisId) setReviewAnalysisId(completedAnalysisId);
          window.dispatchEvent(new Event("careRecordUpdated"));
          window.dispatchEvent(new CustomEvent("taskChangesSaved", { detail: { task: "quick-update" } }));
          return;
        }
        if (status.status === "failed" || status.status === "cancelled") {
          setReceipt((current) => current?.jobId === jobId
            ? { ...current, processingStatus: "failed", extractionStatus: "failed", assessmentStatus: "failed" }
            : current);
          window.dispatchEvent(new Event("careRecordUpdated"));
          return;
        }
        setReceipt((current) => current?.jobId === jobId
          ? { ...current, processingStatus: status.status === "processing" ? "processing" : "queued" }
          : current);
      } catch {
        // A temporary status-read failure must not turn a saved report into a failed save.
      }
      attempts += 1;
      if (active && attempts < QWEN_JOB_MAX_POLLS) {
        timer = setTimeout(poll, QWEN_JOB_POLL_INTERVAL_MS);
      } else if (active) {
        setReceipt((current) => current?.jobId === jobId
          ? {
              ...current,
              processingStatus: "unavailable",
              extractionStatus: "unavailable",
              assessmentStatus: "unavailable",
            }
          : current);
      }
    };

    void poll();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [receipt?.jobId]);

  useEffect(() => {
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let identityRetryCount = 0;
    const send = sendQueuedCareWrite;
    const sync = async () => {
      const personId = getPersonId();
      const caregiverId = getCaregiverId();
      if (!personId || !caregiverId) {
        // The workspace may mount before the bearer session has hydrated.
        // Retry briefly so queued encrypted writes are not stranded until a
        // later navigation or another identity event.
        if (active && identityRetryCount < 20) {
          identityRetryCount += 1;
          if (retryTimer) clearTimeout(retryTimer);
          retryTimer = setTimeout(sync, 250);
        }
        return;
      }
      identityRetryCount = 0;
      try {
        const summary = await getDurableWriteSummary(personId, caregiverId);
        if (!active) return;
        setPendingCount(summary.pending);
        setAttentionCount(summary.blocked + summary.failed_recoverable);
        if (typeof navigator !== "undefined" && !navigator.onLine) return;
        const result = await syncDurableWrites({
          personId,
          caregiverId,
          send,
          onSynced: (endpoint, payload, result) => {
            if (
              endpoint !== "/daily-care/entries"
              || !payload || typeof payload !== "object"
              || (payload as Record<string, unknown>).capture_idempotency_key !== pendingQueueIdempotencyKey.current
            ) return;
            const notes = (payload as Record<string, unknown>).notes;
            if (typeof notes !== "string" || !notes.trim()) return;
            // The exact queued payload has now received a server receipt. Keep
            // the comparison local to this mounted component; never emit it.
            lastSuccessfullySavedReport.current = notes.trim().replace(/\s+/g, " ").toLocaleLowerCase();
            repeatedEntryCandidateReported.current = false;
            pendingQueueIdempotencyKey.current = null;

            // Preserve server analysis/job identifiers after reconnecting so
            // the caregiver can complete review without a Care history detour.
            const response = result && typeof result === "object"
              ? result as {
                  success?: boolean;
                  id?: string;
                  qwen_extraction_status?: string;
                  qwen_job_id?: string | null;
                  qwen_analysis_id?: string | null;
                  execution_status?: { assessment?: string };
                }
              : null;
            if (response?.success === true && typeof response.id === "string") {
              const extractionStatus = response.qwen_extraction_status || "unavailable";
              const jobId = response.qwen_job_id || null;
              const analysisId = response.qwen_analysis_id || null;
              pendingAnalysisId.current = analysisId;
              setReceipt({
                id: response.id,
                jobId,
                processingStatus: jobId ? "queued" : extractionStatus === "available" ? "completed" : "unavailable",
                extractionStatus,
                assessmentStatus: response.execution_status?.assessment || "pending",
                analysisId,
                medicationNeedsConfirmation: false,
                medicationContext: null,
              });
              if (!jobId && extractionStatus === "available" && analysisId) {
                setReviewAnalysisId(analysisId);
              }
            }
          },
        });
        const afterSync = await getDurableWriteSummary(personId, caregiverId);
        if (!active) return;
        setPendingCount(afterSync.pending);
        setAttentionCount(afterSync.blocked + afterSync.failed_recoverable);
        if (afterSync.pending > 0 && typeof navigator !== "undefined" && navigator.onLine) {
          if (retryTimer) clearTimeout(retryTimer);
          retryTimer = setTimeout(sync, 5_000);
        }
        if (pendingQueueId.current && !(await hasDurableWrite(pendingQueueId.current))) {
          // A previously offline-queued update is complete only after the
          // durable queue confirms delivery and removes its entry.
          if (measuredTaskInstance.current) {
            recordProductUsageEvent("workflow_completed", "daily_care", {
              task_key: "record_daily_update",
              task_instance_id: measuredTaskInstance.current,
              ...(measuredTaskAdaptationVersion.current !== null ? { adaptation_version: measuredTaskAdaptationVersion.current } : {}),
              ...measuredTaskElapsedProperty(),
            });
            measuredTaskInstance.current = null;
            measuredTaskAdaptationVersion.current = null;
            measuredTaskStartedAt.current = null;
          }
          pendingQueueId.current = null;
          setPendingLocal(false);
          setRequestKey(null);
          setReport("");
          setReporterKind("unsure");
          setReporterLabel("");
          setEventTimePrecision("unknown");
          setEventTimeValue("");
          setDuplicateMatches([]);
          setDuplicateHistoryTruncated(false);
          setDuplicateCheckReport(null);
          setDuplicateAcknowledged(false);
          setDuplicateNotice("");
          setSyncNotice("Your original update has reached SolenOS. A historical duplicate check could not run while you were offline, so check Care history if you are unsure whether this is a new occurrence. Any additional details still need review before they become part of your Care Record.");
          window.dispatchEvent(new Event("careRecordUpdated"));
          window.dispatchEvent(new CustomEvent("taskChangesSaved", { detail: { task: "quick-update" } }));
        } else if (result.synced > 0) {
          setSyncNotice("A queued item has reached SolenOS. Any required review or processing may still be outstanding.");
          window.dispatchEvent(new Event("careRecordUpdated"));
          window.dispatchEvent(new CustomEvent("taskChangesSaved", { detail: { task: "quick-update" } }));
        }
      } catch {
        // The encrypted queue remains available for the next online attempt.
      }
    };
    void sync();
    const handleIdentityChange = () => {
      identityRetryCount = 0;
      // A typed report belongs to the care recipient who was active while it
      // was being composed. Never let an unfinished report follow a scope
      // switch into another person's record.
      if (reportRef.current.trim() && !savingRef.current && !pendingLocalRef.current) {
        setReport("");
        setReporterKind("unsure");
        setReporterLabel("");
        setEventTimePrecision("unknown");
        setEventTimeValue("");
        setRequestKey(null);
        setReceipt(null);
        setReviewAnalysisId(null);
        setDuplicateMatches([]);
        setDuplicateHistoryTruncated(false);
        setDuplicateCheckReport(null);
        setDuplicateAcknowledged(false);
        setDuplicateNotice("");
        setError("");
        setSyncNotice("");
        setIdentityChangeNotice("Your unfinished update was cleared because the active Care Record changed. Confirm the person at the top of the workspace before entering it again.");
        measuredTaskInstance.current = null;
        measuredTaskAdaptationVersion.current = null;
        measuredTaskStartedAt.current = null;
        window.dispatchEvent(new CustomEvent("taskChangesSaved", { detail: { task: "quick-update" } }));
      }
      void sync();
    };
    window.addEventListener("online", sync);
    window.addEventListener("personIdChanged", handleIdentityChange);
    window.addEventListener("solenos:offline-queue-updated", sync);
    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
      window.removeEventListener("online", sync);
      window.removeEventListener("personIdChanged", handleIdentityChange);
      window.removeEventListener("solenos:offline-queue-updated", sync);
    };
  }, []);

  function updateReport(value: string) {
    setDuplicateMatches([]);
    setDuplicateHistoryTruncated(false);
    setDuplicateCheckReport(null);
    setDuplicateAcknowledged(false);
    const normalizedReport = value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
    const previousSavedReport = lastSuccessfullySavedReport.current;
    if (
      previousSavedReport
      && normalizedReport.length >= 40
      && normalizedReport === previousSavedReport
    ) {
      setDuplicateNotice("This looks like an update you just saved. If it describes a new occurrence, you can still save it.");
      if (!repeatedEntryCandidateReported.current) {
      // A same-text re-entry is a candidate friction signal, not proof that
      // the caregiver was forced to repeat work. Emit no text, IDs or hashes.
      recordProductUsageEvent("duplicate_entry_candidate", "daily_care", {
        entry_point: "natural_language_update",
        detection_scope: "same_component_session",
      });
      repeatedEntryCandidateReported.current = true;
      }
    } else {
      setDuplicateNotice("");
      setDuplicateMatches([]);
      setDuplicateCheckReport(null);
      setDuplicateAcknowledged(false);
      repeatedEntryCandidateReported.current = false;
    }
    if (value.trim() && !measuredTaskInstance.current) {
      const instanceId = crypto.randomUUID();
      measuredTaskInstance.current = instanceId;
      measuredTaskAdaptationVersion.current = adaptationVersion;
      measuredTaskStartedAt.current = Date.now();
      recordProductUsageEvent("workflow_started", "daily_care", {
        task_key: "record_daily_update",
        task_instance_id: instanceId,
        ...(adaptationVersion !== null ? { adaptation_version: adaptationVersion } : {}),
        entry_point: "natural_language_update",
      });
    }
    setReport(value);
    setIdentityChangeNotice("");
    setRequestKey(null);
    setReceipt(null);
    setReviewAnalysisId(null);
    pendingAnalysisId.current = null;
    setError("");
    setSyncNotice("");
  }

  async function saveUpdate() {
    // React state updates are asynchronous. Lock synchronously so a rapid
    // double-click cannot start two duplicate checks or two durable writes
    // before the disabled button is rendered.
    if (savingRef.current || saving || !report.trim()) return;
    const personId = getPersonId();
    const caregiverId = getCaregiverId();
    if (!personId || !caregiverId) {
      setError("We couldn’t confirm which Care Record to use. Please reopen SolenOS and try again.");
      return;
    }
    if (eventTimePrecision !== "unknown" && !eventTimeValue.trim()) {
      setError("Add the date or time you selected, or choose “Not sure”.");
      return;
    }
    savingRef.current = true;
    const normalizedForDuplicateCheck = report.trim().replace(/\s+/g, " ").toLocaleLowerCase();
    if (
      typeof navigator !== "undefined"
      && navigator.onLine
      && duplicateCheckReport !== normalizedForDuplicateCheck
      && !duplicateAcknowledged
    ) {
      setSaving(true);
      setError("");
      try {
        const duplicateResult = await postJSON("/daily-care/duplicate-check", { notes: report }) as {
          matches?: Array<{ event_id: string; recorded_at: string | null; match_type: string; preview?: string }>;
          history_truncated?: boolean;
        };
        const matches = Array.isArray(duplicateResult.matches) ? duplicateResult.matches : [];
        const historyTruncated = duplicateResult.history_truncated === true;
        setDuplicateHistoryTruncated(historyTruncated);
        setDuplicateCheckReport(normalizedForDuplicateCheck);
        if (matches.length) {
          setDuplicateMatches(matches);
          setSaving(false);
          savingRef.current = false;
          return;
        }
        if (historyTruncated) {
          setDuplicateNotice("No possible match was found in the 150 most recent updates from the last 90 days. Older updates may not be included.");
        } else {
          setDuplicateNotice("");
        }
      } catch {
        setDuplicateHistoryTruncated(false);
        // Do not block a caregiver from saving or securely queueing an update
        // because the optional historical duplicate check is unavailable.
        setDuplicateNotice("We couldn't check earlier updates just now. You can still save this update, but a duplicate check wasn't completed.");
        setDuplicateCheckReport(null);
      }
      setSaving(false);
    }
    const idempotencyKey = requestKey ?? crypto.randomUUID();
    pendingQueueIdempotencyKey.current = idempotencyKey;
    setRequestKey(idempotencyKey);
    setSaving(true);
    setError("");
    setSyncNotice("");
    const payload = {
      person_id: personId,
      caregiver_id: caregiverId,
      capture_idempotency_key: idempotencyKey,
      capture_kind: "natural_language_update",
      notes: report,
      reporter_kind: reporterKind,
      reporter_label: reporterLabel.trim() || null,
      occurred_at: eventTimePrecision === "unknown" ? null : eventTimeValue,
      occurred_at_precision: eventTimePrecision,
      occurred_at_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    };
    let queueId: string | null = null;
    try {
      try {
        queueId = await enqueueDurableWrite({
          person_id: personId,
          caregiver_id: caregiverId,
          endpoint: "/daily-care/entries",
          idempotency_key: idempotencyKey,
          payload,
        });
        pendingQueueId.current = queueId;
      } catch {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          throw new Error("This device could not securely keep an offline copy. The update was not saved.");
        }
      }
      const response = (queueId
        ? await deliverDurableWrite<{
            success?: boolean;
            id?: string;
            qwen_extraction_status?: string;
            qwen_job_id?: string | null;
            qwen_analysis_id?: string | null;
            execution_status?: { assessment?: string };
          }>(queueId, sendQueuedCareWrite)
        : await sendQueuedCareWrite("/daily-care/entries", payload)) as {
          success?: boolean;
          id?: string;
          qwen_extraction_status?: string;
          qwen_job_id?: string | null;
          qwen_analysis_id?: string | null;
          execution_status?: { assessment?: string };
        };

      if (response.success !== true || typeof response.id !== "string" || !response.id.trim()) {
        throw new Error("Your update could not be confirmed as saved. Please try again.");
      }

      lastSuccessfullySavedReport.current = report.trim().replace(/\s+/g, " ").toLocaleLowerCase();
      pendingQueueIdempotencyKey.current = null;
      repeatedEntryCandidateReported.current = false;

      if (measuredTaskInstance.current) {
        recordProductUsageEvent("workflow_completed", "daily_care", {
          task_key: "record_daily_update",
          task_instance_id: measuredTaskInstance.current,
          ...(measuredTaskAdaptationVersion.current !== null ? { adaptation_version: measuredTaskAdaptationVersion.current } : {}),
          ...measuredTaskElapsedProperty(),
        });
        measuredTaskInstance.current = null;
        measuredTaskAdaptationVersion.current = null;
        measuredTaskStartedAt.current = null;
      }

      const medicationMentioned = /\b(medication|medicine|dose|dosage|prescription)\b/i.test(report);
      const possibleChange = /\b(changed|change|new dose|adjusted|increased|decreased|reduced|stopped)\b/i.test(report);
      const uncertainty = /\b(i think|maybe|might|may have|not sure|cannot remember|can't remember|don't remember|forgot)\b/i.test(report);
      const medicationNeedsConfirmation = medicationMentioned && possibleChange && uncertainty;
      const extractionStatus = response.qwen_extraction_status || "unavailable";
      pendingAnalysisId.current = response.qwen_analysis_id || null;
      setReceipt({
        id: response.id ?? null,
        jobId: response.qwen_job_id || null,
        processingStatus: response.qwen_job_id
          ? "queued"
          : extractionStatus === "available" ? "completed" : "unavailable",
        extractionStatus,
        assessmentStatus: response.execution_status?.assessment || "pending",
        analysisId: response.qwen_analysis_id || null,
        medicationNeedsConfirmation,
        medicationContext: medicationNeedsConfirmation ? "Checking the existing medication record…" : null,
      });
      if (!response.qwen_job_id && extractionStatus === "available" && response.qwen_analysis_id) {
        setReviewAnalysisId(response.qwen_analysis_id);
      }
      if (medicationNeedsConfirmation) {
        void Promise.allSettled([
          getJSON("/care-continuity/medications"),
          getJSON("/documents/intelligence"),
        ]).then(([medicationResult, documentResult]) => {
          const contextParts: string[] = [];
          if (medicationResult.status === "fulfilled") {
            const projection = medicationResult.value as {
              medications?: Array<{ name?: string; dose?: string }>;
              pending_review?: Array<{ name?: string; dose?: string }>;
            };
            const current = Array.isArray(projection?.medications) ? projection.medications : [];
            const pending = Array.isArray(projection?.pending_review) ? projection.pending_review : [];
            const currentText = current.slice(0, 3).map((item) =>
              [item.name, item.dose].filter(Boolean).map((value) => caregiverSafeAssistantText(value) || "").filter(Boolean).join(" — ")
            ).filter(Boolean);
            const pendingText = pending.slice(0, 3).map((item) =>
              [item.name, item.dose].filter(Boolean).map((value) => caregiverSafeAssistantText(value) || "").filter(Boolean).join(" — ")
            ).filter(Boolean);
            if (currentText.length) {
              contextParts.push(`The existing reviewed medication record lists: ${currentText.join("; ")}. This does not confirm a change reported today.`);
            } else if (pendingText.length) {
              contextParts.push(`Medication information waiting for your review: ${pendingText.join("; ")}. It may not be the current dose.`);
            } else {
              contextParts.push("We couldn’t find a reviewed medication record to check this change against.");
            }
          } else {
            contextParts.push("Existing medication records could not be checked just now.");
          }

          if (documentResult.status === "fulfilled") {
            const documents = documentResult.value as {
              items?: Array<{
                document_name?: string;
                extraction_status?: string;
                observations?: Array<{
                  source_quote?: string;
                  page_number?: number | null;
                  field_type?: string;
                  review_status?: string;
                  canonical_candidate?: {
                    medication_details?: { strength?: string | null; dosage_instructions?: string | null } | null;
                  } | null;
                }>;
              }>;
              processing_jobs?: unknown[];
            };
            const candidates = (Array.isArray(documents?.items) ? documents.items : [])
              .flatMap((document) => (Array.isArray(document.observations) ? document.observations : [])
                .filter((candidate) => candidate.review_status !== "rejected")
                .filter((candidate) =>
                  Boolean(candidate.canonical_candidate?.medication_details)
                  || /\b(medication|medicine|dose|dosage|prescription|tablet|capsule)\b/i.test(candidate.source_quote || "")
                  || /medication/i.test(candidate.field_type || "")
                )
                .map((candidate) => ({ document, candidate })))
              .slice(0, 2);
            if (candidates.length) {
              for (const { document, candidate } of candidates) {
                const details = candidate.canonical_candidate?.medication_details;
                const detailText = [details?.strength, details?.dosage_instructions]
                  .filter(Boolean)
                  .map((value) => caregiverSafeAssistantText(value) || "")
                  .filter(Boolean)
                  .join("; ");
                const name = caregiverSafeAssistantText(document.document_name) || "Saved document";
                const quote = caregiverSourceText(candidate.source_quote) || "The document text could not be read.";
                const page = candidate.page_number ? `, page ${candidate.page_number}` : "";
                contextParts.push(`${name}${page} contains this medication detail: “${quote.slice(0, 220)}”${detailText ? ` Details: ${detailText}.` : "."} These words do not confirm a new dose.`);
              }
            } else if (Array.isArray(documents?.processing_jobs) && documents.processing_jobs.length) {
              contextParts.push("Some saved documents are still being checked. They cannot confirm a new dose yet.");
            } else {
              contextParts.push("We couldn’t find medicine details in the documents we checked. A document that has not been checked yet may still contain this information.");
            }
          } else {
            contextParts.push("Saved document information could not be checked just now.");
          }

          setReceipt((currentReceipt) => currentReceipt
            ? { ...currentReceipt, medicationContext: contextParts.join(" ") }
            : currentReceipt);
        });
      }
      setReport("");
      setReporterKind("unsure");
      setReporterLabel("");
      setEventTimePrecision("unknown");
      setEventTimeValue("");
      setDuplicateMatches([]);
      setDuplicateHistoryTruncated(false);
      setDuplicateCheckReport(null);
      setDuplicateAcknowledged(false);
      setDuplicateNotice((current) => (
        current.startsWith("We couldn't check earlier updates")
        || current.startsWith("No possible match was found in the 150 most recent updates")
          ? current
          : ""
      ));
      pendingQueueId.current = null;
      setPendingLocal(false);
      setPendingCount(0);
      setRequestKey(null);
      window.dispatchEvent(new Event("careRecordUpdated"));
          window.dispatchEvent(new CustomEvent("taskChangesSaved", { detail: { task: "quick-update" } }));
    } catch (cause) {
      const status = typeof cause === "object" && cause !== null && "status" in cause
        ? Number((cause as { status?: unknown }).status)
        : null;
      const definitiveServerRejection = status === 400 || status === 403 || status === 404 || status === 409 || status === 422;
      // A network-pending encrypted write is not a failed save. Count only
      // definitive API rejections; ambiguous transport and local queue errors
      // remain unclassified rather than being mislabeled as backend failures.
      if (definitiveServerRejection && measuredTaskInstance.current) {
        recordProductUsageEvent("save_failed", "daily_care", {
          task_key: "record_daily_update",
          task_instance_id: measuredTaskInstance.current,
          ...(measuredTaskAdaptationVersion.current !== null ? { adaptation_version: measuredTaskAdaptationVersion.current } : {}),
          ...measuredTaskElapsedProperty(),
          failure_code: "server_rejected",
        });
      }
      if (queueId) {
        setPendingLocal(true);
        const summary = await getDurableWriteSummary(personId, caregiverId).catch(() => null);
        if (summary) {
          setPendingCount(summary.pending);
          setAttentionCount(summary.blocked + summary.failed_recoverable);
        }
        if (status === 401 || status === 403) {
          setError("Your update is saved on this device, but we couldn’t confirm which Care Record to use. Please reopen SolenOS and try again.");
        } else if (status === 400 || status === 409 || status === 422) {
          setError("Your update is saved on this device, but it needs a quick review before it can be added to your Care Record.");
        } else {
          setError("Your update is saved on this device. It hasn’t reached your Care Record yet. We’ll try again when your connection returns.");
        }
      } else {
        const reason = cause instanceof Error ? cause.message : "";
        setError(
          reason.includes("could not securely keep an offline copy")
            ? reason
            : caregiverSafeErrorMessage(),
        );
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <section data-task-unsaved className="natural-language-daily-update" aria-labelledby="natural-daily-update-title"
      style={{ width: "100%", display: "grid", gap: 10, padding: 14, border: "1px solid var(--theme-panel-border)", borderRadius: 12, background: "var(--theme-panel-bg)", color: "var(--theme-panel-fg)" }}>
      <h3 id="natural-daily-update-title" style={{ margin: 0, fontSize: "calc(17px * var(--solenos-text-scale, 1))", fontWeight: 700 }}>What happened?</h3>
      <p style={{ margin: 0, color: "var(--theme-panel-muted)", lineHeight: 1.5 }}>
        Write it in your own words. One sentence is enough. You do not need to choose a category or fill in extra fields.
      </p>
      <label htmlFor="natural-daily-update-report" style={{ fontWeight: 650 }}>Your update</label>
      {duplicateNotice && <p role="status" style={{ margin: 0, color: "var(--theme-warning-fg, var(--theme-panel-muted))" }}>{duplicateNotice}</p>}
      {duplicateHistoryTruncated && <p role="status" style={{ margin: 0, color: "var(--theme-panel-muted)", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>This check covered only the 150 most recent updates from the last 90 days. Older updates may not be included.</p>}
      <textarea id="natural-daily-update-report" value={report} onChange={(event) => updateReport(event.target.value)}
        maxLength={12000} rows={4}
        placeholder="For example: Slept poorly last night and seemed more unsettled this morning."
        disabled={saving || pendingLocal}
        style={{ width: "100%", minHeight: 104, padding: 12, border: "1px solid var(--theme-panel-border)", borderRadius: 10, background: "var(--theme-field-bg)", color: "var(--theme-field-fg)", font: "inherit", resize: "vertical" }} />
      <details className="natural-daily-update-reporter-details">
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>Add who reported this or when it happened (optional)</summary>
        <div style={{ display: "grid", gap: 6, paddingTop: 8 }}>
          <label htmlFor="natural-daily-update-reporter" style={{ fontWeight: 650 }}>Who originally noticed or reported this?</label>
          <select id="natural-daily-update-reporter" value={reporterKind} onChange={(event) => { setReporterKind(event.target.value as typeof reporterKind); setReporterLabel(""); setRequestKey(null); }} disabled={saving || pendingLocal}
            style={{ width: "100%", minHeight: 42, padding: 9, border: "1px solid var(--theme-panel-border)", borderRadius: 9, background: "var(--theme-field-bg)", color: "var(--theme-field-fg)", font: "inherit" }}>
            <option value="unsure">I’m not sure / I’m passing this on</option>
            <option value="self">I noticed this myself</option>
            <option value="family_member">Another family member</option>
            <option value="healthcare_professional">A healthcare professional</option>
            <option value="other">Someone else</option>
          </select>
          {reporterKind !== "self" && reporterKind !== "unsure" && (
            <input aria-label="Reporter name or description (optional)" value={reporterLabel} onChange={(event) => { setReporterLabel(event.target.value.slice(0, 120)); setRequestKey(null); }}
              maxLength={120} placeholder="Name or description (optional)" disabled={saving || pendingLocal}
              style={{ width: "100%", minHeight: 42, padding: 9, border: "1px solid var(--theme-panel-border)", borderRadius: 9, background: "var(--theme-field-bg)", color: "var(--theme-field-fg)", font: "inherit" }} />
          )}
          <p style={{ margin: 0, color: "var(--theme-panel-muted)", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>The person saving this update is recorded separately from the person who first noticed or reported it.</p>
          <label htmlFor="natural-daily-update-time-precision" style={{ fontWeight: 650, marginTop: 8 }}>When did this happen?</label>
          <select id="natural-daily-update-time-precision" value={eventTimePrecision} onChange={(event) => { const next = event.target.value as typeof eventTimePrecision; setEventTimePrecision(next); setEventTimeValue(""); setRequestKey(null); setError(""); }} disabled={saving || pendingLocal}
            style={{ width: "100%", minHeight: 42, padding: 9, border: "1px solid var(--theme-panel-border)", borderRadius: 9, background: "var(--theme-field-bg)", color: "var(--theme-field-fg)", font: "inherit" }}>
            <option value="unknown">I’m not sure / leave it blank</option>
            <option value="date">I know the date, not the time</option>
            <option value="exact">I know the date and time</option>
            <option value="approximate">I know roughly when</option>
          </select>
          {eventTimePrecision !== "unknown" && (
            <input aria-label={eventTimePrecision === "date" ? "Date it happened" : eventTimePrecision === "approximate" ? "Approximate date and time" : "Date and time it happened"}
              type={eventTimePrecision === "date" ? "date" : "datetime-local"} value={eventTimeValue}
              onChange={(event) => { setEventTimeValue(event.target.value); setRequestKey(null); setError(""); }}
              disabled={saving || pendingLocal} required
              style={{ width: "100%", minHeight: 42, padding: 9, border: "1px solid var(--theme-panel-border)", borderRadius: 9, background: "var(--theme-field-bg)", color: "var(--theme-field-fg)", font: "inherit" }} />
          )}
          <p style={{ margin: 0, color: "var(--theme-panel-muted)", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>This is when the event happened, not when you entered it. SolenOS records the save time separately. If you are unsure, leave this blank.</p>
        </div>
      </details>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <span style={{ color: "var(--theme-panel-muted)", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>Your original wording is kept in the care history.</span>
        <button type="button" onClick={() => void saveUpdate()} disabled={saving || !report.trim()}
          className="workspace-primary" style={{ minHeight: 44, padding: "10px 16px", borderRadius: 9 }}>
          {saving ? "Saving…" : pendingLocal ? "Retry save" : "Save update"}
        </button>
      </div>
      {duplicateMatches.length > 0 && (
        <div role="alert" style={{ border: "1px solid var(--theme-panel-border)", borderRadius: 9, padding: 12 }}>
          <strong>This may already be in the Care Record</strong>
          <p style={{ margin: "6px 0" }}>We found similar wording in an earlier update. Check whether it describes the same occurrence. If this is a new occurrence, you can still save it.</p>
          <ul style={{ margin: "6px 0", paddingLeft: 20 }}>
            {duplicateMatches.map((match) => (
              <li key={match.event_id}>
                {match.match_type === "same_wording" ? "Same wording" : "Similar wording"}
                {match.recorded_at ? ` — saved ${new Date(match.recorded_at).toLocaleString()}` : ""}
                {match.preview ? <span style={{ display: "block", marginTop: 3, color: "var(--theme-panel-muted)", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>“{match.preview}”</span> : null}
              </li>
            ))}
          </ul>
          <button type="button" disabled={saving} onClick={() => {
            setDuplicateAcknowledged(true);
            setDuplicateMatches([]);
            void saveUpdate();
          }}>
            Save as a new occurrence
          </button>
          <button type="button" disabled={saving} onClick={() => {
            setDuplicateMatches([]);
            setDuplicateHistoryTruncated(false);
            setDuplicateCheckReport(null);
            setDuplicateAcknowledged(false);
          }} style={{ marginLeft: 8 }}>
            Review my wording
          </button>
        </div>
      )}
      {error && <p role="alert" style={{ margin: 0, color: "var(--theme-danger-fg, #9b3434)" }}>{error}</p>}
      {pendingLocal && requestKey && (
        <button
          type="button"
          onClick={() => {
            const id = durableWriteId("/daily-care/entries", requestKey);
            void discardDurableWrite(id).then(() => {
              pendingQueueId.current = null;
              setPendingLocal(false);
              setPendingCount((count) => Math.max(0, count - 1));
              setRequestKey(null);
              setReport("");
              setReporterKind("unsure");
              setReporterLabel("");
              setEventTimePrecision("unknown");
              setEventTimeValue("");
              setError("");
            });
          }}
          style={{ justifySelf: "start", border: 0, background: "transparent", color: "var(--theme-panel-muted)", textDecoration: "underline", cursor: "pointer" }}
        >
          Remove this pending update from this device
        </button>
      )}
      {pendingCount > 0 && !pendingLocal && (
        <p role="status" style={{ margin: 0, color: "var(--theme-panel-muted)" }}>
          {pendingCount} queued item{pendingCount === 1 ? "" : "s"} waiting to reach SolenOS. They are not yet confirmed in your care record.
        </p>
      )}
      {attentionCount > 0 && (
        <p role="alert" style={{ margin: 0, color: "var(--theme-danger-fg, #9b3434)" }}>
          {attentionCount} queued item{attentionCount === 1 ? "" : "s"} still need attention. SolenOS has not confirmed that they were saved.
        </p>
      )}
      {identityChangeNotice && <p role="status" style={{ margin: 0, color: "var(--theme-panel-muted)" }}>{identityChangeNotice}</p>}
      {syncNotice && <p role="status" style={{ margin: 0, color: "var(--theme-panel-muted)" }}>{syncNotice}</p>}
      {receipt && (
        <div role="status" style={{ color: "var(--theme-panel-muted)", lineHeight: 1.5 }}>
          <p style={{ margin: 0 }}>Your original update was saved to your Care Record.</p>
          {(receipt.processingStatus === "queued" || receipt.processingStatus === "processing") && (
            <p style={{ margin: "6px 0 0" }}>
              SolenOS is organizing the details in the background. You can keep using Daily Care.
            </p>
          )}
          {receipt.processingStatus === "completed" && reviewAnalysisId && (
            <p style={{ margin: "6px 0 0" }}>
              The details from your update are ready for you to review below.
            </p>
          )}
          {receipt.processingStatus === "completed" && !reviewAnalysisId && (
            <p style={{ margin: "6px 0 0" }}>
              SolenOS could not provide separate details to review for this update. Your original wording is saved, and no AI suggestion has been added to your Care Record.
            </p>
          )}
          {(receipt.processingStatus === "failed" || receipt.processingStatus === "unavailable") && (
            <p style={{ margin: "6px 0 0" }}>
              SolenOS couldn’t finish sorting this update. Your original report is still saved. No extracted details have been treated as confirmed or added to your Care Record.
            </p>
          )}
          {receipt.medicationNeedsConfirmation && (
            <>
              {receipt.medicationContext && <p style={{ margin: "6px 0 0" }}>{receipt.medicationContext}</p>}
              <p style={{ margin: "6px 0 0" }}>
                Your report suggests a medication may have changed, but it does not confirm a new dose. Please check the doctor’s instructions or contact the prescribing professional before relying on a different dose.
              </p>
            </>
          )}
        </div>
      )}
      {reviewAnalysisId && receipt?.processingStatus === "completed" && (
        <div aria-live="polite">
          <div style={{ borderTop: "1px solid var(--theme-panel-border)", paddingTop: 12, marginTop: 8 }}>
            <h4 style={{ margin: "0 0 6px", fontSize: "calc(16px * var(--solenos-text-scale, 1))" }}>Review this update</h4>
            <p style={{ margin: "0 0 10px", color: "var(--theme-panel-muted)", lineHeight: 1.5 }}>
              Check each suggested detail below. Nothing suggested by SolenOS becomes an accepted care record detail until you approve it.
            </p>
            <CaptureAnalysisReview
              analysisId={reviewAnalysisId}
              onClose={() => setReviewAnalysisId(null)}
              onReviewed={() => { window.dispatchEvent(new Event("careRecordUpdated")); window.dispatchEvent(new CustomEvent("taskChangesSaved", { detail: { task: "quick-update" } })); }}
            />
          </div>
        </div>
      )}
    </section>
  );
}
