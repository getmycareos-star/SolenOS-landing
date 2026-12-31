"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { CheckCircle2, Clock3, Inbox, RefreshCw, Share2 } from "lucide-react";
import { ApiResponseError, ensureAnonymousSession, getJSON, postJSON, putJSON } from "@/api/client";
import { beginProductUsageTask, completeProductUsageTask, failProductUsageTask, isDefinitiveProductUsageFailure } from "@/lib/product-usage-task";
import { useCaregiverAdaptationPolicy } from "@/lib/adaptation-engine/use-adaptation-policy";
import Link from "next/link";
import { CareHandoffDocument } from "@/components/workflows/CareHandoffDocument";
import { caregiverReadableCaptureText, caregiverSourceText, caregiverSafeAssistantText, caregiverSafeGeneratedText, caregiverStatusLabel } from "@/lib/caregiver-language";
import { RecordState } from "@/components/ui/RecordState";
import { ContextualHelp } from "@/components/ui/ContextualHelp";
import { readTaskAdaptiveContext, updateTaskAdaptiveContext } from "@/lib/task-adaptive/context";

type HandoffDraftPurpose = "family_transition" | "return_to_care" | "professional_appointment" | "hospital_discharge" | "period_summary";
type HandoffWindowDays = "7" | "30" | "60" | "90" | "120" | "240" | "365";
type HandoffWindowMode = "rolling" | "fixed";

function localDateInputValue(value: Date = new Date()): string {
  return [value.getFullYear(), String(value.getMonth() + 1).padStart(2, "0"), String(value.getDate()).padStart(2, "0")].join("-");
}

function inclusiveCalendarDays(startValue: string, endValue: string): number {
  const [startYear, startMonth, startDay] = startValue.split("-").map(Number);
  const [endYear, endMonth, endDay] = endValue.split("-").map(Number);
  const startUtc = Date.UTC(startYear, startMonth - 1, startDay);
  const endUtc = Date.UTC(endYear, endMonth - 1, endDay);
  return Math.round((endUtc - startUtc) / (24 * 60 * 60 * 1000)) + 1;
}

function localDateBoundary(value: string, endOfDay: boolean): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(year, month - 1, day, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0);
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) return null;
  if (endOfDay && parsed.getTime() > Date.now()) return new Date();
  return parsed;
}

type DraftItem = {
  source_type: string;
  source_table: string;
  source_id: string;
  event_at?: string | null;
  recorded_at: string | null;
  due_at?: string | null;
  details?: Record<string, unknown>;
  epistemic_status: string;
  record_status?: string;
  text: string;
  stale_warning?: boolean;
  evidence_ids?: string[];
  evidence_sources?: Array<{
    evidence_id: string; type: string; evidence_kind?: string | null; epistemic_status: string;
    source_type?: string | null; original_author?: string | null; reported_by_label?: string | null;
    occurred_at?: string | null; original_source_reference?: string | null; parent_evidence_id?: string | null;
  }>;
  evidence_reference_status?: string;
};
type PersonVoiceAttribution = {
  category?: string | null;
  source_kind?: string | null;
  attribution_status?: string | null;
  contributor_label?: string | null;
  communication_method?: string | null;
  support_used?: string | null;
  record_kind?: string | null;
  decision_under_consideration?: string | null;
  decision_context?: string | null;
  participation?: string | null;
  person_expression?: string | null;
  support_provided?: string | null;
  outcome?: string | null;
  relationship_to_wishes?: string | null;
  rationale?: string | null;
  unresolved_questions?: string | null;
  assent_inferred?: boolean;
  decision_record_version?: string | null;
  currentness?: string | null;
  wording_status?: string | null;
};
type HandoffSourceAttribution = {
  source_label?: string | null;
  source_attribution?: string | null;
  epistemic_state?: string | null;
  assertion_status?: string | null;
  event_time_text?: string | null;
  source_context_kind?: string | null;
  person_voice_context?: PersonVoiceAttribution | null;
};
type PlainLanguageHandoffSummary = {
  status: string;
  overview?: string;
  overview_source_refs?: string[];
  key_points?: Array<{ text: string; source_refs: string[] }>;
  reason?: string;
  source_count?: number;
  review_required?: boolean;
};
type DraftPayload = {
  draft_id: string;
  person_name?: string | null;
  purpose: string;
  appointment_id?: string | null;
  selected_appointment?: { id: string; title: string; scheduled_at: string | null; provider?: string | null; healthcare_org?: string | null; status?: string | null } | null;
  source_of_truth?: "living_care_record" | string;
  source_snapshot_id?: string;
  source_snapshot_sha256?: string;
  snapshot_at?: string;
  generation_status?: string;
  validation_status?: string;
  review_status?: string;
  revision_number?: number;
  source_freshness?: { status: string; stale_source_count?: number; unknown_source_count?: number };
  dependency_reassessment_status?: "review_required" | "no_pending_reassessment" | "not_checked" | string;
  generation?: {
    status: string; provider?: string | null; model?: string | null; interpretation_limit?: string | null;
    plain_language_summary?: PlainLanguageHandoffSummary;
    sources_considered?: number; sources_available?: number;
    timeline_buckets?: Array<{ period_key: string; label: string; time_basis: string; record_count: number; source_refs: string[] }>;
    previous_handoff_comparison?: {
      status: string; counts?: { added: number; changed: number; unchanged: number; unverified?: number; not_returned: number };
      added_source_refs?: string[]; changed_source_refs?: string[]; unchanged_source_refs?: string[];
      not_returned_in_current_selection_refs?: string[]; interpretation_limit?: string;
    };
    sections: Array<{ section: string; text: string; summary?: string; supporting_quote?: string; source_ref: string; epistemic_status?: string; record_status?: string; event_at?: string | null; recorded_at?: string | null; stale_warning?: boolean; semantic_entailment_status?: string; source_attribution?: HandoffSourceAttribution | null; source_text_truncated?: boolean; source_text_length?: number }>;
  };
  caregiver_notes?: Array<{ text: string; attribution: string }>;
  audience?: "family" | "professional";
  prepared_at: string;
  window: { days: number; from: string; to: string; mode?: "rolling" | "fixed" };
  sections: Array<{ title: string; items: DraftItem[] }>;
  template_sections?: Array<{ title: string; coverage_status: string; required_fields: string[]; coverage_note: string }>;
  source_statuses: Record<string, { status: string; reason?: string; label?: string; count: number; returned_count?: number; has_more?: boolean; retrieval_complete?: boolean; dependency_review_status?: string; withheld_record_count?: number }>;
  retrieval_complete?: boolean;
  partial_sources?: Array<{ source: string; returned_count: number }>;
  source_references: Array<{ source_id: string; source_table: string; source_attribution?: HandoffSourceAttribution | null }>;
  evidence_lineage?: {
    status: string;
    evidence_ids_considered: string[];
    groups: Array<{ lineage_id: string; evidence_ids: string[]; origin_group_keys: string[]; source_independence_status: string; interpretation_limit: string }>;
    interpretation_limit: string;
  };
  limitations: Array<{ source: string; status: string; reason?: string }>;
  claim_provenance?: {
    version?: string;
    coverage?: string;
    unmatched_statement_count?: number;
    interpretation_limit?: string;
    claims: Array<{
      claim_id: string;
      text: string;
      supporting_quote: string;
      support_status: string;
      validation_basis: string;
      semantic_entailment_status: string;
      source_references: Array<{
        source_ref: string;
        label: string;
        record_type?: string | null;
        reporter_label?: string | null;
        occurred_at?: string | null;
        recorded_at?: string | null;
        epistemic_state?: string | null;
        epistemic_status?: string | null;
        assertion_status?: string | null;
        record_status?: string | null;
        source_state_label?: string | null;
        information_status?: string | null;
        correction_lineage_status?: string | null;
        interpretation_limit?: string | null;
        corrections?: Array<{ original_text?: string | null; corrected_text?: string | null; reason?: string | null }>;
        pending_corrections?: Array<{ original_text?: string | null; corrected_text?: string | null; reason?: string | null }>;
        related_evidence?: Array<{ source_type?: string; type?: string; original_author?: string | null; reported_by_label?: string | null }>;
      }>;
    }>;
  };
  warning: string;
};
type Recipient = { caregiver_id: string; name: string; relationship: string; can_receive_handoff: boolean };
type AppointmentOption = { id: string; title: string; scheduled_at: string | null; provider?: string | null; healthcare_org?: string | null; status?: string | null; dependency_review_status?: "review_required" | "clear" | string };
type InboxItem = {
  id: string; from_caregiver_id: string; from_caregiver_name: string;
  from_caregiver_relationship?: string | null; scope: string[]; status: string;
  created_at: string | null; expires_at: string | null; has_summary: boolean;
  source_freshness?: string;
  requires_review?: boolean;
};
type OutboxItem = {
  id: string; status: string; scope: string[]; created_at: string | null;
  expires_at: string | null; has_summary: boolean; is_expired?: boolean;
  delivery_status?: string;
  source_freshness?: string; requires_review?: boolean;
  recipients?: Array<{
    caregiver_id: string; name?: string; status?: string;
    invited_at?: string | null; accepted_at?: string | null;
    opened_at?: string | null; last_opened_at?: string | null; open_count?: number;
    acknowledged?: boolean; acknowledged_at?: string | null; revoked_at?: string | null;
  }>;
};
type DraftRevision = {
  revision_number: number;
  change_type: string;
  created_at: string | null;
  content?: {
    generation?: { sections?: Array<{ section: string; text: string; summary?: string; supporting_quote?: string; source_ref: string; source_attribution?: HandoffSourceAttribution | null }> };
    caregiver_notes?: Array<{ text: string; attribution: string }>;
  };
  source_snapshot?: { source_records?: unknown[] };
};
type Snapshot = {
  person_name?: string | null;
  caregiver_reviewed?: boolean;
  plain_language_summary?: {
    overview?: string;
    overview_source_refs?: string[];
    key_points?: Array<{ text: string; source_refs: string[] }>;
    review_required?: boolean;
    language?: string;
  } | null;
  plain_language_summary_note?: string | null;
  purpose?: string;
  audience?: string;
  window?: { days: number; from: string; to: string };
  sections?: Record<string, string>;
  source_coverage?: Record<string, { status: string; reason?: string; label?: string; count: number; has_more?: boolean; retrieval_complete?: boolean }>;
  retrieval_complete?: boolean;
  partial_sources?: Array<{ source: string; returned_count: number }>;
  limitations?: Array<{ source: string; status: string; reason?: string; returned_count?: number }>;
  source_references?: Array<{ source_ref: string; epistemic_status: string; record_status: string; event_at?: string | null; recorded_at?: string | null; stale_warning: boolean; information_status?: string | null; correction_lineage_status?: string | null; interpretation_limit?: string | null; corrections?: Array<{ corrected_text?: string | null; reason?: string | null }>; pending_corrections?: Array<{ corrected_text?: string | null; reason?: string | null }>; document_id?: string | null; original_source_reference?: string | null; page_references?: unknown }>;
  content_sha256?: string;
  source_id_validation?: string;
  source_freshness?: { status: string; reason?: string; changed_source_ids?: string[]; missing_source_ids?: string[] };
};
export type CareHandoffSharingProps = {
  draft: DraftPayload | null;
  audience: "family" | "professional" | null;
  purpose: "today" | "appointment" | "overview" | null;
  onResumeDraft?: (draft: DraftPayload) => void;
  resumeDraftId?: string | null;
};

export function caregiverVisibleBriefingSections(draft: CareHandoffSharingProps["draft"]) {
  const sections = draft?.generation?.sections ?? [];
  if (draft?.audience !== "professional" || draft?.purpose !== "professional_appointment") return sections;
  const sourceTables = new Map(
    draft.source_references.map((source) => [
      source.source_table + ":" + source.source_id,
      source.source_table,
    ]),
  );
  return sections.filter((item) => sourceTables.get(item.source_ref) !== "caregiver_profiles");
}

function caregiverVisibleRevisionSections(
  sections: Array<{ section: string; text: string; source_ref: string }>,
  audience: CareHandoffSharingProps["audience"] | undefined,
  purpose: string | null | undefined,
) {
  // The active draft contract uses "professional_appointment", while older
  // persisted revisions may use the shorter "appointment" value. Treat both
  // as the same audience/purpose so caregiver profile data never leaks into
  // a professional appointment revision preview.
  const isProfessionalAppointment =
    purpose === "appointment" || purpose === "professional_appointment";
  if (audience !== "professional" || !isProfessionalAppointment) return sections;
  return sections.filter((item) => !item.source_ref.startsWith("caregiver_profiles:"));
}

const panel: CSSProperties = { marginTop: 12, padding: 14, border: "1px solid #dce7dc", borderRadius: 12, background: "#fff" };
const button: CSSProperties = { border: "1px solid #cbd8cb", borderRadius: 9, padding: "9px 12px", background: "#dce9dc", color: "#172117", fontWeight: 650, cursor: "pointer" };
const quietButton: CSSProperties = { ...button, background: "transparent", fontWeight: 550 };
const field: CSSProperties = { width: "100%", border: "1px solid #cbd8cb", borderRadius: 9, padding: 10, color: "#172117", background: "#fff" };

function formatDate(value: string | null | undefined) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not recorded" : date.toLocaleString();
}

function handoffPurposeLabel(value: string): string {
  if (value === "family_transition" || value === "return_to_care") return "Taking over today";
  if (value === "professional_appointment") return "Doctor’s appointment";
  if (value === "period_summary") return "Full care overview";
  if (value === "hospital_discharge") return "Leaving the hospital";
  return "Care summary";
}

function readableStatus(value: string): string {
  if (value === "independence_conflict") return "Reports about the source disagree — needs checking";
  return caregiverStatusLabel(value) ?? "Not available";
}

function personVoiceSourceKindLabel(value?: string | null): string {
  if (value === "direct_expression") return "Caregiver-recorded report of the person's expression";
  if (value === "caregiver_observation") return "Caregiver observation, not the person's expressed words";
  if (value === "caregiver_interpretation") return "Caregiver interpretation, not the person's expressed wishes";
  if (value === "third_party_report") return "Third-party report, not direct capture";
  if (value === "professional_documented_assessment") return "Caregiver-reported professional documentation, not the person's own expression";
  return "Person-centred information with an unconfirmed source type";
}

function personVoiceCommunicationLabel(value?: string | null): string | null {
  const labels: Record<string, string> = {
    spoken: "Spoken words",
    written: "Written words",
    gesture_or_sign: "Sign or gesture",
    communication_aid: "Communication aid or device",
    supported_communication: "Supported communication",
    other: "Another clear method",
  };
  return value ? labels[value] || "Communication method recorded" : null;
}

function personVoiceCategoryLabel(value?: string | null): string {
  const labels: Record<string, string> = {
    identity_individuality: "Identity and individuality",
    personal_preferences: "Personal preferences",
    expressed_wishes: "Expressed wishes",
    communication: "Communication",
    daily_routines: "Daily routines",
    comfort_distress: "Comfort and distress",
    decision_participation: "Participation in decisions",
    personal_priorities: "Personal priorities",
  };
  return value ? labels[value] || "Person-centred information" : "Person-centred information";
}

function readableScope(value: string): string {
  if (value === "lcr_summary") return "Care record and Daily Care";
  if (value === "documents") return "Uploaded documents";
  if (value === "appointments") return "Appointments";
  if (value === "open_loops") return "Follow-ups and questions";
  return "Other care information";
}

function readableEvidenceType(value?: string | null): string {
  const key = (value || "").trim().toLowerCase();
  if (key.includes("document")) return "Document";
  if (key.includes("appointment")) return "Appointment";
  if (key.includes("daily") || key.includes("event")) return "Care update";
  if (key.includes("assertion") || key.includes("report")) return "Caregiver report";
  if (key.includes("decision")) return "Care decision";
  if (key.includes("action") || key.includes("follow")) return "Follow-up";
  return "Related care information";
}

function readableSection(value: string): string {
  const labels: Record<string, string> = {
    care_facts: "Saved care information", care_assertions: "Caregiver reports", care_events: "Care updates",
    care_decisions: "Care decisions", decision_outcomes: "What happened next", care_transitions: "Care changes",
    care_timeline_entries: "Care history", daily_care: "Daily Care", documents: "Documents",
    appointments: "Appointments", actions: "Follow-up actions", care_action_outcomes: "Follow-up outcomes",
    medications: "Medication reports", allergies: "Allergy information",
    evidence_review_records: "Reviews of notes and documents", evidence_claim_assessments: "Reviews of care details",
    evidence_freshness_assessments: "Checks on how recent information is", evidence_completeness_assessments: "Checks on what information is included",
    open_questions: "Questions that still need answers", information_gaps: "Information still needed",
    uncertainty_assessments: "Information that needs checking", medications_and_allergies: "Medications and allergies",
    "Person's perspective and wishes": "The person's perspective and wishes",
    "Third-party reports": "Third-party reports",
    "Caregiver-reported observations": "Caregiver observations",
    "Conflicting or uncertain information": "Conflicting or uncertain information",
  };
  return labels[value] ?? "Care information";
}

function claimSourceFor(draft: DraftPayload, item: { source_ref: string }, index: number) {
  const claim = draft.claim_provenance?.claims?.[index];
  return claim?.source_references?.find(source => source.source_ref === item.source_ref) ?? null;
}

function scopeForSourceType(sourceType: string): string {
  if (sourceType.startsWith("document_") || sourceType === "uploaded_document") return "documents";
  if (sourceType === "appointment") return "appointments";
  if (["care_action", "care_action_outcome", "open_question", "information_gap"].includes(sourceType)) return "open_loops";
  return "lcr_summary";
}

function requiredHandoffScopes(draft: DraftPayload, generationSections = caregiverVisibleBriefingSections(draft)): string[] {
  const sourceTypes = new Map<string, string>();
  for (const section of draft.sections) {
    for (const item of section.items) sourceTypes.set(item.source_table + ":" + item.source_id, item.source_type);
  }
  return [...new Set(generationSections.map(item => scopeForSourceType(sourceTypes.get(item.source_ref) ?? "care_fact")))];
}

function sourceKeysForScope(scope: string): Set<string> {
  if (scope === "documents") return new Set(["documents"]);
  if (scope === "appointments") return new Set(["appointments"]);
  if (scope === "open_loops") return new Set(["actions", "care_action_outcomes", "open_questions", "information_gaps", "uncertainty_assessments"]);
  return new Set(["care_facts", "care_assertions", "care_events", "care_decisions", "decision_outcomes", "care_transitions", "care_timeline_entries", "daily_care"]);
}

function plainLanguageSummaryForSections(
  summary: PlainLanguageHandoffSummary | undefined,
  sections: Array<{ source_ref: string }>,
): PlainLanguageHandoffSummary | undefined {
  if (summary?.status !== "ready_for_caregiver_review") return summary;
  const included = new Set(sections.map(item => item.source_ref));
  const overviewRefs = summary.overview_source_refs ?? [];
  if (!overviewRefs.length || overviewRefs.some(ref => !included.has(ref))) {
    return {
      status: "not_available",
      reason: "The short overview was removed because it referred to care details removed from this draft.",
    };
  }
  return {
    ...summary,
    key_points: (summary.key_points ?? []).filter(point =>
      Array.isArray(point.source_refs) && point.source_refs.length > 0 && point.source_refs.every(ref => included.has(ref))
    ),
  };
}

function buildShareText(draft: DraftPayload, audience: "family" | "professional", purpose: string, scopes: string[] = requiredHandoffScopes(draft), caregiverNote = "", generationSections = caregiverVisibleBriefingSections(draft)) {
  const lines = [
    audience === "family" ? "SolenOS Family Care Summary — Care Record" : "SolenOS Care Summary for Healthcare Professionals — Care Record",
    "Care recipient: " + (caregiverSafeAssistantText(draft.person_name) ?? "Person in this Care Record"),
    "Purpose: " + handoffPurposeLabel(purpose),
    "Prepared on: " + formatDate(draft.prepared_at),
    "Period covered: " + draft.window.days + " days (" + draft.window.from + " to " + draft.window.to + ")",
    ...(draft.selected_appointment ? [
      "Appointment: " + draft.selected_appointment.title,
      "Scheduled for: " + formatDate(draft.selected_appointment.scheduled_at),
      ...(draft.selected_appointment.provider ? ["Provider: " + draft.selected_appointment.provider] : []),
    ] : []),
    "",
    "Some details have not been checked or may be out of date. This document is for sharing care information, not medical advice.",
    ...(draft.generation?.sources_available && draft.generation.sources_considered !== undefined && draft.generation.sources_available > draft.generation.sources_considered ? ["This summary includes " + draft.generation.sources_considered + " of " + draft.generation.sources_available + " available care notes and updates. It is not the full Care Record."] : []),
    caregiverSafeGeneratedText(draft.warning) ?? "Some information may be incomplete. Review the details before sharing.",
    ...(draft.template_sections ?? []).filter(item => /medication/i.test(item.title)).map(item => caregiverSafeGeneratedText(item.coverage_note) || "Some medicine details could not be checked."),
    "",
  ];
  let truncated = false;
  const includedSourceKeys = new Set(scopes.flatMap(scope => [...sourceKeysForScope(scope)]));
  const sourceTypes = new Map<string, string>();
  const sourceDetails = new Map<string, Record<string, unknown>>();
  for (const group of draft.sections) for (const source of group.items) {
    const ref = source.source_table + ":" + source.source_id;
    sourceTypes.set(ref, source.source_type);
    sourceDetails.set(ref, source.details ?? {});
  }
  const generated = generationSections;
  const selectedSourceRefs = new Set(generated
    .filter(item => scopes.includes(scopeForSourceType(sourceTypes.get(item.source_ref) ?? "care_fact")))
    .map(item => item.source_ref));
  const plainSummary = draft.generation?.plain_language_summary;
  const overviewRefs = plainSummary?.overview_source_refs ?? [];
  const overviewInScope = overviewRefs.length > 0 && overviewRefs.every(ref => selectedSourceRefs.has(ref));
  if (plainSummary?.status === "ready_for_caregiver_review" && plainSummary.overview && overviewInScope) {
    lines.push(
      "\n## Short overview — check before sharing",
      caregiverSafeGeneratedText(plainSummary.overview) ?? "The short overview could not be displayed.",
    );
    for (const point of plainSummary.key_points ?? []) {
      if (!point.source_refs?.length || !point.source_refs.every(ref => selectedSourceRefs.has(ref))) continue;
      const labels = [...new Set(point.source_refs
        .map(ref => draft.generation?.sections.find(item => item.source_ref === ref)?.section)
        .filter((value): value is string => Boolean(value))
        .map(readableSection))];
      const wording = caregiverSafeGeneratedText(point.text);
      if (wording) lines.push("- " + wording + (labels.length ? " (Based on: " + labels.join(", ") + ")" : ""));
    }
    lines.push("Check this overview against the original entries below before sharing.", "");
  } else if (plainSummary?.status === "ready_for_caregiver_review" && plainSummary.overview && !overviewInScope) {
    lines.push("The short overview is not included because it refers to care details you have not selected to share.", "");
  } else if (plainSummary?.reason) {
    lines.push(caregiverSafeGeneratedText(plainSummary.reason) ?? "The original care entries are shown below.", "");
  }
  let displayedSourceNumber = 0;
  for (const item of generated) {
    if (!scopes.includes(scopeForSourceType(sourceTypes.get(item.source_ref) ?? "care_fact"))) continue;
    displayedSourceNumber += 1;
    const sectionHeader = "\n## " + readableSection(item.section);
    if (lines.join("\n").length + sectionHeader.length > 16500) { truncated = true; break; }
    lines.push(sectionHeader);
    const itemText = [
      "- " + ((draft.generation?.status === "source_only_fallback" ? caregiverReadableCaptureText(item.summary || item.text) ?? caregiverSafeAssistantText(item.summary || item.text) : caregiverSafeGeneratedText(item.summary || item.text)) ?? "Some details are not available in this preview."),
      ...(item.supporting_quote ? ["Original words: " + (caregiverReadableCaptureText(item.supporting_quote) ?? "Original wording is unavailable in this preview.")] : []),
      ...(item.source_attribution?.person_voice_context ? [
        "What the person said or chose: " + personVoiceCategoryLabel(item.source_attribution?.person_voice_context?.category),
        "Who shared this information: " + personVoiceSourceKindLabel(item.source_attribution?.person_voice_context?.source_kind),
        ...(item.source_attribution?.person_voice_context?.contributor_label ? ["Contributor: " + (caregiverSafeGeneratedText(item.source_attribution?.person_voice_context?.contributor_label) ?? "Not recorded")] : []),
        ...(personVoiceCommunicationLabel(item.source_attribution?.person_voice_context?.communication_method) ? ["How the person communicated: " + personVoiceCommunicationLabel(item.source_attribution?.person_voice_context?.communication_method)] : []),
        ...(item.source_attribution?.person_voice_context?.support_used ? ["Help used to communicate: " + (caregiverSafeGeneratedText(item.source_attribution?.person_voice_context?.support_used) ?? "Not recorded")] : []),
        ...(item.source_attribution?.person_voice_context?.record_kind === "care_decision_participation" ? [
          "Decision considered: " + (caregiverSafeGeneratedText(item.source_attribution?.person_voice_context?.decision_under_consideration) ?? "Not recorded"),
          "How the person took part: " + readableStatus(item.source_attribution?.person_voice_context?.participation || "not_recorded"),
          "What happened with the decision: " + readableStatus(item.source_attribution?.person_voice_context?.outcome || "not_recorded"),
          "How this relates to what the person wants: " + readableStatus(item.source_attribution?.person_voice_context?.relationship_to_wishes || "not_assessed"),
          ...(item.source_attribution?.person_voice_context?.person_expression ? ["What the caregiver says the person communicated: " + (caregiverReadableCaptureText(item.source_attribution?.person_voice_context?.person_expression) ?? "Not available")] : []),
          ...(item.source_attribution?.person_voice_context?.unresolved_questions ? ["Questions still open: " + (caregiverSafeGeneratedText(item.source_attribution?.person_voice_context?.unresolved_questions) ?? "Not available")] : []),
          "This record does not prove that the person agreed. No response does not mean yes.",
        ] : []),
        "This may not reflect what the person wants now. The exact wording has not been independently checked.",
      ] : []),
      "How it was reported: " + readableStatus(item.epistemic_status || "not_recorded"),
      "Review: " + readableStatus(item.record_status || "not_recorded"),
      "Please check: " + (item.semantic_entailment_status === "source_text_only_no_paraphrase"
        ? "This uses the exact words from the saved note. They have not been rewritten."
        : "Please check that this summary means the same thing as the saved note."),
      "When it happened: " + formatDate(item.event_at),
      "When it was saved: " + formatDate(item.recorded_at),
      "Date note: " + (item.stale_warning ? "This information may be old. Check it before relying on it." : "No warning that this information is old."),
      "Related care detail: " + displayedSourceNumber,
      ...(scopeForSourceType(sourceTypes.get(item.source_ref) ?? "care_fact") === "documents" ? [
        "Document: saved",
        "Pages in the document: " + (Array.isArray(sourceDetails.get(item.source_ref)?.page_references) ? (sourceDetails.get(item.source_ref)?.page_references as unknown[]).map(value => String(value)).join(", ") : "not recorded"),
      ] : []),
    ].join("\n");
    if (lines.join("\n").length + itemText.length > 16500) { truncated = true; break; }
    lines.push(itemText);
  }
  for (const note of draft.caregiver_notes ?? []) {
    const line = "\nCaregiver note (not confirmed by a healthcare professional): " + note.text;
    if (lines.join("\n").length + line.length > 16500) { truncated = true; break; }
    lines.push(line);
  }
  if (caregiverNote.trim()) {
    const line = "\nCaregiver note (not confirmed by a healthcare professional): " + caregiverNote.trim();
    if (lines.join("\n").length + line.length > 16500) truncated = true;
    else lines.push(line);
  }
  if (draft.retrieval_complete === false) {
    lines.push("\n## Important: some saved information could not be included");
    for (const partial of draft.partial_sources ?? []) {
      lines.push("- " + readableSection(partial.source) + ": at least " + partial.returned_count + " saved details were included; more may be available.");
    }
    lines.push("This summary does not include everything in your Care Record. Open the Care Record and check the notes and documents before sharing.");
  }
  lines.push("\n## What information was available");
  for (const [name, value] of Object.entries(draft.source_statuses)) {
    const line = "- " + (caregiverSafeGeneratedText(value.label) || readableSection(name)) + ": " + readableStatus(value.status) + (caregiverSafeGeneratedText(value.reason) ? " (" + caregiverSafeGeneratedText(value.reason) + ")" : "") + "; " + value.count + (value.count === 1 ? " saved detail" : " saved details");
    if (lines.join("\n").length + line.length > 17500) { truncated = true; break; }
    lines.push(line);
  }
  for (const limitation of draft.limitations) {
    if (limitation.status !== "partial" && !includedSourceKeys.has(limitation.source)) continue;
    const line = "- " + readableSection(limitation.source) + ": " + readableStatus(limitation.status) + (caregiverSafeGeneratedText(limitation.reason) ? " (" + caregiverSafeGeneratedText(limitation.reason) + ")" : "");
    if (lines.join("\n").length + line.length > 17500) { truncated = true; break; }
    lines.push(line);
  }
  if (truncated) lines.push("\nThis preview is shortened. The saved summary keeps all the information you chose to share.");
  return { text: lines.join("\n").slice(0, 18000) };
}

export function CareHandoffSharing({ draft, audience, purpose, onResumeDraft, resumeDraftId }: CareHandoffSharingProps) {
  const { profileVersion, loading: adaptationLoading } = useCaregiverAdaptationPolicy();
  const usageVersionProperties: Record<string, string | number | boolean> = adaptationLoading || profileVersion === null ? {} : { adaptation_version: profileVersion };
  const [showHistory, setShowHistory] = useState(false);
  const [preparePurpose, setPreparePurpose] = useState<HandoffDraftPurpose>("family_transition");
  const [prepareAudience, setPrepareAudience] = useState<"family" | "professional">("family");
  const [prepareWindowDays, setPrepareWindowDays] = useState<HandoffWindowDays>("30");
  const [prepareWindowMode, setPrepareWindowMode] = useState<HandoffWindowMode>("rolling");
  const [prepareWindowStart, setPrepareWindowStart] = useState("");
  const [prepareWindowEnd, setPrepareWindowEnd] = useState("");
  const [appointmentOptions, setAppointmentOptions] = useState<AppointmentOption[]>([]);
  const [prepareAppointmentId, setPrepareAppointmentId] = useState("");
  const [taskContextRestored, setTaskContextRestored] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [prepareError, setPrepareError] = useState("");
  const [prepareNotice, setPrepareNotice] = useState("");
  const prepareRequestId = useRef<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmedSharedDraftId, setConfirmedSharedDraftId] = useState<string | null>(null);
  const [directory, setDirectory] = useState<Recipient[]>([]);
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [savedDrafts, setSavedDrafts] = useState<Array<DraftPayload & { updated_at?: string }>>([]);
  const [directoryError, setDirectoryError] = useState(false);
  const [consentRequired, setConsentRequired] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [draftsError, setDraftsError] = useState(false);
  const [draftsLoaded, setDraftsLoaded] = useState(false);
  const [appointmentOptionsError, setAppointmentOptionsError] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([]);
  const [expiryDays, setExpiryDays] = useState("7");
  const [summaryText, setSummaryText] = useState("");
  const [caregiverNote, setCaregiverNote] = useState("");
  const [selectedScope, setSelectedScope] = useState<string[]>([]);
  const [editedSections, setEditedSections] = useState<NonNullable<DraftPayload["generation"]>["sections"]>([]);
  const [revisionHistory, setRevisionHistory] = useState<DraftRevision[]>([]);
  const loadedScopeRef = useRef<{ personId: string; caregiverId: string } | null>(null);
  const loadSequenceRef = useRef(0);
  const autoResumeAttemptRef = useRef<string | null>(null);
  const [sourceFreshness, setSourceFreshness] = useState<{ status: string; stale_source_count?: number; unknown_source_count?: number } | null>(null);
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [incompleteSourcesAcknowledgedFor, setIncompleteSourcesAcknowledgedFor] = useState<string | null>(null);
  // Bind the acknowledgement to the exact saved draft revision. Editing an
  // existing draft must require a fresh review of its current limitations.
  const incompleteSourcesAcknowledgementKey = draft
    ? `${draft.draft_id}:${draft.revision_number ?? 1}`
    : null;
  const incompleteSourcesAcknowledged = Boolean(
    incompleteSourcesAcknowledgementKey
    && incompleteSourcesAcknowledgedFor === incompleteSourcesAcknowledgementKey
  );
  const [reviewedSourceRefs, setReviewedSourceRefs] = useState<string[]>([]);
  const [activeInbox, setActiveInbox] = useState<InboxItem | null>(null);
  const [activeSnapshot, setActiveSnapshot] = useState<Snapshot | null>(null);
  const [incomingReviewConfirmed, setIncomingReviewConfirmed] = useState(false);
  const shareRequestId = useRef<string | null>(null);
  const shareExpiry = useRef<string | null>(null);

  useEffect(() => {
    const context = readTaskAdaptiveContext();
    if (context.handoffPreparePurpose) setPreparePurpose(context.handoffPreparePurpose);
    if (context.handoffPrepareAudience) setPrepareAudience(context.handoffPrepareAudience);
    if (context.handoffPrepareWindowDays) setPrepareWindowDays(context.handoffPrepareWindowDays);
    if (context.handoffPrepareWindowMode) setPrepareWindowMode(context.handoffPrepareWindowMode);
    if (context.handoffPrepareWindowStart) setPrepareWindowStart(context.handoffPrepareWindowStart);
    if (context.handoffPrepareWindowEnd) setPrepareWindowEnd(context.handoffPrepareWindowEnd);
    if (context.handoffPrepareAppointmentId) setPrepareAppointmentId(context.handoffPrepareAppointmentId);
    setTaskContextRestored(true);
  }, []);

  useEffect(() => {
    if (!taskContextRestored) return;
    updateTaskAdaptiveContext({
      handoffPreparePurpose: preparePurpose,
      handoffPrepareAudience: prepareAudience,
      handoffPrepareWindowDays: prepareWindowDays,
      handoffPrepareWindowMode: prepareWindowMode,
      handoffPrepareWindowStart: prepareWindowStart || null,
      handoffPrepareWindowEnd: prepareWindowEnd || null,
      handoffPrepareAppointmentId: prepareAppointmentId || null,
    });
  }, [preparePurpose, prepareAudience, prepareWindowDays, prepareWindowMode, prepareWindowStart, prepareWindowEnd, prepareAppointmentId, taskContextRestored]);

  const eligibleRecipients = useMemo(() => directory.filter(item => item.can_receive_handoff), [directory]);
  const ineligibleRecipients = useMemo(() => directory.filter(item => !item.can_receive_handoff), [directory]);

  const load = useCallback(async () => {
    const requestSequence = ++loadSequenceRef.current;
    const isCurrentRequest = () => loadSequenceRef.current === requestSequence;
    setLoading(true);
    setDirectoryError(false);
    setHistoryError(false);
    setDraftsError(false);
    setDraftsLoaded(false);
    setAppointmentOptionsError(false);
    let requestPersonId: string | null = null;
    let requestCaregiverId: string | null = null;
    try {
      const session = await ensureAnonymousSession();
      if (!isCurrentRequest()) return;
      requestPersonId = session.person?.id ?? null;
      requestCaregiverId = session.caregiver?.id ?? null;
      if (!requestPersonId || !requestCaregiverId) throw new Error("A valid Care Record session is required.");
      if (loadedScopeRef.current && (
        loadedScopeRef.current.personId !== requestPersonId
        || loadedScopeRef.current.caregiverId !== requestCaregiverId
      )) {
        setDirectory([]);
        setInbox([]);
        setOutbox([]);
        setSavedDrafts([]);
        setAppointmentOptions([]);
        setAppointmentOptionsError(true);
        setPrepareAppointmentId("");
        setSelectedRecipients([]);
        setSelectedScope([]);
        setConsentRequired(true);
        setSummaryText("");
        setCaregiverNote("");
        setEditedSections([]);
        setRevisionHistory([]);
        setSourceFreshness(null);
        setReviewConfirmed(false);
        setReviewedSourceRefs([]);
        setActiveInbox(null);
        setActiveSnapshot(null);
        setIncomingReviewConfirmed(false);
        setError("");
        setNotice("");
        setPrepareError("");
        setPrepareNotice("");
        prepareRequestId.current = null;
        shareRequestId.current = null;
        shareExpiry.current = null;
      }
      loadedScopeRef.current = { personId: requestPersonId, caregiverId: requestCaregiverId };
      // Handoff inbox and recipient discovery require the caregiver's persisted
      // privacy/multi-caregiver acknowledgements. Read that state first so a
      // normal first-use session does not generate avoidable 403 responses.
      const consent = await getJSON("/consent") as { verified?: boolean; required?: boolean };
      if (!isCurrentRequest()) return;
      const canUseHandoffs = consent.verified === true && consent.required === false;
      setConsentRequired(!canUseHandoffs);
      const [directoryResult, inboxResult, outboxResult, draftsResult, appointmentsResult] = await Promise.allSettled([
        canUseHandoffs
          ? getJSON("/handoffs/directory/recipients") as Promise<{ items?: Recipient[] }>
          : Promise.resolve({ items: [] as Recipient[] }),
        canUseHandoffs
          ? getJSON("/handoffs/inbox") as Promise<{ items?: InboxItem[] }>
          : Promise.resolve({ items: [] as InboxItem[] }),
        canUseHandoffs
          ? getJSON("/handoffs/outbox") as Promise<{ items?: OutboxItem[] }>
          : Promise.resolve({ items: [] as OutboxItem[] }),
        getJSON("/handoff-drafts?limit=10") as Promise<{ items?: Array<DraftPayload & { updated_at?: string }> }>,
        getJSON("/handoff-drafts/appointments") as Promise<{ items?: AppointmentOption[] }>,
      ]);
      if (!isCurrentRequest()) return;
      if (directoryResult.status === "fulfilled" && Array.isArray(directoryResult.value.items)) setDirectory(directoryResult.value.items);
      else setDirectoryError(true);
      if (inboxResult.status === "fulfilled" && Array.isArray(inboxResult.value.items)) setInbox(inboxResult.value.items);
      else setHistoryError(true);
      if (outboxResult.status === "fulfilled" && Array.isArray(outboxResult.value.items)) setOutbox(outboxResult.value.items);
      else setHistoryError(true);
      if (draftsResult.status === "fulfilled" && Array.isArray(draftsResult.value.items)) setSavedDrafts(draftsResult.value.items);
      else setDraftsError(true);
      if (appointmentsResult.status === "fulfilled" && Array.isArray(appointmentsResult.value.items)) {
        setAppointmentOptions(appointmentsResult.value.items);
        setAppointmentOptionsError(false);
      } else {
        setAppointmentOptionsError(true);
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      const accessDenied = cause instanceof ApiResponseError
        ? cause.status === 401 || cause.status === 403
        : /401|403|unauthori[sz]ed|forbidden|access denied|not authenticated|not authorized|session.*required|authentication/i.test(message);
      if (isCurrentRequest()) {
        if (!requestPersonId || !requestCaregiverId || accessDenied) {
          setDirectory([]);
          setInbox([]);
          setOutbox([]);
          setSavedDrafts([]);
          setAppointmentOptions([]);
          setSelectedRecipients([]);
          setSelectedScope([]);
          setConsentRequired(true);
          setActiveInbox(null);
          setActiveSnapshot(null);
          loadedScopeRef.current = null;
        }
        setDirectoryError(true);
        setHistoryError(true);
        setDraftsError(true);
        setAppointmentOptionsError(true);
      }
    } finally {
      if (isCurrentRequest()) { setLoading(false); setDraftsLoaded(true); }
    }
  }, []);

  useEffect(() => {
    const refreshForSessionChange = () => void load();
    window.addEventListener("personIdChanged", refreshForSessionChange);
    void load();
    return () => window.removeEventListener("personIdChanged", refreshForSessionChange);
  }, [load]);

  useEffect(() => {
    if (!resumeDraftId) { autoResumeAttemptRef.current = null; return; }
    if (draft?.draft_id === resumeDraftId || !onResumeDraft || loading || !draftsLoaded) return;
    if (!savedDrafts.some((item) => item.draft_id === resumeDraftId)) {
      if (!draftsError) setError("This saved summary is not available in the current Care Record. Open it from Saved summaries if it is still listed.");
      return;
    }
    if (autoResumeAttemptRef.current === resumeDraftId) return;
    autoResumeAttemptRef.current = resumeDraftId;
    setError("");
    let active = true;
    void ensureAnonymousSession()
      .then(() => getJSON("/handoff-drafts/" + encodeURIComponent(resumeDraftId)))
      .then((value) => {
        if (!active) return;
        const full = value as DraftPayload;
        if (full.draft_id === resumeDraftId) onResumeDraft(full);
        else setError("The saved summary could not be matched to this Care Record. Open it from Saved summaries instead.");
      })
      .catch(() => { if (active) setError("The saved summary could not be reopened. Your saved draft has not been changed."); });
    return () => { active = false; };
  }, [resumeDraftId, draft?.draft_id, savedDrafts, draftsLoaded, loading, draftsError, onResumeDraft]);

  useEffect(() => {
    setSelectedScope([]);
  }, [draft?.draft_id]);

  useEffect(() => {
    setCaregiverNote("");
    setEditedSections(caregiverVisibleBriefingSections(draft));
    setReviewedSourceRefs([]);
    setReviewConfirmed(false);
  }, [draft?.draft_id]);

  useEffect(() => {
    // Any content edit invalidates every prior source acknowledgement, even
    // when the source IDs stay the same. A caregiver must re-check the revised
    // wording, dates and uncertainty labels before sharing.
    setReviewedSourceRefs([]);
    setReviewConfirmed(false);
  }, [editedSections]);

  useEffect(() => {
    if (!draft || !audience || !purpose) {
      setSummaryText("");
      setReviewConfirmed(false);
      return;
    }
    const prepared = buildShareText(draft, audience, purpose === "today" ? "Taking over today" : purpose === "appointment" ? "Doctor's appointment" : "Full care overview", selectedScope, caregiverNote, editedSections);
    setSummaryText(prepared.text);
    setReviewConfirmed(false);
  }, [draft, audience, purpose, selectedScope, caregiverNote, editedSections]);

  useEffect(() => {
    if (!draft?.draft_id) {
      setRevisionHistory([]);
      setSourceFreshness(null);
      return;
    }
    let active = true;
    void ensureAnonymousSession().then(() => getJSON("/handoff-drafts/" + encodeURIComponent(draft.draft_id))).then((saved) => {
      if (!active) return;
      const record = saved as {
        revision_history?: DraftRevision[];
        source_freshness?: { status: string; stale_source_count?: number; unknown_source_count?: number };
        caregiver_notes?: Array<{ text: string; attribution: string }>;
      };
      setRevisionHistory(record.revision_history ?? []);
      setSourceFreshness(record.source_freshness ?? null);
      const note = record.caregiver_notes?.find(item => item.attribution === "caregiver_authored_unverified")?.text;
      if (note) setCaregiverNote(note);
    }).catch(() => {
      if (active) setSourceFreshness({ status: "unknown" });
    });
    return () => { active = false; };
  }, [draft?.draft_id]);

  async function prepareHandoffDraft() {
    if (preparing) return;
    if (preparePurpose === "professional_appointment" && appointmentOptionsError) {
      setPrepareError("We couldn't check saved appointments. Refresh before preparing an appointment briefing.");
      return;
    }
    if (preparePurpose === "professional_appointment" && !prepareAppointmentId) {
      setPrepareError("Choose the saved appointment this briefing is for.");
      return;
    }
    if (preparePurpose === "professional_appointment" && appointmentOptions.some(item => item.id === prepareAppointmentId && item.dependency_review_status === "review_required")) {
      setPrepareError("This appointment was affected by a care correction. Review the updated appointment before preparing a summary.");
      return;
    }
    let reportingWindow: { window_days: number; window_mode: HandoffWindowMode; window_start?: string; window_end?: string } = {
      window_days: Number(prepareWindowDays),
      window_mode: "rolling",
    };
    if (prepareWindowMode === "fixed") {
      const start = localDateBoundary(prepareWindowStart, false);
      const end = localDateBoundary(prepareWindowEnd, true);
      if (!start || !end || end.getTime() <= start.getTime()) {
        setPrepareError("Choose a valid start date and an end date after it.");
        return;
      }
      const duration = end.getTime() - start.getTime();
      if (duration > 365 * 24 * 60 * 60 * 1000) {
        setPrepareError("A handoff reporting range cannot exceed 365 days.");
        return;
      }
      reportingWindow = {
        window_days: Math.max(1, Math.min(365, inclusiveCalendarDays(prepareWindowStart, prepareWindowEnd))),
        window_mode: "fixed",
        window_start: start.toISOString(),
        window_end: end.toISOString(),
      };
    }
    const measuredTask = beginProductUsageTask("handoffs", "handoff_action", { action: "prepare_draft", purpose: preparePurpose, ...usageVersionProperties });
    setPreparing(true);
    setPrepareError("");
    setPrepareNotice("");
    const requestId = prepareRequestId.current ?? (
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : "handoff-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2)
    );
    prepareRequestId.current = requestId;
    try {
      // postJSON performs the authoritative session check/refresh itself.
      // Avoid a second, independent bootstrap wait that can leave the UI
      // stuck before the request is ever sent.
      const prepared = await postJSON("/handoff-drafts/prepare", {
        purpose: preparePurpose,
        audience: prepareAudience,
        ...reportingWindow,
        appointment_id: preparePurpose === "professional_appointment" ? prepareAppointmentId : null,
      }, { "X-Request-ID": requestId }) as DraftPayload;
      if (!prepared?.draft_id || !Array.isArray(prepared.sections)) {
        throw new Error("The saved summary could not be confirmed.");
      }
      window.dispatchEvent(new CustomEvent("taskChangesSaved", { detail: { task: "handoff" } }));
      setSavedDrafts(current => [
        prepared,
        ...current.filter(item => item.draft_id !== prepared.draft_id),
      ].slice(0, 10));
      prepareRequestId.current = null;
      setPrepareNotice(
        ["generated", "source_only_fallback"].includes(prepared.generation_status ?? "") && prepared.validation_status === "exact_quote_reference_validation_passed"
          ? "Draft saved for your review. Nothing has been shared or added to the Care Record."
          : "Draft saved with source availability and limitations. Review the available records; no information has been shared or added to the Care Record."
      );
      onResumeDraft?.(prepared);
      completeProductUsageTask(measuredTask);
    } catch (cause) {
      if (isDefinitiveProductUsageFailure(cause)) failProductUsageTask(measuredTask, "server_rejected");
      // Retain the same request ID. If the server saved the draft but the
      // response was interrupted, retrying retrieves that same persisted draft.
      setPrepareError("The care summary could not be prepared. Check your connection and try again. Your Care Record has not changed.");
    } finally {
      setPreparing(false);
    }
  }

  async function saveDraftRevision() {
    if (!draft?.draft_id) return;
    const measuredTask = beginProductUsageTask("handoffs", "handoff_action", { action: "save_draft_revision", ...usageVersionProperties });
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await ensureAnonymousSession();
      const content = {
        template_sections: draft.template_sections ?? [],
        sections: draft.sections,
        generation: draft.generation ? { ...draft.generation, sections: editedSections, plain_language_summary: plainLanguageSummaryForSections(draft.generation.plain_language_summary, editedSections) } : draft.generation,
        caregiver_notes: caregiverNote.trim()
          ? [{ text: caregiverNote.trim(), attribution: "caregiver_authored_unverified" }]
          : [],
      };
      await putJSON("/handoff-drafts/" + encodeURIComponent(draft.draft_id), { content });
      const saved = await getJSON("/handoff-drafts/" + encodeURIComponent(draft.draft_id)) as DraftPayload & {
        revision_history?: DraftRevision[];
        source_freshness?: { status: string; stale_source_count?: number; unknown_source_count?: number };
      };
      window.dispatchEvent(new CustomEvent("taskChangesSaved", { detail: { task: "handoff" } }));
      setRevisionHistory(saved.revision_history ?? []);
      setSourceFreshness(saved.source_freshness ?? null);
      setEditedSections(saved.generation?.sections ?? []);
      setCaregiverNote(saved.caregiver_notes?.[0]?.text ?? "");
      setIncompleteSourcesAcknowledgedFor(null);
      setReviewConfirmed(false);
      // The saved server revision is the new review authority. Refresh the
      // parent draft so revision-bound acknowledgements cannot remain valid
      // against a stale prop after an edit.
      onResumeDraft?.(saved);
      setNotice("Your changes were saved. They have not been approved or shared.");
      await load();
      completeProductUsageTask(measuredTask);
    } catch (saveError) {
      if (isDefinitiveProductUsageFailure(saveError)) failProductUsageTask(measuredTask, "server_rejected");
      setError("Your changes could not be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function shareReviewedFamilyHandoff() {
    if (draft?.dependency_reassessment_status === "review_required") {
      setError("A care detail used in this summary was corrected. Prepare a new summary before sharing.");
      return;
    }
    if (sourceFreshness?.status !== "current") {
      setError("This summary may be out of date or could not be checked. Prepare a new draft before sharing.");
      return;
    }
    if (!draft || audience !== "family") {
      setError("SolenOS cannot yet confirm that a recipient is a healthcare professional, so professional sharing is not available.");
      return;
    }
    if (draft.retrieval_complete === false && !incompleteSourcesAcknowledged) {
      setError("Review the missing or incomplete care information and acknowledge it before sharing.");
      return;
    }
    if (!["generated", "source_only_fallback"].includes(draft.generation_status ?? "") || draft.validation_status !== "exact_quote_reference_validation_passed") {
      setError("This summary is not ready to share yet.");
      return;
    }
    const expectedSourceRefs = [...new Set(editedSections.map(item => item.source_ref))];
    if (!reviewConfirmed || expectedSourceRefs.length === 0 || expectedSourceRefs.some(ref => !reviewedSourceRefs.includes(ref)) || !summaryText.trim() || editedSections.length === 0 || selectedRecipients.length === 0 || selectedScope.length === 0) {
      setError("Check the full summary and choose at least one caregiver before sharing.");
      return;
    }
    const measuredTask = beginProductUsageTask("handoffs", "handoff_action", { action: "share_reviewed_family_handoff", ...usageVersionProperties });
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const session = await ensureAnonymousSession();
      const requestId = shareRequestId.current ?? (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : "handoff-" + Date.now());
      shareRequestId.current = requestId;
      const expiresAt = shareExpiry.current ?? new Date(Date.now() + Number(expiryDays) * 24 * 60 * 60 * 1000).toISOString();
      shareExpiry.current = expiresAt;
      const content = {
        template_sections: draft.template_sections ?? [],
        sections: draft.sections,
        generation: draft.generation ? { ...draft.generation, sections: editedSections, plain_language_summary: plainLanguageSummaryForSections(draft.generation.plain_language_summary, editedSections) } : draft.generation,
        caregiver_notes: caregiverNote.trim() ? [caregiverNote.trim()] : [],
      };
      await putJSON("/handoff-drafts/" + encodeURIComponent(draft.draft_id), { content });
      const approval = await postJSON("/handoff-drafts/" + encodeURIComponent(draft.draft_id) + "/approve", {
        recipient_caregiver_ids: selectedRecipients,
        scope: [...selectedScope].sort(),
        expires_at: expiresAt,
        reviewed_source_refs: expectedSourceRefs.filter(ref => reviewedSourceRefs.includes(ref)),
        semantic_review_acknowledged: true,
        incomplete_sources_acknowledged: incompleteSourcesAcknowledged,
      }) as {
        care_continuity_execution?: { stages?: Record<string, string> } | null;
      };
      const sourceStages = approval?.care_continuity_execution?.stages;
      if (sourceStages && (
        sourceStages.handoff_draft !== "verified" ||
        sourceStages.handoff_draft_revision !== "verified" ||
        sourceStages.reconciliation !== "not_applicable_read_only_output"
      )) {
        throw new Error("SolenOS could not check the saved summary. Sharing was stopped.");
      }
      const created = await postJSON("/handoffs", {
        person_id: session.person.id,
        draft_id: draft.draft_id,
        recipient_caregiver_ids: selectedRecipients,
        scope: [...selectedScope].sort(),
        expires_at: expiresAt,
      }, { "X-Request-ID": requestId }) as { id: string };
      if (!created?.id) throw new Error("SolenOS could not confirm that the summary was shared.");
      setConfirmedSharedDraftId(draft.draft_id);
      // The server has now marked the approved draft as shared. Refresh
      // that authoritative lifecycle state instead of leaving the preview
      // showing the earlier "Approved to share" state.
      try {
        const sharedDraft = await getJSON("/handoff-drafts/" + encodeURIComponent(draft.draft_id)) as DraftPayload;
        onResumeDraft?.(sharedDraft);
      } catch {
        // The share itself is already confirmed; a failed draft refresh must
        // not turn a successful share into a reported failure.
      }
      window.dispatchEvent(new CustomEvent("taskChangesSaved", { detail: { task: "handoff" } }));
      setNotice("Your summary was shared with the selected caregivers. SolenOS checked the saved care information; sharing did not change your Care Record. Access ends " + formatDate(expiresAt) + ".");
      setReviewConfirmed(false);
      setSelectedRecipients([]);
      setCaregiverNote("");
      shareRequestId.current = null;
      shareExpiry.current = null;
      await load();
      completeProductUsageTask(measuredTask);
    } catch (shareError) {
      if (isDefinitiveProductUsageFailure(shareError)) failProductUsageTask(measuredTask, "server_rejected");
      setError("Your summary could not be shared. Refresh the list to check before trying again.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(item: OutboxItem) {
    if (!window.confirm("Stop sharing this summary? The recipients will no longer be able to open it.")) return;
    const measuredTask = beginProductUsageTask("handoffs", "handoff_action", { action: "revoke_shared_handoff", ...usageVersionProperties });
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await postJSON("/handoffs/" + encodeURIComponent(item.id) + "/revoke", {});
      setNotice("Sharing has stopped. This cannot take back information already seen or saved by a recipient.");
      await load();
      completeProductUsageTask(measuredTask);
    } catch (cause) {
      if (isDefinitiveProductUsageFailure(cause)) failProductUsageTask(measuredTask, "server_rejected");
      setError("SolenOS could not stop sharing this summary. Refresh the list to check its status.");
    } finally {
      setBusy(false);
    }
  }

  async function reviewIncoming(item: InboxItem) {
    setBusy(true);
    setError("");
    setActiveInbox(item);
    setActiveSnapshot(null);
    setIncomingReviewConfirmed(false);
    try {
      const result = await getJSON("/handoffs/" + encodeURIComponent(item.id) + "/summary") as {
        summary?: Snapshot;
        source_freshness?: NonNullable<Snapshot["source_freshness"]>;
      };
      setActiveSnapshot(result.summary
        ? { ...result.summary, source_freshness: result.source_freshness ?? { status: "unavailable" } }
        : null);
    } catch {
      setError("The shared summary could not be opened. Access may have expired or been revoked.");
      setActiveInbox(null);
    } finally {
      setBusy(false);
    }
  }

  async function acceptIncoming() {
    if (!activeInbox || !activeSnapshot || !incomingReviewConfirmed) return;
    const measuredTask = beginProductUsageTask("handoffs", "handoff_action", { action: "accept_incoming_handoff", ...usageVersionProperties });
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (activeInbox.status !== "accepted") {
        await postJSON("/handoffs/" + encodeURIComponent(activeInbox.id) + "/accept", {});
      }
      await postJSON("/handoffs/" + encodeURIComponent(activeInbox.id) + "/acknowledge", {
        acknowledgement: "I reviewed the caregiver-provided care summary.",
      });
      setNotice("Receipt and review acknowledgment were recorded. This does not verify every statement or complete the listed actions.");
      setActiveInbox(null);
      setActiveSnapshot(null);
      setIncomingReviewConfirmed(false);
      await load();
      completeProductUsageTask(measuredTask);
    } catch (cause) {
      if (isDefinitiveProductUsageFailure(cause)) failProductUsageTask(measuredTask, "server_rejected");
      setError("SolenOS could not save your response. Refresh the list to check whether it was received.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="companion-handoff-sharing" aria-busy={loading || preparing || busy} style={{ marginTop: 14, display: "grid", gap: 12, minWidth: 0, width: "100%" }}>
      <section data-task-unsaved style={{ ...panel, marginTop: 0 }} aria-labelledby="prepare-handoff-heading">
        <h4 id="prepare-handoff-heading" tabIndex={-1} style={{ marginTop: 0 }}>Prepare a care summary to share</h4>
        <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.55, color: "#667267" }}>
          SolenOS gathers the saved care information for the selected handoff. Review the draft before sharing. Missing or uncertain information stays clearly identified.
        </p>
        <ContextualHelp label="What happens before anything is shared?">
          <p>Preparing a draft does not send it. Check the selected audience and time period, review the included information and its sources, acknowledge anything missing, choose recipients and confirm sharing. SolenOS only reports a share after the sharing action is confirmed.</p>
        </ContextualHelp>
        <form onSubmit={event => { event.preventDefault(); void prepareHandoffDraft(); }} style={{ display: "grid", gap: 10 }}>
          <label style={{ display: "grid", gap: 5, fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>
            Who is this summary for?
            <select value={prepareAudience} onChange={event => {
              const next = event.target.value as "family" | "professional";
              setPrepareAudience(next);
              prepareRequestId.current = null;
              setPrepareError("");
              if (next === "professional" && preparePurpose === "family_transition") {
                setPreparePurpose("professional_appointment");
              }
              if (next === "family" && preparePurpose === "professional_appointment") {
                setPreparePurpose("family_transition");
                setPrepareAppointmentId("");
              }
            }} style={field} disabled={preparing}>
              <option value="family">Family caregiver</option>
              <option value="professional">Healthcare professional — private review only</option>
            </select>
          </label>
          <label style={{ display: "grid", gap: 5, fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>
            Why are you sharing it?
            <select value={preparePurpose} onChange={event => {
              const next = event.target.value as HandoffDraftPurpose;
              setPreparePurpose(next);
              prepareRequestId.current = null;
              setPrepareError("");
              if (next !== "professional_appointment") setPrepareAppointmentId("");
            }} style={field} disabled={preparing}>
              {prepareAudience === "family" ? (
                <>
                  <option value="family_transition">Taking over today</option>
                  <option value="professional_appointment">Preparing for an appointment</option>
                  <option value="return_to_care">Returning to care</option>
                  <option value="hospital_discharge">Hospital discharge</option>
                  <option value="period_summary">Full care overview</option>
                </>
              ) : (
                <>
                  <option value="professional_appointment">Doctor’s appointment</option>
                  <option value="hospital_discharge">Hospital discharge</option>
                  <option value="period_summary">Full care overview</option>
                </>
              )}
            </select>
          </label>
          {preparePurpose === "professional_appointment" && (
            <label style={{ display: "grid", gap: 5, fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>
              Which saved appointment is this briefing for?
              <select value={prepareAppointmentId} onChange={event => {
                setPrepareAppointmentId(event.target.value);
                prepareRequestId.current = null;
                setPrepareError("");
              }} style={field} disabled={preparing || loading || appointmentOptionsError || appointmentOptions.length === 0}>
                <option value="">Choose an appointment</option>
                {appointmentOptions.map(item => (
                  <option key={item.id} value={item.id} disabled={item.dependency_review_status === "review_required"}>
                    {(item.title || "Appointment") + " · " + formatDate(item.scheduled_at) + (item.provider ? " · " + item.provider : "") + (item.dependency_review_status === "review_required" ? " · Needs review after a care correction" : "")}
                  </option>
                ))}
              </select>
              {appointmentOptionsError && <span role="alert" style={{ color: "#8a3d36" }}>We couldn't check saved appointments. Refresh before preparing an appointment briefing.</span>}
              {loading && appointmentOptions.length === 0 && <span style={{ color: "#667267" }}>Checking saved appointments…</span>}
              {!loading && !appointmentOptionsError && appointmentOptions.length === 0 && <span style={{ color: "#667267" }}>No saved appointments are available. Add the appointment to this Care Record before preparing its briefing.</span>}
              {!loading && !appointmentOptionsError && appointmentOptions.some(item => item.dependency_review_status === "review_required") && <span role="status" style={{ color: "#765b2b" }}>Appointments affected by a care correction must be reviewed before they can be used in a summary.</span>}
            </label>
          )}
          <label style={{ display: "grid", gap: 5, fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>
            Reporting window
            <select value={prepareWindowMode} onChange={event => {
              setPrepareWindowMode(event.target.value as HandoffWindowMode);
              prepareRequestId.current = null;
              setPrepareError("");
            }} style={field} disabled={preparing}>
              <option value="rolling">Rolling period from today</option>
              <option value="fixed">Choose exact dates</option>
            </select>
          </label>
          {prepareWindowMode === "rolling" ? (
            <label style={{ display: "grid", gap: 5, fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>
              How much care history should be included?
              <select value={prepareWindowDays} onChange={event => {
                setPrepareWindowDays(event.target.value as HandoffWindowDays);
                prepareRequestId.current = null;
                setPrepareError("");
              }} style={field} disabled={preparing}>
                <option value="7">Past 7 days</option>
                <option value="30">Past 30 days</option>
                <option value="60">Past 60 days</option>
                <option value="90">Past 90 days</option>
                <option value="120">Past 120 days</option>
                <option value="240">Past 240 days</option>
                <option value="365">Past 365 days</option>
              </select>
            </label>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 10 }}>
              <label style={{ display: "grid", gap: 5, fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>
                Start date
                <input type="date" value={prepareWindowStart} max={prepareWindowEnd || undefined} onChange={event => {
                  setPrepareWindowStart(event.target.value);
                  prepareRequestId.current = null;
                  setPrepareError("");
                }} style={field} disabled={preparing} />
              </label>
              <label style={{ display: "grid", gap: 5, fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>
                End date
                <input type="date" value={prepareWindowEnd} max={localDateInputValue()} min={prepareWindowStart || undefined} onChange={event => {
                  setPrepareWindowEnd(event.target.value);
                  prepareRequestId.current = null;
                  setPrepareError("");
                }} style={field} disabled={preparing} />
              </label>
              <p style={{ gridColumn: "1 / -1", margin: 0, fontSize: "calc(11px * var(--solenos-text-scale, 1))", color: "#667267", lineHeight: 1.45 }}>
                Exact date ranges use the local start and end of each selected day. The range cannot exceed 365 days or include future dates.
              </p>
            </div>
          )}
          {prepareAudience === "professional" && <p style={{ margin: 0, fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.5 }}>We have not confirmed this person's identity or professional role. You can review this draft privately, but you cannot share it with a healthcare professional yet.</p>}
          {prepareError && <p role="alert" style={{ margin: 0, color: "#8d2d2d", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>{prepareError}</p>}
          {prepareNotice && <p role="status" style={{ margin: 0, color: "#356441", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>{prepareNotice}</p>}
          <button
            type="button"
            style={button}
            disabled={preparing || loading || (preparePurpose === "professional_appointment" && (!prepareAppointmentId || appointmentOptions.length === 0))}
            onClick={() => void prepareHandoffDraft()}
          >
            {preparing ? "Preparing your summary…" : "Prepare summary to share"}
          </button>
        </form>
      </section>

      {savedDrafts.length > 0 && (
        <section data-task-unsaved style={{ ...panel, marginTop: 0 }} aria-label="Saved summaries">
          <h4 style={{ marginTop: 0 }}>Saved summaries</h4>
          <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", color: "#667267" }}>Only summaries you prepared for this Care Record are listed.</p>
          {savedDrafts.map(saved => (
            <div key={saved.draft_id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, borderTop: "1px solid #e5ebe4", padding: "9px 0" }}>
              <div>
                <strong>{handoffPurposeLabel(saved.purpose)}</strong>
                <div style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", color: "#667267" }}>{saved.review_status ? readableStatus(saved.review_status) : "Needs your review"} · Updated {formatDate(saved.updated_at ?? saved.prepared_at)}</div>
              </div>
              <button type="button" style={quietButton} disabled={busy || !onResumeDraft} onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  const full = await getJSON("/handoff-drafts/" + encodeURIComponent(saved.draft_id)) as DraftPayload;
                  onResumeDraft?.(full);
                } catch (resumeError) {
                  setError("The saved summary could not be opened. Please refresh and try again.");
                } finally {
                  setBusy(false);
                }
              }}>Resume draft</button>
            </div>
          ))}
        </section>
      )}
      {loading && savedDrafts.length === 0 && !draftsError && <RecordState kind="loading" title="Loading saved summaries" />}
      {draftsError && savedDrafts.length === 0 && !loading && <RecordState kind="error" title="Saved summaries could not be loaded" description="Your saved summaries may be incomplete. Please try again." onAction={() => void load()} />}
      {draftsError && savedDrafts.length > 0 && <RecordState kind="error" title="Saved summaries could not be refreshed" description="Previously loaded summaries are still shown. Please try again." onAction={() => void load()} />}
      {savedDrafts.length === 0 && !loading && !draftsError && (
        <section data-task-unsaved style={{ ...panel, marginTop: 0 }} aria-label="Saved summaries">
          <h4 style={{ marginTop: 0 }}>Saved summaries</h4>
          <p style={{ fontSize: "calc(13px * var(--solenos-text-scale, 1))", color: "#667267", marginBottom: 0 }}>
            No summaries have been saved for this Care Record yet. Use the form above to prepare one from saved information.
          </p>
        </section>
      )}

      {draft?.dependency_reassessment_status === "review_required" && (
        <section data-task-unsaved role="alert" aria-label="Summary needs to be updated" style={{ ...panel, marginTop: 0, background: "#fff5f2", borderColor: "#d9aaa0" }}>
          <strong>This saved summary needs to be updated</strong>
          <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.5, margin: "6px 0 0" }}>A care detail used in this summary was corrected. The saved summary may no longer be accurate. Prepare a new summary from the updated Care Record before sharing it.</p>
        </section>
      )}
      {draft && (
        <section data-task-unsaved role="status" aria-label="Care information included and missing" style={{ ...panel, marginTop: 0, background: "#fbf8ef", borderColor: "#d8c9a5" }}>
          {draft.selected_appointment && <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.5, margin: "6px 0" }}><b>Appointment:</b> {draft.selected_appointment.title} · {formatDate(draft.selected_appointment.scheduled_at)}{draft.selected_appointment.provider ? " · " + draft.selected_appointment.provider : ""}</p>}
          <strong style={{ fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>Check what information is missing</strong>
          {draft.retrieval_complete === false && <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.5, margin: "6px 0" }}>This summary does not include everything saved in your Care Record. Check the missing items before relying on or sharing it.</p>}
          {Object.values(draft.source_statuses ?? {}).some(source => source.dependency_review_status === "review_required") && <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.5, margin: "6px 0" }}>Some saved care details are temporarily left out because a correction is awaiting review. Check the Care Record before relying on or sharing this summary.</p>}
          {draft.partial_sources?.map(item => <p key={item.source} style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.45, margin: "4px 0" }}>{readableSection(item.source)}: at least {item.returned_count} saved details were included. There may be more.</p>)}
          {draft.template_sections?.filter(item => /medication/i.test(item.title)).map(item => <p key={item.title} style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.45, margin: "4px 0" }}>{caregiverSafeGeneratedText(item.coverage_note) || "Some medicine details could not be checked."}</p>)}
          {draft.limitations?.map((item, index) => <p key={item.source + index} style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.45, margin: "4px 0" }}>
            {item.source === "allergies"
              ? "Allergy information could not be checked from a connected source. This does not mean there are no allergies."
              : `${readableSection(item.source)}: this information could not be fully checked (${readableStatus(item.status)}).`}
          </p>)}
        </section>
      )}
      {draft?.generation?.timeline_buckets && draft.generation.timeline_buckets.length > 0 && (
        <details style={{ ...panel, marginTop: 0 }} aria-label="Care timeline for this reporting period">
          <summary style={{ cursor: "pointer", fontWeight: 650, fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>
            Care timeline · {draft.window.days} days
          </summary>
          <p style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", color: "#667267", lineHeight: 1.45 }}>
            Timeline groups use event dates only. Where an event date was not recorded, SolenOS keeps it in a separate unknown-time group rather than substituting the date it was saved.
          </p>
          {draft.generation.timeline_buckets.map(bucket => (
            <p key={bucket.period_key} style={{ borderTop: "1px solid #e5ebe4", paddingTop: 7, margin: "7px 0", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>
              <strong>{bucket.label}</strong> · {bucket.record_count} {bucket.record_count === 1 ? "record" : "records"}
              {bucket.time_basis === "unknown" ? " · event time not recorded" : ""}
            </p>
          ))}
        </details>
      )}
      {draft?.generation?.previous_handoff_comparison && (
        <section style={{ ...panel, marginTop: 0 }} aria-label="Changes since previous handoff">
          <strong style={{ fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>Compared with the previous handoff</strong>
          {draft.generation.previous_handoff_comparison.status === "compared" && draft.generation.previous_handoff_comparison.counts ? (
            <>
              <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.5 }}>
                {draft.generation.previous_handoff_comparison.counts.added} newly included · {draft.generation.previous_handoff_comparison.counts.changed} changed source records · {draft.generation.previous_handoff_comparison.counts.unchanged} unchanged · {draft.generation.previous_handoff_comparison.counts.not_returned} not returned in this selection{draft.generation.previous_handoff_comparison.counts.unverified ? " · " + draft.generation.previous_handoff_comparison.counts.unverified + " could not be compared" : ""}.
              </p>
              <p style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", color: "#765b2b", lineHeight: 1.45, marginBottom: 0 }}>
                A record not returned in this reporting period has not necessarily been deleted, resolved or disproven. This is a source comparison, not a clinical trend or outcome assessment.
              </p>
            </>
          ) : (
            <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", marginBottom: 0 }}>There is no earlier handoff for this caregiver, person, audience and purpose to compare.</p>
          )}
        </section>
      )}
      {draft && audience && (
        <CareHandoffDocument
          draft={confirmedSharedDraftId === draft.draft_id && draft.review_status !== "revoked" ? { ...draft, review_status: "shared" } : draft}
          audience={audience}
          sections={audience === "family" ? editedSections : undefined}
          professionalRecipientLabel={audience === "professional" ? draft.selected_appointment?.provider ?? null : null}
          recipientNames={audience === "family" ? directory.filter(item => selectedRecipients.includes(item.caregiver_id)).map(item => caregiverSafeAssistantText(item.name) || "Family caregiver") : []}
        />
      )}

      {draft && audience === "professional" && (
        <section id="professional-handoff-review" data-task-unsaved style={{ ...panel, marginTop: 0 }} aria-label="Professional sharing status">
          <strong>Before this is sent to a healthcare professional</strong>
          <p style={{ margin: "6px 0 0", fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.55 }}>
            You can review and print this care summary. SolenOS cannot yet confirm a healthcare professional’s identity and role, so sending it directly from SolenOS is not available. Nothing has been sent.
          </p>
        </section>
      )}

      {draft && audience === "family" && (
        <section id="family-handoff-review" data-task-unsaved style={panel} aria-labelledby="family-share-heading">
          <h4 id="family-share-heading" style={{ margin: "0 0 8px", fontSize: "calc(15px * var(--solenos-text-scale, 1))" }}>Review and share with family</h4>
          <p style={{ marginTop: 0, fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.55 }}>Only caregivers who can access this Care Record are listed. You must review the summary before sharing. The link expires automatically, you can stop sharing it, and it does not change your Care Record.</p>
          {draft.generation?.status === "source_only_fallback" && <p role="status" style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.5, padding: 10, borderRadius: 8, background: "#f5f6f1" }}>SolenOS could not prepare a summary. This draft uses the saved words without rewriting them. Check each detail and its date before sharing.</p>}
          {consentRequired && <p role="status" style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.5, padding: 10, borderRadius: 8, background: "#f5f6f1" }}>
            You cannot receive or share care summaries until you save the required privacy and shared-care choices for this Care Record. Review them in <Link href="/workspace/settings" style={{ textDecoration: "underline" }}>Settings → Privacy</Link>, then refresh this panel. Your care record remains available.
          </p>}
          {draft.evidence_lineage && <details style={{ border: "1px solid #dce7dc", borderRadius: 9, padding: 10, marginBottom: 12 }} aria-label="Where the information came from">
            <summary style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", fontWeight: 650, cursor: "pointer" }}>Where the information came from</summary>
            {draft.evidence_lineage.groups.length ? draft.evidence_lineage.groups.map((group, index) => <div key={group.lineage_id} style={{ borderTop: "1px solid #e5ebe4", marginTop: 7, paddingTop: 7, fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>
              <b>How these reports are connected: {readableStatus(group.source_independence_status)}</b>
              <p style={{ margin: "3px 0", color: "#667267" }}>{caregiverSafeGeneratedText(group.interpretation_limit) ?? "The relationship between these reports is not fully known."}</p>
            </div>) : <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", marginBottom: 0 }}>We could not check whether some information came from the same original. Do not assume similar reports are separate.</p>}
            <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", marginBottom: 0, color: "#667267" }}>{caregiverSafeGeneratedText(draft.evidence_lineage.interpretation_limit) ?? "A connection between reports does not prove they are true or came from different people."}</p>
          </details>}
          {directoryError && <RecordState kind="error" title="Recipient access could not be checked" description="Refresh before sharing this summary." onAction={() => void load()} />}
          {!consentRequired && !directoryError && !loading && eligibleRecipients.length === 0 && <p>No caregiver on this Care Record can receive the summary right now. SolenOS will not share it outside this Care Record.</p>}
          {eligibleRecipients.map(recipient => (
            <label key={recipient.caregiver_id} style={{ display: "flex", alignItems: "flex-start", gap: 9, margin: "10px 0", lineHeight: 1.4 }}>
              <input type="checkbox" checked={selectedRecipients.includes(recipient.caregiver_id)} disabled={busy} onChange={event => {
                setSelectedRecipients(current => event.target.checked ? [...current, recipient.caregiver_id] : current.filter(id => id !== recipient.caregiver_id));
                setReviewConfirmed(false);
                shareRequestId.current = null;
                shareExpiry.current = null;
              }} />
              <span><strong>{caregiverSafeAssistantText(recipient.name) || "Caregiver"}</strong><br /><small>{caregiverSafeAssistantText(recipient.relationship) || "Linked caregiver"} · can receive shared care information</small></span>
            </label>
          ))}
          {ineligibleRecipients.map(recipient => <p key={recipient.caregiver_id} style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", color: "#6b746c" }}>{caregiverSafeAssistantText(recipient.name) || "Caregiver"} — cannot receive this summary until the required permission is saved.</p>)}
          <label htmlFor="companion-handoff-expiry" style={{ display: "block", fontWeight: 650, margin: "12px 0 6px", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>How long the link works</label>
          <select id="companion-handoff-expiry" value={expiryDays} onChange={event => { setExpiryDays(event.target.value); setReviewConfirmed(false); shareRequestId.current = null; shareExpiry.current = null; }} style={{ ...field, maxWidth: 240 }}>
            <option value="1">24 hours</option><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option>
          </select>
          <details style={{ margin: "12px 0", border: "1px solid #e2e9e1", borderRadius: 10, padding: 11 }}>
            <summary style={{ cursor: "pointer", fontWeight: 650, fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>Review individual care details ({editedSections.length})</summary>
            <div style={{ marginTop: 10 }}>
            <p style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", color: "#667267", margin: "0 0 8px" }}>Each detail stays linked to the information it came from. Remove anything you do not want to share. If something is old or needs correcting, explain it in your note below. Your note will be clearly marked as yours, not as something confirmed by a healthcare professional. Update the Care Record separately when needed.</p>
            {editedSections.map((item, index) => (
              <div key={item.source_ref + index} style={{ border: "1px solid #e2e9e1", borderRadius: 8, padding: 10, marginBottom: 9 }}>
                <strong style={{ display: "block", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>{readableSection(item.section)}</strong>
                <small style={{ display: "block", color: "#667267", margin: "3px 0 6px" }}>Care detail {index + 1} · {readableStatus(item.epistemic_status ?? "not_recorded")} · {readableStatus(item.record_status ?? "not_recorded")} · happened {formatDate(item.event_at)} · saved {formatDate(item.recorded_at)}</small>
                {claimSourceFor(draft, item, index)?.reporter_label && <small style={{ display: "block", color: "#667267", margin: "3px 0" }}>Reported by: {claimSourceFor(draft, item, index)?.reporter_label}</small>}
                {claimSourceFor(draft, item, index)?.source_state_label && <small style={{ display: "block", color: "#765b2b", margin: "3px 0" }}>{caregiverSafeGeneratedText(claimSourceFor(draft, item, index)?.source_state_label) || "Status not available."}</small>}
                {claimSourceFor(draft, item, index)?.corrections?.[0]?.corrected_text && <small style={{ display: "block", color: "#667267", margin: "3px 0" }}>Updated account: {caregiverSourceText(claimSourceFor(draft, item, index)?.corrections?.[0]?.corrected_text) || "Updated wording is not available."}</small>}
                {claimSourceFor(draft, item, index)?.pending_corrections?.[0]?.corrected_text && <small style={{ display: "block", color: "#765b2b", margin: "3px 0" }}>Correction waiting to be checked: {caregiverSourceText(claimSourceFor(draft, item, index)?.pending_corrections?.[0]?.corrected_text) || "Updated wording is not available."}</small>}
                <p style={{ fontSize: "calc(13px * var(--solenos-text-scale, 1))", lineHeight: 1.5, margin: "6px 0 10px", overflowWrap: "anywhere" }}>{(draft.generation?.status === "source_only_fallback" ? caregiverReadableCaptureText(item.summary || item.text) ?? caregiverSafeAssistantText(item.summary || item.text) : caregiverSafeGeneratedText(item.summary || item.text)) ?? "Some details could not be shown in this preview."}</p>
                {item.supporting_quote && <p style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", lineHeight: 1.45, margin: "0 0 6px", color: "#667267" }}>From the saved record: {caregiverReadableCaptureText(item.supporting_quote) ?? "Source wording is unavailable."}</p>}
                {item.source_text_truncated && <p role="note" style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", lineHeight: 1.45, color: "#765b2b", margin: "4px 0" }}>This saved detail is longer than the excerpt shown here. Check the full original record before sharing.</p>}
                <p style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", lineHeight: 1.45, margin: "0 0 10px", color: "#765b2b" }}>{item.semantic_entailment_status === "source_text_only_no_paraphrase" ? "This uses the exact words from the saved note. They have not been rewritten." : "Needs your review: the source wording is matched, but the summary has not been independently checked for meaning."}</p>
                <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: "calc(11px * var(--solenos-text-scale, 1))", lineHeight: 1.45, margin: "0 0 9px" }}>
                  <input type="checkbox" checked={reviewedSourceRefs.includes(item.source_ref)} disabled={busy} onChange={event => {
                    setReviewedSourceRefs(current => event.target.checked
                      ? [...new Set([...current, item.source_ref])]
                      : current.filter(ref => ref !== item.source_ref));
                    setReviewConfirmed(false);
                    shareRequestId.current = null;
                    shareExpiry.current = null;
                  }} />
                  <span>I checked this summary item against the saved wording, dates and what is known or still uncertain.</span>
                </label>
                <button type="button" style={quietButton} onClick={() => {
                  const remaining = editedSections.filter((_, sectionIndex) => sectionIndex !== index);
                  setEditedSections(remaining);
                  const remainingScopes = requiredHandoffScopes(draft, remaining);
                  setSelectedScope(scopes => scopes.filter(scope => remainingScopes.includes(scope)));
                  setReviewConfirmed(false);
                  shareRequestId.current = null;
                  shareExpiry.current = null;
                }}>Remove section from this draft</button>
              </div>
            ))}
            </div>
          </details>
          <details style={{ margin: "10px 0", border: "1px solid #e2e9e1", borderRadius: 10, padding: 11 }}>
            <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>View plain-text copy</summary>
            <textarea id="companion-handoff-share-text" value={summaryText} readOnly rows={12} style={{ ...field, marginTop: 10, resize: "vertical", lineHeight: 1.5, background: "#f8faf7" }} />
          </details>
          <p style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", lineHeight: 1.5, color: "#667267" }}>Each detail stays connected to the information it came from. The summary shows when something happened and when it was saved.</p>
          <p style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", lineHeight: 1.5, color: "#667267" }}>Saved versions: {revisionHistory.length || 1} · Last check: {sourceFreshness ? readableStatus(sourceFreshness.status) : "Checking"}</p>
          {revisionHistory.length > 0 && <details style={{ marginBottom: 10 }}><summary style={{ cursor: "pointer", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>Previous saved versions</summary>{revisionHistory.map(item => (
              <details key={item.revision_number} style={{ margin: "6px 0" }}>
                <summary style={{ cursor: "pointer", fontSize: "calc(11px * var(--solenos-text-scale, 1))" }}>Updated {formatDate(item.created_at)} · {readableStatus(item.change_type)}</summary>
                {caregiverVisibleRevisionSections(item.content?.generation?.sections ?? [], draft?.audience, draft?.purpose).map((section, index) => <p key={section.source_ref + index} style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", margin: "5px 0" }}><strong>{readableSection(section.section)}:</strong> {caregiverSafeGeneratedText(section.text) ?? "Some details are not available in this version."} <small>(Related note or document {index + 1})</small></p>)}
                {item.content?.caregiver_notes?.map((note, index) => <p key={index} style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))" }}>Caregiver note: {caregiverSourceText(note.text) ?? "No further note was recorded."}</p>)}
                <p style={{ fontSize: "calc(10px * var(--solenos-text-scale, 1))", color: "#667267" }}>Related notes and documents in this version: {item.source_snapshot?.source_records?.length ?? "Not recorded"}</p>
              </details>
            ))}</details>}
          {sourceFreshness && sourceFreshness.status !== "current" && <p role="alert" style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", color: "#8d2d2d" }}>Some information in this draft may be out of date ({readableStatus(sourceFreshness.status)}). Prepare a new draft before sharing.</p>}
          <div style={{ margin: "12px 0" }}>
            <strong style={{ display: "block", fontSize: "calc(13px * var(--solenos-text-scale, 1))", marginBottom: 6 }}>What to share</strong>
            <p style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", color: "#667267", margin: "0 0 8px" }}>Choose what the recipient can see. Anything you leave unchecked will not be shared.</p>
            {requiredHandoffScopes(draft, editedSections).map(scope => (
              <label key={scope} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "calc(12px * var(--solenos-text-scale, 1))", margin: "6px 0" }}>
                <input type="checkbox" checked={selectedScope.includes(scope)} onChange={event => {
                  setSelectedScope(current => event.target.checked ? [...current, scope] : current.filter(value => value !== scope));
                  setReviewConfirmed(false);
                  shareRequestId.current = null;
                  shareExpiry.current = null;
                }} />
                {scope === "lcr_summary" ? "Care record and Daily Care" : scope === "documents" ? "Uploaded documents" : scope === "appointments" ? "Appointments" : "Open care actions and questions"}
              </label>
            ))}
          </div>
          <label htmlFor="companion-handoff-caregiver-note" style={{ display: "block", fontWeight: 650, margin: "12px 0 6px", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>Add a note (optional)</label>
          <textarea id="companion-handoff-caregiver-note" value={caregiverNote} onChange={event => { setCaregiverNote(event.target.value); setReviewConfirmed(false); shareRequestId.current = null; shareExpiry.current = null; }} rows={3} maxLength={2000} placeholder="Add context in your own words. It will be shown as your note, not a confirmed medical fact." style={{ ...field, resize: "vertical", lineHeight: 1.5 }} />
          <button type="button" style={quietButton} disabled={busy || sourceFreshness?.status === "stale" || editedSections.length === 0} onClick={() => void saveDraftRevision()}>Save draft changes</button>
          <section data-task-unsaved aria-label="Check sharing details" style={{ border: "1px solid #cbd8cb", borderRadius: 10, padding: 12, margin: "14px 0", background: "#f7faf6" }}>
            <strong style={{ display: "block", fontSize: "calc(13px * var(--solenos-text-scale, 1))", marginBottom: 7 }}>Check what will be shared</strong>
            <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", margin: "4px 0" }}><b>Purpose:</b> {purpose === "today" ? "Taking over today" : purpose === "appointment" ? "Doctor’s appointment" : "Full care overview"}</p>
            <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", margin: "4px 0" }}><b>Who will receive it:</b> {eligibleRecipients.filter(item => selectedRecipients.includes(item.caregiver_id)).map(item => caregiverSafeAssistantText(item.name) || "Caregiver").join(", ") || "No recipient selected"}</p>
            <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", margin: "4px 0" }}><b>What will be shared:</b> {selectedScope.map(readableScope).join(", ") || "No information category selected"}</p>
            <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", margin: "4px 0" }}><b>Link expires:</b> {expiryDays === "1" ? "In 24 hours" : "In " + expiryDays + " days"} after sharing</p>
            <p style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", color: "#667267", margin: "8px 0 0" }}>Only the people you choose can open this summary. Sharing does not change your Care Record. If you stop sharing later, they may still have information they already saw or saved.</p>
          </section>
          {draft.retrieval_complete === false && <div role="group" aria-label="Acknowledge missing care information" style={{ border: "1px solid #d8c9a5", borderRadius: 9, padding: 10, margin: "12px 0", background: "#fbf8ef" }}>
            <strong style={{ display: "block", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>Some care information could not be fully checked</strong>
            {draft.limitations?.filter(item => ["unavailable", "failed", "partial"].includes(item.status)).map((item, index) => <p key={item.source + index} style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", margin: "5px 0" }}>{item.source === "allergies" ? "Allergy information is not available from a connected source. This does not mean there are no allergies." : readableSection(item.source) + ": " + readableStatus(item.status)}</p>)}
            {draft.partial_sources?.map(item => <p key={item.source} style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", margin: "5px 0" }}>{readableSection(item.source)} may contain more saved details than this summary includes.</p>)}
            <label style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 8, lineHeight: 1.5, fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>
              <input type="checkbox" checked={incompleteSourcesAcknowledged} disabled={busy} onChange={event => setIncompleteSourcesAcknowledgedFor(event.target.checked ? incompleteSourcesAcknowledgementKey : null)} />
              <span>I have reviewed these limitations. I understand this summary may be incomplete, and missing information must not be treated as a negative finding.</span>
            </label>
          </div>}
          <label style={{ display: "flex", alignItems: "flex-start", gap: 9, margin: "12px 0", lineHeight: 1.5, fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>
            <input type="checkbox" checked={reviewConfirmed} disabled={busy} onChange={event => setReviewConfirmed(event.target.checked)} />
            <span>I checked each included care detail{plainLanguageSummaryForSections(draft.generation?.plain_language_summary, editedSections)?.status === "ready_for_caregiver_review" ? " and the short overview" : ""} against the saved note or document, including its date and what is still unclear. I understand that SolenOS does not independently verify every summary statement.</span>
          </label>
          <button type="button" style={button} disabled={busy || loading || consentRequired || directoryError || !["generated", "source_only_fallback"].includes(draft.generation_status ?? "") || draft.validation_status !== "exact_quote_reference_validation_passed" || sourceFreshness?.status !== "current" || draft.dependency_reassessment_status === "review_required" || (draft.retrieval_complete === false && !incompleteSourcesAcknowledged) || !reviewConfirmed || editedSections.length === 0 || [...new Set(editedSections.map(item => item.source_ref))].some(ref => !reviewedSourceRefs.includes(ref)) || selectedRecipients.length === 0 || selectedScope.length === 0 || !summaryText.trim()} onClick={() => void shareReviewedFamilyHandoff()}>
            <Share2 size={15} style={{ verticalAlign: "middle", marginRight: 6 }} />{busy ? "Sharing…" : "Share with selected caregivers"}
          </button>
        </section>
      )}

      <section data-task-unsaved style={{ ...panel, marginTop: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}><Inbox size={17} /><strong>Shared with you and shared by you</strong></div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" style={quietButton} onClick={() => void load()} disabled={loading || busy}><RefreshCw size={14} style={{ verticalAlign: "middle", marginRight: 4 }} />Refresh</button>
            <button type="button" style={quietButton} onClick={() => setShowHistory(value => !value)}>{showHistory ? "Hide sharing history" : "View sharing history"}</button>
          </div>
        </div>
        {error && <p role="alert" style={{ color: "#8d2d2d", fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.5 }}>{error}</p>}
        {notice && <p role="status" style={{ color: "#356441", fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.5 }}>{notice}</p>}
        {showHistory && (
          <div style={{ marginTop: 12 }}>
            {consentRequired && <p role="status">Summaries shared with you or by you are hidden until you save the required privacy and shared-care choices. <Link href="/workspace/settings" style={{ textDecoration: "underline" }}>Review Settings → Privacy</Link>.</p>}
            {historyError && (inbox.length > 0 || outbox.length > 0) && <RecordState kind="error" title="Some sharing history could not be loaded" description="Previously loaded sharing records are still shown. Refresh to check for updates." onAction={() => void load()} />}
            {loading && inbox.length === 0 && outbox.length === 0 ? <RecordState kind="loading" title="Loading sharing history" /> : historyError && inbox.length === 0 && outbox.length === 0 ? <RecordState kind="error" title="Sharing history could not be loaded" description="Please refresh to try again." onAction={() => void load()} /> : !consentRequired && !historyError && !loading && inbox.length === 0 && outbox.length === 0 ? <RecordState kind="first-empty" title="No handoffs recorded yet" description="Summaries shared with you or by you will appear here." /> : null}
            <h5 style={{ margin: "12px 0 6px" }}>Shared with you</h5>
            {inbox.map(item => (
              <article key={item.id} style={{ borderTop: "1px solid #e5ebe4", padding: "10px 0" }}>
                <strong>{caregiverSafeAssistantText(item.from_caregiver_name) || "Linked caregiver"}</strong>
                <p style={{ margin: "4px 0", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>Status: {readableStatus(item.status)} · Expires: {formatDate(item.expires_at)}</p>
                <p style={{ margin: "4px 0 8px", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>Information shared: {item.scope.map(readableScope).join(", ")} · {item.has_summary ? "Summary attached" : "No summary attached"}</p>
                <p style={{ margin: "4px 0", fontSize: "calc(11px * var(--solenos-text-scale, 1))", color: "#667267" }}>Notification state: {item.delivery_status === "in_app_notification_enqueued" ? "In-app notification queued; delivery has not been independently confirmed." : item.delivery_status ? readableStatus(item.delivery_status) : "Delivery state not recorded."}</p>
                {item.requires_review && <p role="status" style={{ margin: "4px 0", fontSize: "calc(11px * var(--solenos-text-scale, 1))", color: "#8a5a18" }}>Some information may have changed since this was shared. Review the updated summary with the sending caregiver before accepting the handoff.</p>}
                <button type="button" style={button} disabled={busy || !item.has_summary} onClick={() => void reviewIncoming(item)}>Open shared summary</button>
              </article>
            ))}
            {activeInbox && activeSnapshot && (
              <article style={{ ...panel, margin: "12px 0" }}>
                <h5 style={{ marginTop: 0 }}>Care summary for {caregiverSafeAssistantText(activeSnapshot.person_name) ?? "the person in this Care Record"}</h5>
                <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.5 }}>From {activeInbox.from_caregiver_name || "a linked caregiver"}. Another caregiver shared this summary. A healthcare professional has not confirmed every detail.</p>
                {activeSnapshot.caregiver_reviewed && <p style={{ margin: "5px 0", color: "#526b55", fontSize: "calc(11px * var(--solenos-text-scale, 1))" }}>Reviewed by the sending caregiver before sharing.</p>}
                {activeSnapshot.plain_language_summary?.overview && (
                  <section style={{ margin: "10px 0 14px", padding: 13, border: "1px solid #dce7dc", borderRadius: 10, background: "#f7faf6" }}>
                    <strong style={{ display: "block", fontSize: "calc(13px * var(--solenos-text-scale, 1))" }}>Short overview</strong>
                    <p style={{ margin: "6px 0", fontSize: "calc(13px * var(--solenos-text-scale, 1))", lineHeight: 1.6 }}>
                      {caregiverSafeGeneratedText(activeSnapshot.plain_language_summary.overview) ?? "The short overview could not be displayed. Please read the care details below."}
                    </p>
                    {(activeSnapshot.plain_language_summary.key_points ?? []).map((point, index) => (
                      <p key={index} style={{ margin: "6px 0", fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.55 }}>
                        • {caregiverSafeGeneratedText(point.text) ?? "A saved detail needs to be checked below."}
                      </p>
                    ))}
                    <p style={{ margin: "8px 0 0", color: "#667267", fontSize: "calc(10px * var(--solenos-text-scale, 1))" }}>
                      This is a short summary of saved care information. Check the original details below; it is not a medical assessment.
                    </p>
                  </section>
                )}
                {activeSnapshot.plain_language_summary_note && (
                  <p role="note" style={{ margin: "8px 0", color: "#667267", fontSize: "calc(11px * var(--solenos-text-scale, 1))", lineHeight: 1.5 }}>
                    {caregiverSafeGeneratedText(activeSnapshot.plain_language_summary_note) ?? "The original care details are shown below."}
                  </p>
                )}
                {activeSnapshot.source_freshness?.status === "stale" && <section data-task-unsaved role="alert" style={{ margin: "10px 0", padding: 10, border: "1px solid #d8c9a5", borderRadius: 8, background: "#fbf8ef" }}>
                  <strong style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>Some care information has changed since this summary was shared</strong>
                  <p style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", margin: "5px 0" }}>This is an earlier copy. Do not treat it as the current care information. Ask the sending caregiver to review and share an updated summary.</p>
                </section>}
                {activeSnapshot.source_freshness?.status !== "current" && activeSnapshot.source_freshness?.status !== "stale" && <section data-task-unsaved role="alert" style={{ margin: "10px 0", padding: 10, border: "1px solid #d8c9a5", borderRadius: 8, background: "#fbf8ef" }}>
                  <strong style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>SolenOS could not check whether this information is current</strong>
                  <p style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", margin: "5px 0" }}>Ask the sending caregiver to review the source information before accepting this handoff.</p>
                </section>}
                {Object.entries(activeSnapshot.sections ?? {}).map(([name, value]) => (
                  <div key={name} style={{ marginBottom: 10 }}>
                    <strong style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>{readableSection(name)}</strong>
                    <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", font: "inherit", fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.5 }}>{caregiverSafeGeneratedText(String(value ?? "")) ?? "Some details are not available in this summary."}</pre>
                  </div>
                ))}
                
                {activeSnapshot.purpose && <p style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>Purpose: {handoffPurposeLabel(activeSnapshot.purpose)} · Shared with: {activeSnapshot.audience === "family" ? "Family caregiver" : activeSnapshot.audience === "professional" ? "Healthcare professional" : "Not recorded"} · Period covered: {activeSnapshot.window?.days ?? "Not recorded"} days</p>}
                {activeSnapshot.retrieval_complete === false && <section data-task-unsaved role="status" style={{ margin: "10px 0", padding: 10, border: "1px solid #d8c9a5", borderRadius: 8, background: "#fbf8ef" }}>
                  <strong style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>Some care history is missing from this summary</strong>
                  <p style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", margin: "5px 0" }}>This summary does not include everything in your Care Record. Check the full Care Record before relying on it.</p>
                  {(activeSnapshot.partial_sources ?? []).map(item => <p key={item.source} style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", margin: "3px 0" }}>{readableSection(item.source)}: at least {item.returned_count} saved details were included; more may be available.</p>)}
                </section>}
                {(activeSnapshot.source_coverage || (activeSnapshot.limitations?.length ?? 0) > 0 || (activeSnapshot.source_references?.length ?? 0) > 0) && (
                  <details style={{ margin: "10px 0", border: "1px solid #e2e9e1", borderRadius: 9, padding: 10 }}>
                    <summary style={{ cursor: "pointer", fontSize: "calc(11px * var(--solenos-text-scale, 1))", fontWeight: 650 }}>Where the information came from and what could not be checked</summary>
                    {activeSnapshot.source_coverage && <section style={{ margin: "10px 0" }}>
                      <strong style={{ fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>What is included and what is missing</strong>
                      {Object.entries(activeSnapshot.source_coverage).map(([key, value]) => <p key={key} style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", margin: "4px 0" }}>{caregiverSafeGeneratedText(value.label) || readableSection(key)}: {readableStatus(value.status)}{caregiverSafeGeneratedText(value.reason) ? " — " + caregiverSafeGeneratedText(value.reason) : ""} · {value.count} {value.count === 1 ? "saved detail" : "saved details"}</p>)}
                    </section>}
                    {activeSnapshot.limitations?.map((item, index) => <p key={item.source + index} style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", color: "#667267" }}>Not included — {readableSection(item.source)}: {readableStatus(item.status)}{caregiverSafeGeneratedText(item.reason) ? " (" + caregiverSafeGeneratedText(item.reason) + ")" : ""}</p>)}
                    {activeSnapshot.source_references?.map((item, index) => <p key={item.source_ref + index} style={{ fontSize: "calc(10px * var(--solenos-text-scale, 1))", overflowWrap: "anywhere" }}>Care detail {index + 1} · {readableStatus(item.epistemic_status)} · {readableStatus(item.record_status)} · happened {formatDate(item.event_at)} · saved {formatDate(item.recorded_at)}{item.information_status === "historical_event" ? " · earlier report was corrected or withdrawn" : item.information_status === "event_correction_pending" ? " · correction is still being checked" : item.information_status === "event_currentness_unknown" ? " · current status could not be checked" : item.stale_warning ? " · older information — check before relying on it" : ""}{item.corrections?.[0]?.corrected_text ? " · updated account: " + (caregiverSourceText(item.corrections[0].corrected_text) || "updated wording unavailable") : item.pending_corrections?.[0]?.corrected_text ? " · correction awaiting review: " + (caregiverSourceText(item.pending_corrections[0].corrected_text) || "updated wording unavailable") : ""}{item.original_source_reference ? " · document source" : ""}{Array.isArray(item.page_references) && item.page_references.length ? " · pages " + item.page_references.map(value => String(value)).join(", ") : ""}</p>)}
                  </details>
                )}
                <p style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))" }}>Care Record check: This information is for this person. It does not confirm that every detail is accurate.</p>
                <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: "calc(12px * var(--solenos-text-scale, 1))", lineHeight: 1.5, margin: "10px 0" }}>
                  <input type="checkbox" checked={incomingReviewConfirmed} onChange={event => setIncomingReviewConfirmed(event.target.checked)} />
                  <span>I have checked this summary. That does not mean a healthcare professional confirmed every detail or that every follow-up is complete.</span>
                </label>
                <button type="button" style={button} disabled={busy || !incomingReviewConfirmed || activeSnapshot.source_freshness?.status !== "current"} onClick={() => void acceptIncoming()}><CheckCircle2 size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />Confirm you received this summary</button>
                <button type="button" style={quietButton} onClick={() => { setActiveInbox(null); setActiveSnapshot(null); setIncomingReviewConfirmed(false); }}>Close review</button>
              </article>
            )}
            <h5 style={{ margin: "14px 0 6px" }}>Shared by you</h5>
            {outbox.map(item => (
              <article key={item.id} style={{ borderTop: "1px solid #e5ebe4", padding: "10px 0" }}>
                <strong>{item.recipients?.map(recipient => caregiverSafeAssistantText(recipient.name) || "Caregiver").join(", ") || "Care summary"}</strong>
                <p style={{ margin: "4px 0", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>Status: {readableStatus(item.status)}{item.is_expired ? " · Expired" : ""} · Expires: {formatDate(item.expires_at)}</p>
                <p style={{ margin: "4px 0 8px", fontSize: "calc(12px * var(--solenos-text-scale, 1))" }}>Information shared: {item.scope.map(readableScope).join(", ")} · {item.has_summary ? "Summary attached" : "No summary attached"}</p>
                {item.requires_review && <p role="status" style={{ fontSize: "calc(11px * var(--solenos-text-scale, 1))", color: "#8a5a18" }}>The information in this shared summary has changed or could not be checked. Review it and share an updated summary.</p>}
                {item.recipients?.map(recipient => <p key={recipient.caregiver_id} style={{ margin: "3px 0", fontSize: "calc(11px * var(--solenos-text-scale, 1))", color: "#667267" }}>
                  {caregiverSafeAssistantText(recipient.name) || "Recipient"}: {recipient.status === "revoked" || recipient.revoked_at ? "Access revoked" : recipient.status === "accepted" ? "Access accepted" : recipient.status === "pending" ? "Invitation created" : recipient.status ? readableStatus(recipient.status) : "Invitation status unavailable"}
                  {recipient.open_count && recipient.open_count > 0 ? " · Opened " + recipient.open_count + (recipient.open_count === 1 ? " time" : " times") + (recipient.last_opened_at ? " · Last opened " + formatDate(recipient.last_opened_at) : "") : " · Not yet opened"}
                  {recipient.acknowledged ? " · Receipt acknowledged" + (recipient.acknowledged_at ? " " + formatDate(recipient.acknowledged_at) : "") : " · Receipt not acknowledged"}
                </p>)}
                {item.status !== "revoked" && !item.is_expired && <button type="button" style={quietButton} disabled={busy} onClick={() => void revoke(item)}>Remove access</button>}
              </article>
            ))}
          </div>
        )}
        <p style={{ marginBottom: 0, fontSize: "calc(11px * var(--solenos-text-scale, 1))", color: "#667267", lineHeight: 1.5 }}><Clock3 size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />Sharing does not mean the recipient has opened the summary. You will see separately when they confirm receipt. Stopping sharing prevents future access, but cannot take back information already seen or saved.</p>
      </section>
    </div>
  );
}
