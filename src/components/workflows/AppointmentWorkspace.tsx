'use client'

import { useEffect, useRef, useState } from 'react'
import { ensureAnonymousSession, getJSON, postJSON, patchJSON } from '@/api/client'
import { beginProductUsageTask, completeProductUsageTask, failProductUsageTask, isDefinitiveProductUsageFailure } from '@/lib/product-usage-task'
import { useCaregiverAdaptationPolicy } from "@/lib/adaptation-engine/use-adaptation-policy";
import { readTaskAdaptiveContext, updateTaskAdaptiveContext } from "@/lib/task-adaptive/context";
import { caregiverFieldLabel, caregiverInformationAreaLabel, caregiverInformationLabel, caregiverRoleLabel, caregiverSourceText, caregiverSafeAssistantText, caregiverSafeGeneratedText, caregiverStatusLabel } from '@/lib/caregiver-language'
import { CalendarDays, ShieldCheck } from 'lucide-react'
import { extractAttachedDocument } from '@/components/mvp-workspace/capture/extract-attached'
import AppointmentCoveragePanel from '@/components/workflows/AppointmentCoveragePanel'
import { ContextualHelp } from '@/components/ui/ContextualHelp'

type Stage = 'prepare' | 'during' | 'after'
const newAppointmentCreateKey = () => `appointment-create-${Date.now()}-${Math.random().toString(36).slice(2)}`
type LinkedCalendarEvent = { id: string; title: string; is_removed?: boolean; removed_at?: string | null; status?: string; timezone?: string | null; understanding_status?: string; caregiver_note?: string | null; start?: { dateTime?: string; date?: string; timeZone?: string }; end?: { dateTime?: string; date?: string; timeZone?: string }; location?: string; source: string; verification: string; schedule_mismatch?: boolean; last_successful_sync_at?: string | null; sync_status?: string }
type PreparationBrief = {
  snapshot_at: string
  facts: Array<{ source_id: string; fact_type: string; value: string | null; epistemic_status: string; effective_at?: string | null }>
  events: Array<{ source_id: string; title: string; description?: string | null; occurred_at?: string | null; status: string; information_status?: string; correction_lineage_status?: string; interpretation_limit?: string; corrections?: Array<{ corrected_text?: string | null; reason?: string | null }>; pending_corrections?: Array<{ corrected_text?: string | null; reason?: string | null }>; recorded_by_role?: string; time_provenance?: string | null; evidence_ids?: string[] }>
  appointments: Array<{ source_id: string; revision?: number; title: string; scheduled_at?: string | null; scheduled_date?: string | null; time_precision?: 'exact' | 'date_only' | 'unknown'; scheduled_at_timezone?: string | null; provider?: string | null; location?: string | null; status: string; booking_status?: 'not_booked' | 'booking_requested' | 'confirmed' | 'cancelled' | 'rescheduled'; booking_confirmation_method?: string | null; booking_confirmed_at?: string | null; booking_contact?: string | null; booking_instructions?: string | null; evidence_ids?: string[] }>
  next_appointment?: { source_id: string; revision?: number; title: string; scheduled_at?: string | null; scheduled_date?: string | null; time_precision?: 'exact' | 'date_only' | 'unknown'; scheduled_at_timezone?: string | null; provider?: string | null; location?: string | null; status: string; booking_status?: 'not_booked' | 'booking_requested' | 'confirmed' | 'cancelled' | 'rescheduled'; booking_confirmation_method?: string | null; booking_confirmed_at?: string | null; booking_contact?: string | null; booking_instructions?: string | null; evidence_ids?: string[] } | null
  appointment_context_status?: { code: string; has_appointment_information: boolean; date_known: boolean | null; next_appointment_id?: string | null; dependency_review_required?: boolean; withheld_appointment_count?: number; interpretation_limit?: string }
  appointment_recorded_events?: Array<{ source_id: string; title: string; description?: string | null; occurred_at?: string | null; status: string; information_status?: string; correction_lineage_status?: string; interpretation_limit?: string; corrections?: Array<{ corrected_text?: string | null; reason?: string | null }>; pending_corrections?: Array<{ corrected_text?: string | null; reason?: string | null }>; recorded_by_role?: string; time_provenance?: string | null; evidence_ids?: string[] }>
  previous_appointment?: { source_id: string; title: string; scheduled_at?: string | null; scheduled_date?: string | null; time_precision?: 'exact' | 'date_only' | 'unknown'; scheduled_at_timezone?: string | null; provider?: string | null; status: string; booking_status?: 'not_booked' | 'booking_requested' | 'confirmed' | 'cancelled' | 'rescheduled'; booking_confirmation_method?: string | null; booking_confirmed_at?: string | null; booking_contact?: string | null; booking_instructions?: string | null; } | null
  change_window?: { starts_at?: string | null; basis: string; interpretation_limit?: string }
  lcr_retrieval_status?: { status: string; schema_status?: string; scan_complete?: boolean; projection_complete?: boolean; failed_sources?: string[]; missing_required_sources?: string[]; missing_optional_sources?: string[]; retrieval_error?: string | null }
  documents?: Array<{ source_id: string; source_evidence_id?: string; filename?: string | null; extracted_text?: string | null; extraction_status?: string | null; recorded_at?: string | null; epistemic_status?: string | null; interpretation_limit?: string }>
  open_loops?: Array<{
    source_id: string; appointment_id?: string | null; source_workspace_id?: string | null;
    title: string; description?: string | null; status: string; priority?: string | null;
    owner_label?: string | null; deadline_at?: string | null; source_type?: string | null;
    interpretation_limit?: string;
    task_context?: {
      configured: boolean;
      plan?: { task_statement: string; expectations: Array<{ id: string; outcome: string; acceptance_criteria: string[]; status: string }> } | null;
      evaluation?: { completion_is_proven: boolean; satisfied?: number; total?: number };
      deviations?: Array<{ detail: string }>;
      context_sources?: Array<{ availability: string }>;
    };
  }>
  prior_decisions?: Array<{ id: string; title?: string | null; decision_text?: string | null; decision_status?: string | null; decided_at?: string | null; context?: string | null }>
  decision_outcomes?: Array<{ id: string; decision_id?: string | null; outcome_status?: string | null; description?: string | null; observed_at?: string | null }>
  care_intelligence_decisions?: {
    status: string
    source_scan_truncated?: boolean
    interpretation_limit?: string
    decisions?: Array<{
      classification: string
      urgency: string
      title: string
      finding: string
      recommended_action: string
      escalation_reason?: string
      known_information?: string[]
      missing_information?: string[]
      conflicting_information?: string[]
      supporting_source_count?: number
    }>
  }
  assertions?: Array<{
    source_id: string
    field: string
    asserted_value: string
    assertion_kind: string
    epistemic_state: string
    assertion_status: string
    source_label: string
    source_text?: string | null
    event_time_text?: string | null
    observed_at?: string | null
    recorded_at?: string | null
    evidence_ids: string[]
    interpretation_limit: string
    source_context_kind?: string | null
    person_voice_context?: {
      category?: string | null
      source_kind?: string | null
      attribution_status?: string | null
      contributor_label?: string | null
      communication_method?: string | null
      support_used?: string | null
      record_kind?: string | null
      decision_under_consideration?: string | null
      decision_context?: string | null
      participation?: string | null
      person_expression?: string | null
      support_provided?: string | null
      outcome?: string | null
      relationship_to_wishes?: string | null
      rationale?: string | null
      unresolved_questions?: string | null
      assent_inferred?: boolean
      decision_record_version?: string | null
      currentness?: string | null
      wording_status?: string | null
    } | null
  }>
  open_questions?: Array<{ source_id: string; question: string; subject_type?: string | null; intended_answerer_role?: string | null; intended_answerer_label?: string | null; necessity: string; necessity_rationale?: string | null; priority: string; status: string; evidence_ids: string[]; asked_at?: string | null }>
  appointment_needs?: Array<{ source_id: string; question: string; intended_answerer_role?: string | null; intended_answerer_label?: string | null; necessity_rationale?: string | null; priority: string; status: string; interpretation_limit: string }>
  contradictions?: Array<{ source_id: string; field: string; description: string; resolution_status: string; resolution_notes?: string | null; unresolved_remainder?: string | null; source_assertion_ids: string[]; evidence_ids: string[]; created_at?: string | null }>
  limitations: string[]
  evidence_lineage: {
    status: string
    groups: Array<{
      lineage_id: string
      evidence_ids: string[]
      source_independence_status: string
      basis: string
      interpretation_limit: string
    }>
    interpretation_limit: string
    scope_truncated: boolean
    lineage_nodes_examined?: number
    relationship_records_examined?: number
  }
  freshness_assessments: Array<{
    assessment_id: string
    evidence_id: string
    domain_key: string
    policy_version: string
    freshness_status: string
    source_time: string | null
    source_time_kind?: string
    assessed_at: string | null
    age_days: number | null
    rationale: string
    interpretation_limit: string
  }>
  freshness_assessment_scope: {
    status: string
    bounded: boolean
    limit: number
    history_complete: boolean
    interpretation_limit: string
  }
  evidence_review_records?: Array<{
    review_id: string
    evidence_id: string
    review_type: string
    outcome: string
    rationale: string
    policy_version: string
    created_at?: string | null
    interpretation_limit: string
  }>
  claim_assessments?: Array<{
    assessment_id: string
    claim_id: string
    claim_version: number
    status: string
    rationale: string
    policy_version: string
    created_at?: string | null
    interpretation_limit: string
  }>
  completeness_assessments?: Array<{
    assessment_id: string
    subject_type: string
    subject_id: string
    assessment_status: string
    missing_fields: string[]
    semantic_sufficiency: string
    rationale: string
    interpretation_limit: string
  }>
  source_coverage: {
    documents?: string
    evidence_freshness_assessments: string
    evidence_review_records?: string
    evidence_claim_assessments?: string
    evidence_completeness_assessments?: string
    open_questions?: string
    contradictions?: string
    medications_and_allergies?: string
  }
  living_care_record_context?: {
    retrieval_scan_complete?: boolean
    retrieval_projection_complete?: boolean
    schema_status?: string
    missing_required_sources?: string[]
    missing_optional_sources?: string[]
    sources?: Record<string, { status?: string; returned_count?: number; has_more?: boolean; candidate_scan_complete?: boolean }>
  }
  source_completeness?: Record<string, {
    status?: string
    returned_count: number
    has_more: boolean | null
    retrieval_complete: boolean
    record_limit?: number
    candidate_count?: number | null
    additional_ordinary_count?: number | null
    display_limited?: boolean
    interpretation_limit?: string
  }>
}
type WorkspaceRecord = {
  id: string
  appointment_id?: string | null
  status: string
  version_number: number
  created_at?: string | null
  updated_at?: string | null
  source_freshness?: { status?: string; reason?: string; interpretation_limit?: string }
  payload: Record<string, unknown>
}
type OutcomeDraft = {
  status: string
  read_only: boolean
  updates_lcr: boolean
  sections: Record<string, Array<{ label?: string; text: string; epistemic_status?: string; source_type?: string }>>
  healthcare_interaction?: {
    type?: string
    occurred_at?: string
    provider?: string
    facility?: string
    summary?: string
    admission_reason?: string
    admitted_at?: string
    discharged_at?: string
    discharge_destination?: string
    recommendations?: Array<{ text: string; status?: string; follow_up_required?: boolean; next_action?: string; owner?: string; due_at?: string; evidence_ids?: string[] }>
    investigations?: Array<{ name: string; status?: string; result_summary?: string; next_action?: string; owner?: string; due_at?: string; ordered_at?: string; collected_at?: string; result_received_at?: string; reviewed_at?: string; evidence_ids?: string[] }>
    referrals?: Array<{ specialty_or_provider: string; status?: string; next_action?: string; owner?: string; due_at?: string; issued_at?: string; sent_at?: string; completed_at?: string; evidence_ids?: string[] }>
    discharge_instructions?: Array<{ text: string; follow_up_required?: boolean; next_action?: string; owner?: string; due_at?: string; evidence_ids?: string[] }>
    questions?: Array<{ question: string; status?: string; owner?: string; intended_answerer_role?: string; intended_answerer_label?: string; next_action?: string; evidence_ids?: string[] }>
    source_type: string
    source_record_id: string
    source_record_version: number
    epistemic_status: string
    independently_verified: boolean
  } | null
  missing_information: string[]
  limitations: string[]
}
type HealthcareInvestigation = {
  id: string; name: string; status: string; result_summary?: string; next_action?: string;
  ordered_at?: string; collected_at?: string; result_received_at?: string; reviewed_at?: string;
  owner?: string; owner_role?: string; due_at?: string; evidence_ids?: string[];
}
type HealthcareReferral = {
  id: string; specialty_or_provider: string; status: string; next_action?: string;
  issued_at?: string; sent_at?: string; completed_at?: string;
  owner?: string; owner_role?: string; due_at?: string; evidence_ids?: string[];
}
type HealthcareInstruction = {
  id: string; text: string; status?: string; follow_up_required?: boolean; next_action?: string;
  owner?: string; owner_role?: string; due_at?: string; evidence_ids?: string[];
}
type HealthcareQuestion = {
  id: string; question: string; status: string; owner?: string; owner_role?: string;
  intended_answerer_role?: string; intended_answerer_label?: string;
  next_action?: string; due_at?: string; timezone?: string; evidence_ids?: string[];
}
const newHealthcareItemId = (kind: string) =>
  kind + '-' + (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2))

type AppointmentSaveRetry = { signature: string; key: string }
const newAppointmentSaveKey = () => `appointment-save-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`
const localDateTimeInput = (value: string) => {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
const localDateInput = (value: string) => {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}
const appointmentTimeLabel = (value?: string | null, timezone?: string | null, dateOnly?: string | null) => {
  if (value) {
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) return 'Date not recorded'
    const zone = timezone || 'UTC'
    try {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium', timeStyle: 'short', timeZone: zone,
      }).format(parsed) + ` (${zone})`
    } catch {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
      }).format(parsed) + ' (UTC; appointment time zone not recorded)'
    }
  }
  if (dateOnly) {
    const parsedDate = new Date(`${dateOnly}T00:00:00Z`)
    if (Number.isNaN(parsedDate.getTime())) return 'Date not recorded'
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(parsedDate) + ' (date only; time not recorded)'
  }
  return 'Date not recorded'
}

type OutcomeProposal = {
  id: string
  status: string
  candidate_index: number
  proposal_version: number
  proposed_change: {
    asserted_value: string
    source_quote: string
    label: string
    field: string
    source_record_version: number
    epistemic_status: string
    independently_verified: boolean
    correction_context?: string
    supersedes_proposal_id?: string
  }
}

const stageStatus: Record<Stage, string> = {
  prepare: 'preparation',
  during: 'during_visit',
  after: 'outcome_pending',
}

const appointmentFollowUpText = (payload?: Record<string, unknown>) => {
  const value = payload?.followUps ?? payload?.follow_ups
  if (!Array.isArray(value)) return ''
  return value
    .map(item => item && typeof item === 'object' && 'action' in item && typeof item.action === 'string' ? item.action : '')
    .filter(Boolean)
    .join('\n')
}

const appointmentFollowUpsFromText = (
  value: string,
  existingPayload?: Record<string, unknown>,
  identity = 'appointment',
) => {
  const previous = existingPayload?.followUps ?? existingPayload?.follow_ups
  const priorItems = Array.isArray(previous)
    ? previous.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    : []
  const used = new Set<number>()
  return value
    .split(/\r?\n/)
    .map(action => action.trim())
    .filter(Boolean)
    .map((action, index) => {
      const normalized = action.toLocaleLowerCase().replace(/\s+/g, ' ')
      let priorIndex = priorItems.findIndex((item, candidateIndex) =>
        !used.has(candidateIndex) &&
        typeof item.action === 'string' &&
        item.action.toLocaleLowerCase().replace(/\s+/g, ' ') === normalized
      )
      if (priorIndex < 0 && priorItems[index] && !used.has(index)) priorIndex = index
      const prior = priorIndex >= 0 ? priorItems[priorIndex] : undefined
      if (priorIndex >= 0) used.add(priorIndex)
      return {
        ...(prior || {}),
        id: typeof prior?.id === 'string' && prior.id
          ? prior.id
          : 'appointment-follow-up:' + identity + ':' + (index + 1),
        action,
        status: typeof prior?.status === 'string' ? prior.status : 'not_recorded',
        owner_role: typeof prior?.owner_role === 'string' ? prior.owner_role : 'unassigned',
      }
    })
}

const latestWorkspaceForAppointment = (items: WorkspaceRecord[], appointmentId: string | null) => {
  if (!appointmentId) return null
  return items
    .filter(item => item.appointment_id === appointmentId)
    .sort((a, b) => {
      const aUpdated = Date.parse(a.updated_at || a.created_at || '') || 0
      const bUpdated = Date.parse(b.updated_at || b.created_at || '') || 0
      // updated_at can have coarse precision in local test databases. Use
      // the persisted optimistic-lock version as a deterministic tie-breaker
      // so a newly revised workspace wins over an older preparation snapshot.
      return bUpdated - aUpdated || (b.version_number || 0) - (a.version_number || 0)
    })[0] || null
}

const selectNextAppointment = (brief: PreparationBrief) => {
  if (brief.next_appointment) return brief.next_appointment
  const recorded = [...brief.appointments]
  const upcoming = recorded
     .filter(item => ['scheduled', 'upcoming', 'today', 'rescheduled', 'date_unknown', 'overdue'].includes(item.status.toLowerCase()))
    .sort((a, b) => {
      const aTime = a.scheduled_at ? Date.parse(a.scheduled_at) : Number.MAX_SAFE_INTEGER
      const bTime = b.scheduled_at ? Date.parse(b.scheduled_at) : Number.MAX_SAFE_INTEGER
      return aTime - bTime
    })[0]
  if (upcoming) return upcoming
  // When there is no future visit, return to the most recent recorded
  // completed visit so after-appointment continuity remains attached to it.
  return recorded.find(item => ['completed', 'resolved', 'historical'].includes(item.status.toLowerCase())) || null
}


function linkedCalendarDate(event: LinkedCalendarEvent): string {
  if (event.start?.date) return event.start.date;
  const raw = event.start?.dateTime;
  if (!raw) return "Time not provided";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  const localTime = parsed.toLocaleString();
  const sourceTimezone = event.start?.timeZone || event.timezone;
  if (!sourceTimezone) return `${localTime} (your device's time zone)`;
  try {
    const sourceTime = parsed.toLocaleString(undefined, { timeZone: sourceTimezone });
    const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return sourceTimezone === localZone
      ? `${sourceTime} (${sourceTimezone})`
      : `${sourceTime} (${sourceTimezone}) · your local time ${localTime}`;
  } catch {
    return `${localTime} (your device's time zone; calendar time zone: ${sourceTimezone})`;
  }
}

function personVoiceSourceLabel(sourceKind?: string | null): string {
  if (sourceKind === "direct_expression") return "Caregiver-recorded report of the person's expression";
  if (sourceKind === "caregiver_observation") return "Caregiver observation";
  if (sourceKind === "caregiver_interpretation") return "Caregiver interpretation";
  if (sourceKind === "third_party_report") return "Third-party report";
  if (sourceKind === "professional_documented_assessment") return "Caregiver-reported professional documentation";
  return "Care record source";
}

function personVoiceCommunicationLabel(method?: string | null): string | null {
  const labels: Record<string, string> = {
    spoken: "Spoken words",
    written: "Written words",
    gesture_or_sign: "Sign or gesture with a clear meaning",
    communication_aid: "Communication aid or device",
    supported_communication: "Supported communication",
    other: "Another clear method",
  };
  return method ? labels[method] || "Communication method recorded" : null;
}

export default function AppointmentWorkspace() {
  const { profileVersion, loading: adaptationLoading } = useCaregiverAdaptationPolicy();
  const usageVersionProperties: Record<string, string | number | boolean> = adaptationLoading || profileVersion === null ? {} : { adaptation_version: profileVersion };
  const [open, setOpen] = useState(true)
  const initialTaskStage = useRef<Stage | null>(null)
  const [stage, setStage] = useState<Stage>('prepare')
  const [taskContextRestored, setTaskContextRestored] = useState(false)
  useEffect(() => {
    const restoredStage = readTaskAdaptiveContext().appointmentStage ?? null
    if (initialTaskStage.current === null) {
      initialTaskStage.current = restoredStage
      if (restoredStage) setStage(restoredStage)
    }
    setTaskContextRestored(true)
  }, [])
  useEffect(() => {
    if (!taskContextRestored) return
    updateTaskAdaptiveContext({ appointmentStage: stage })
  }, [stage, taskContextRestored])
  const [brief, setBrief] = useState<PreparationBrief | null>(null)
  const [record, setRecord] = useState<WorkspaceRecord | null>(null)
  const [appointmentId, setAppointmentId] = useState('')
  const [appointmentRevision, setAppointmentRevision] = useState<number | null>(null)
  const [appointmentTimezone, setAppointmentTimezone] = useState('')
  const [bookingConfirmationMethod, setBookingConfirmationMethod] = useState<'phone' | 'provider_portal' | 'provider_email' | 'in_person' | 'other'>('phone')
  const [bookingConfirmationNote, setBookingConfirmationNote] = useState('')
  const [bookingConfirmedDate, setBookingConfirmedDate] = useState('')
  const [bookingConfirmedTime, setBookingConfirmedTime] = useState('')
  const [manualAppointmentTitle, setManualAppointmentTitle] = useState('')
  const [manualAppointmentProvider, setManualAppointmentProvider] = useState('')
  const [manualAppointmentOrg, setManualAppointmentOrg] = useState('')
  const [manualAppointmentLocation, setManualAppointmentLocation] = useState('')
  const [manualAppointmentDate, setManualAppointmentDate] = useState('')
  const [manualAppointmentTime, setManualAppointmentTime] = useState('')
  const [manualAppointmentTimezone, setManualAppointmentTimezone] = useState('')
  const [manualBookingContact, setManualBookingContact] = useState('')
  const [manualBookingInstructions, setManualBookingInstructions] = useState('')
  const [manualAppointmentIdempotencyKey, setManualAppointmentIdempotencyKey] = useState(() => newAppointmentCreateKey())
  const [rescheduleDateOnly, setRescheduleDateOnly] = useState('')
  const [linkedCalendarEvents, setLinkedCalendarEvents] = useState<LinkedCalendarEvent[]>([])
  const [linkedCalendarStatus, setLinkedCalendarStatus] = useState<'idle' | 'loaded' | 'unavailable'>('idle')
  const [outcome, setOutcome] = useState<OutcomeDraft | null>(null)
  const [outcomeProposals, setOutcomeProposals] = useState<OutcomeProposal[]>([])
  const [proposalBusy, setProposalBusy] = useState(false)
  const [correctionDrafts, setCorrectionDrafts] = useState<Record<string, string>>({})
  const [correctionContexts, setCorrectionContexts] = useState<Record<string, string>>({})
  const [understandingConfirmedByProposal, setUnderstandingConfirmedByProposal] = useState<Record<string, boolean>>({})
  const [note, setNote] = useState('')
  const [professionalStatement, setProfessionalStatement] = useState('')
  const [recordedDecisions, setRecordedDecisions] = useState('')
  const [recordedInstructions, setRecordedInstructions] = useState('')
  const [unansweredQuestions, setUnansweredQuestions] = useState('')
  const [followUps, setFollowUps] = useState('')
  const [healthcareInteractionEnabled, setHealthcareInteractionEnabled] = useState(false)
  const [healthcareType, setHealthcareType] = useState('consultation')
  const [healthcareProvider, setHealthcareProvider] = useState('')
  const [healthcareFacility, setHealthcareFacility] = useState('')
  const [healthcareSummary, setHealthcareSummary] = useState('')
  const [healthcareOccurredAt, setHealthcareOccurredAt] = useState('')
  const [admissionReason, setAdmissionReason] = useState('')
  const [admittedAt, setAdmittedAt] = useState('')
  const [dischargedAt, setDischargedAt] = useState('')
  const [dischargeDestination, setDischargeDestination] = useState('')
  const [investigations, setInvestigations] = useState<HealthcareInvestigation[]>([])
  const [referrals, setReferrals] = useState<HealthcareReferral[]>([])
  const [recommendations, setRecommendations] = useState<HealthcareInstruction[]>([])
  const [dischargeInstructions, setDischargeInstructions] = useState<HealthcareInstruction[]>([])
  const [healthcareQuestions, setHealthcareQuestions] = useState<HealthcareQuestion[]>([])
  const [attachedEvidenceIds, setAttachedEvidenceIds] = useState<string[]>([])
  const [documentBusy, setDocumentBusy] = useState(false)
  const [documentMessage, setDocumentMessage] = useState('')
  const [pendingDocumentEvidenceId, setPendingDocumentEvidenceId] = useState('')
  const [pendingDocumentName, setPendingDocumentName] = useState('')
  const [rescheduleDate, setRescheduleDate] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveRetry, setSaveRetry] = useState<AppointmentSaveRetry | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  const healthcareInteractionPayload = () => {
    if (!healthcareInteractionEnabled) return undefined
    const occurredAt = healthcareOccurredAt ? new Date(healthcareOccurredAt).toISOString() : undefined
    return {
      type: healthcareType,
      provider: healthcareProvider.trim() || undefined,
      facility: healthcareFacility.trim() || undefined,
      summary: healthcareSummary.trim() || undefined,
      occurred_at: occurredAt,
      admission_reason: admissionReason.trim() || undefined,
      admitted_at: admittedAt ? new Date(admittedAt).toISOString() : undefined,
      discharged_at: dischargedAt ? new Date(dischargedAt).toISOString() : undefined,
      discharge_destination: dischargeDestination.trim() || undefined,
      investigations: investigations.filter(item => item.name.trim()).map(item => ({
        ...item, name: item.name.trim(), result_summary: item.result_summary?.trim() || undefined,
        next_action: item.next_action?.trim() || undefined,
        ordered_at: item.ordered_at ? new Date(item.ordered_at).toISOString() : undefined,
        collected_at: item.collected_at ? new Date(item.collected_at).toISOString() : undefined,
        result_received_at: item.result_received_at ? new Date(item.result_received_at).toISOString() : undefined,
        reviewed_at: item.reviewed_at ? new Date(item.reviewed_at).toISOString() : undefined,
        due_at: item.due_at ? new Date(item.due_at + 'T12:00:00').toISOString() : undefined,
        timezone: item.due_at || item.ordered_at || item.collected_at || item.result_received_at || item.reviewed_at ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined,
      })),
      referrals: referrals.filter(item => item.specialty_or_provider.trim()).map(item => ({
        ...item, specialty_or_provider: item.specialty_or_provider.trim(), next_action: item.next_action?.trim() || undefined,
        issued_at: item.issued_at ? new Date(item.issued_at).toISOString() : undefined,
        sent_at: item.sent_at ? new Date(item.sent_at).toISOString() : undefined,
        completed_at: item.completed_at ? new Date(item.completed_at).toISOString() : undefined,
        due_at: item.due_at ? new Date(item.due_at + 'T12:00:00').toISOString() : undefined,
        timezone: item.due_at || item.issued_at || item.sent_at || item.completed_at ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined,
      })),
      recommendations: recommendations.filter(item => item.text.trim()).map(item => ({
        ...item, text: item.text.trim(), next_action: item.next_action?.trim() || undefined,
        due_at: item.due_at ? new Date(item.due_at + 'T12:00:00').toISOString() : undefined,
        timezone: item.due_at ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined,
      })),
      discharge_instructions: dischargeInstructions.filter(item => item.text.trim()).map(item => ({
        ...item, text: item.text.trim(), next_action: item.next_action?.trim() || undefined,
        due_at: item.due_at ? new Date(item.due_at + 'T12:00:00').toISOString() : undefined,
        timezone: item.due_at ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined,
      })),
      questions: healthcareQuestions.filter(item => item.question.trim()).map(item => ({
        ...item, question: item.question.trim(), next_action: item.next_action?.trim() || undefined,
        owner: item.owner?.trim() || undefined,
        intended_answerer_label: item.intended_answerer_label?.trim() || undefined,
        due_at: item.due_at ? new Date(item.due_at + 'T12:00:00').toISOString() : undefined,
        timezone: item.due_at ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined,
      })),
    }
  }

  const restoreHealthcareInteraction = (payload?: Record<string, unknown>) => {
    const raw = payload?.healthcareInteraction
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      setHealthcareInteractionEnabled(false)
      setHealthcareType('consultation')
      setHealthcareProvider('')
      setHealthcareFacility('')
      setHealthcareSummary('')
      setHealthcareOccurredAt('')
      setAdmissionReason('')
      setAdmittedAt('')
      setDischargedAt('')
      setDischargeDestination('')
      setInvestigations([])
      setReferrals([])
      setRecommendations([])
      setDischargeInstructions([])
      setHealthcareQuestions([])
      return
    }
    const interaction = raw as Record<string, unknown>
    setHealthcareInteractionEnabled(true)
    setHealthcareType(typeof interaction.type === 'string' ? interaction.type : 'other')
    setHealthcareProvider(typeof interaction.provider === 'string' ? interaction.provider : '')
    setHealthcareFacility(typeof interaction.facility === 'string' ? interaction.facility : '')
    setHealthcareSummary(typeof interaction.summary === 'string' ? interaction.summary : '')
    setHealthcareOccurredAt(typeof interaction.occurred_at === 'string' ? localDateTimeInput(interaction.occurred_at) : '')
    setAdmissionReason(typeof interaction.admission_reason === 'string' ? interaction.admission_reason : '')
    setAdmittedAt(typeof interaction.admitted_at === 'string' ? localDateTimeInput(interaction.admitted_at) : '')
    setDischargedAt(typeof interaction.discharged_at === 'string' ? localDateTimeInput(interaction.discharged_at) : '')
    setDischargeDestination(typeof interaction.discharge_destination === 'string' ? interaction.discharge_destination : '')
    const restoreDueDates = (items: unknown) => Array.isArray(items) ? items.map(item => {
      const value = item && typeof item === 'object' ? item as Record<string, unknown> : {}
      return { ...value, due_at: typeof value.due_at === 'string' ? localDateInput(value.due_at) : undefined }
    }) : []
    const restoreEventTimes = (items: unknown) => Array.isArray(items) ? items.map(item => {
      const value = item && typeof item === 'object' ? item as Record<string, unknown> : {}
      return {
        ...value,
        ordered_at: typeof value.ordered_at === 'string' ? localDateTimeInput(value.ordered_at) : undefined,
        collected_at: typeof value.collected_at === 'string' ? localDateTimeInput(value.collected_at) : undefined,
        result_received_at: typeof value.result_received_at === 'string' ? localDateTimeInput(value.result_received_at) : undefined,
        reviewed_at: typeof value.reviewed_at === 'string' ? localDateTimeInput(value.reviewed_at) : undefined,
        issued_at: typeof value.issued_at === 'string' ? localDateTimeInput(value.issued_at) : undefined,
        sent_at: typeof value.sent_at === 'string' ? localDateTimeInput(value.sent_at) : undefined,
        completed_at: typeof value.completed_at === 'string' ? localDateTimeInput(value.completed_at) : undefined,
      }
    }) : []
    setInvestigations((restoreEventTimes(restoreDueDates(interaction.investigations)) as unknown as HealthcareInvestigation[]).map(item => ({
      ...item, status: typeof item.status === 'string' ? item.status : 'unknown',
    })))
    setReferrals((restoreEventTimes(restoreDueDates(interaction.referrals)) as unknown as HealthcareReferral[]).map(item => ({
      ...item, status: typeof item.status === 'string' ? item.status : 'unknown',
    })))
    setRecommendations(restoreDueDates(interaction.recommendations) as HealthcareInstruction[])
    setDischargeInstructions(restoreDueDates(interaction.discharge_instructions) as HealthcareInstruction[])
    setHealthcareQuestions((restoreDueDates(interaction.questions) as HealthcareQuestion[]).map(item => ({
      ...item, status: typeof item.status === 'string' ? item.status : 'unknown',
    })))
  }

  const healthcareEvidenceOptions = () => {
    const options = (brief?.documents || []).filter(document =>
      typeof document.source_evidence_id === 'string'
      && attachedEvidenceIds.includes(document.source_evidence_id)
    )
    if (
      pendingDocumentEvidenceId
      && attachedEvidenceIds.includes(pendingDocumentEvidenceId)
      && !options.some(document => document.source_evidence_id === pendingDocumentEvidenceId)
    ) {
      options.push({
        source_evidence_id: pendingDocumentEvidenceId,
        filename: pendingDocumentName || 'Recently linked document',
      } as NonNullable<PreparationBrief['documents']>[number])
    }
    return options
  }

  const healthcareEvidenceSummary = (evidenceIds?: string[]) => {
    if (!evidenceIds?.length) return ''
    const names = evidenceIds.map(id =>
      (brief?.documents || []).find(document => document.source_evidence_id === id)?.filename
    ).filter((name): name is string => typeof name === 'string' && !!name.trim())
    return names.length
      ? 'Supporting document: ' + names.join(', ')
      : evidenceIds.length + (evidenceIds.length === 1 ? ' supporting document linked' : ' supporting documents linked')
  }

  const renderHealthcareEvidencePicker = (
    selectedEvidenceIds: string[] | undefined,
    onChange: (evidenceIds: string[]) => void,
  ) => {
    const options = healthcareEvidenceOptions()
    if (!options.length) return null
    return <details className="guided-optional-capture">
      <summary>Link a supporting document (optional)</summary>
      <label className="guided-capture-label">Documents that support this item
        <select multiple value={selectedEvidenceIds || []} onChange={event => onChange(Array.from(event.currentTarget.selectedOptions).map(option => option.value))}>
          {options.map((document, index) => <option key={document.source_evidence_id || index} value={document.source_evidence_id || ''}>
            {caregiverSourceText(document.filename) || 'Saved document'}{document.recorded_at ? ' · ' + new Date(document.recorded_at).toLocaleDateString() : ''}
          </option>)}
        </select>
      </label>
      <p className="guided-footnote">Only documents linked to this appointment are listed. A document is source material; it does not by itself verify the summary above.</p>
    </details>
  }

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setError('')
    setMessage('')
    setBrief(null)
    setRecord(null)
    setAppointmentId('')
    setAppointmentRevision(null)
    setAppointmentTimezone('')
    setRescheduleDateOnly('')
    setOutcome(null)
    setOutcomeProposals([])
    setNote('')
    setProfessionalStatement('')
    setRecordedDecisions('')
    setRecordedInstructions('')
    setUnansweredQuestions('')
    setFollowUps('')
    restoreHealthcareInteraction(undefined)
    setAttachedEvidenceIds([])
    setDocumentMessage('')
    setPendingDocumentEvidenceId('')
    setPendingDocumentName('')
    setCorrectionDrafts({})
    setCorrectionContexts({})
    void (async () => {
      try {
        await ensureAnonymousSession()
        if (cancelled) return
        const [briefResult, workspaceResult] = await Promise.allSettled([
          getJSON('/appointment-workspaces/preparation-brief?window_days=90') as Promise<PreparationBrief>,
          getJSON('/appointment-workspaces') as Promise<{ items?: WorkspaceRecord[] }>,
        ])
        if (cancelled) return
        let selectedAppointmentId: string | null = null
        let selectedAppointmentStatus: string | null = null
        if (briefResult.status === 'fulfilled') {
          setBrief(briefResult.value)
          const nextAppointment = selectNextAppointment(briefResult.value)
          const preferredAppointment = appointmentId
            ? briefResult.value.appointments.find(item => item.source_id === appointmentId) || (briefResult.value.next_appointment?.source_id === appointmentId ? briefResult.value.next_appointment : null)
            : null
          const selectedAppointment = preferredAppointment || nextAppointment
          selectedAppointmentId = selectedAppointment?.source_id || null
          selectedAppointmentStatus = selectedAppointment?.status?.toLowerCase() || null
          setAppointmentId(selectedAppointmentId || '')
          setBookingConfirmationNote('')
          setBookingConfirmedDate('')
          setBookingConfirmedTime('')
          setBookingConfirmationMethod('phone')
          setAppointmentRevision(typeof nextAppointment?.revision === 'number' ? nextAppointment.revision : null)
          setAppointmentTimezone(typeof nextAppointment?.scheduled_at_timezone === 'string' ? nextAppointment.scheduled_at_timezone : '')
          if (!initialTaskStage.current && nextAppointment && ['completed', 'resolved', 'historical'].includes(nextAppointment.status.toLowerCase())) {
            setStage('after')
          }
        } else {
          setError('Your visit summary could not be loaded. Your care record has not been changed.')
        }
        if (workspaceResult.status === 'fulfilled' && briefResult.status === 'fulfilled') {
          const items = workspaceResult.value.items || []
          let latest = selectedAppointmentId
            ? latestWorkspaceForAppointment(items, selectedAppointmentId)
            : null
          // Prepare and persist the workspace automatically for an existing
          // scheduled appointment. The caregiver does not complete a form.
          // This creates continuity workspace only; it does not book a visit.
          if (
            !latest &&
            selectedAppointmentId &&
            ['scheduled', 'upcoming', 'today', 'rescheduled', 'date_unknown'].includes(selectedAppointmentStatus || '')
          ) {
            try {
              const generated = await postJSON('/appointment-workspaces/ensure-upcoming', {}) as { workspace?: WorkspaceRecord | null }
              if (cancelled) return
              // Never attach a workspace for a different appointment just
              // because it happens to be the next one returned by the server.
              latest = generated.workspace?.appointment_id === selectedAppointmentId
                ? generated.workspace
                : null
              if (!latest && !cancelled) {
                setMessage('Your visit summary is ready. Its preparation workspace could not be matched to this appointment; no other visit was substituted.')
              }
            } catch {
              if (!cancelled) setMessage('Your visit summary is ready. Its preparation workspace could not be saved just now; you can still review the summary and try again later.')
            }
          }
          if (
            !initialTaskStage.current &&
            (latest?.status === 'outcome_pending' || latest?.payload?.captureStage === 'after') &&
            !cancelled
          ) {
            // Restore the after-visit workspace stage without changing the
            // appointment lifecycle or asserting that attendance was confirmed.
            setStage('after')
          }
          if (latest) {
            setRecord(latest)
            if (latest.appointment_id) setAppointmentId(latest.appointment_id)
            setNote(typeof latest.payload?.caregiverReport === 'string' ? latest.payload.caregiverReport : '')
            setProfessionalStatement(typeof latest.payload?.clinicianFindings === 'string' ? latest.payload.clinicianFindings : '')
            setRecordedDecisions(typeof latest.payload?.decisions === 'string' ? latest.payload.decisions : '')
            setRecordedInstructions(typeof latest.payload?.instructions === 'string' ? latest.payload.instructions : '')
            setUnansweredQuestions(typeof latest.payload?.unanswered === 'string' ? latest.payload.unanswered : '')
            setFollowUps(appointmentFollowUpText(latest.payload))
            restoreHealthcareInteraction(latest.payload)
            setAttachedEvidenceIds(Array.isArray(latest.payload?.attachedEvidenceIds) ? latest.payload.attachedEvidenceIds.filter((id): id is string => typeof id === 'string') : [])
            try {
              const draft = await getJSON('/appointment-workspaces/' + encodeURIComponent(latest.id) + '/outcome-draft') as OutcomeDraft
              if (!cancelled) setOutcome(draft)
              try {
                const proposals = await getJSON('/appointment-workspaces/' + encodeURIComponent(latest.id) + '/outcome-proposals') as { items?: OutcomeProposal[] }
                let items = proposals.items || []
                if (
                  items.length === 0 &&
                  (latest.status === 'outcome_pending' || latest.payload?.captureStage === 'after') &&
                  typeof latest.payload?.caregiverReport === 'string' &&
                  latest.payload.caregiverReport.trim()
                ) {
                  const prepared = await postJSON('/appointment-workspaces/' + encodeURIComponent(latest.id) + '/outcome-proposals', {}) as { items?: OutcomeProposal[] }
                  items = prepared.items || []
                }
                if (!cancelled) setOutcomeProposals(items)
              } catch {
                if (!cancelled) {
                  setOutcomeProposals([])
                  if (latest.payload?.captureStage === 'after') setError('Your appointment note is saved. SolenOS could not prepare the suggested details just now.')
                }
              }
            } catch {
              if (!cancelled) {
                setOutcome(null)
                setError('Your appointment note is still saved, but we couldn’t load its details. Try refreshing.')
              }
            }
          } else if (!cancelled) {
            setRecord(null)
            setOutcome(null)
            setOutcomeProposals([])
            setNote('')
          }
        } else {
          setError('Saved appointment information could not be loaded. Your care record has not been changed.')
        }
      } catch (cause) {
        if (!cancelled) setError('We couldn’t open the appointment details. Please try again.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [open, appointmentId, reloadToken])

  useEffect(() => {
    if (!open || !appointmentId) {
      setLinkedCalendarEvents([])
      setLinkedCalendarStatus('idle')
      return
    }
    let cancelled = false
    setLinkedCalendarEvents([])
    setLinkedCalendarStatus('idle')
    void (async () => {
      try {
        await ensureAnonymousSession()
        const result = await getJSON('/calendar-intelligence/appointments/' + encodeURIComponent(appointmentId) + '/external-events') as { events?: LinkedCalendarEvent[] }
        if (!cancelled) {
          setLinkedCalendarEvents(result.events || [])
          setLinkedCalendarStatus('loaded')
        }
      } catch {
        if (!cancelled) {
          setLinkedCalendarEvents([])
          setLinkedCalendarStatus('unavailable')
        }
      }
    })()
    return () => { cancelled = true }
  }, [open, appointmentId, reloadToken])

  const refreshOutcome = async (recordId: string) => {
    setError('')
    setMessage('')
    const [recordResult, draftResult, proposalResult] = await Promise.allSettled([
      getJSON('/appointment-workspaces/' + encodeURIComponent(recordId)) as Promise<WorkspaceRecord>,
      getJSON('/appointment-workspaces/' + encodeURIComponent(recordId) + '/outcome-draft') as Promise<OutcomeDraft>,
      getJSON('/appointment-workspaces/' + encodeURIComponent(recordId) + '/outcome-proposals') as Promise<{ items?: OutcomeProposal[] }>,
    ])
    if (recordResult.status === 'fulfilled') setRecord(recordResult.value)
    if (draftResult.status === 'fulfilled') setOutcome(draftResult.value)
    if (proposalResult.status === 'fulfilled') setOutcomeProposals(proposalResult.value.items || [])
    if (recordResult.status === 'rejected' || draftResult.status === 'rejected' || proposalResult.status === 'rejected') {
      setError('Saved appointment information could not be fully refreshed. Your saved notes have not been changed. Try again.')
      return
    }
    setMessage('Appointment information refreshed from your saved records.')
  }

  const refreshSavedWorkspace = async (preferredAppointmentId?: string) => {
    await ensureAnonymousSession()
    const [briefResult, workspaceResult] = await Promise.all([
      getJSON('/appointment-workspaces/preparation-brief?window_days=90') as Promise<PreparationBrief>,
      getJSON('/appointment-workspaces') as Promise<{ items?: WorkspaceRecord[] }>,
    ])
    setBrief(briefResult)
    const nextAppointment = selectNextAppointment(briefResult)
    const preferredAppointment = preferredAppointmentId
      ? briefResult.appointments.find(item => item.source_id === preferredAppointmentId) || (briefResult.next_appointment?.source_id === preferredAppointmentId ? briefResult.next_appointment : null)
      : null
    const selectedAppointment = preferredAppointment || nextAppointment
    const selectedAppointmentId = selectedAppointment?.source_id || null
    setAppointmentId(selectedAppointmentId || '')
    setAppointmentRevision(typeof selectedAppointment?.revision === 'number' ? selectedAppointment.revision : null)
    setAppointmentTimezone(typeof selectedAppointment?.scheduled_at_timezone === 'string' ? selectedAppointment.scheduled_at_timezone : '')
    setBookingConfirmationNote('')
    setBookingConfirmedDate('')
    setBookingConfirmedTime('')
    setBookingConfirmationMethod('phone')

    const items = workspaceResult.items || []
    const latest = selectedAppointmentId
      ? latestWorkspaceForAppointment(items, selectedAppointmentId)
      : null
    setRecord(latest)
    if (!latest) {
      setOutcome(null)
      setOutcomeProposals([])
      setNote('')
      setProfessionalStatement('')
      setRecordedDecisions('')
      setRecordedInstructions('')
      setUnansweredQuestions('')
      setFollowUps('')
      restoreHealthcareInteraction(undefined)
      setAttachedEvidenceIds([])
      return
    }
    if (latest.appointment_id) setAppointmentId(latest.appointment_id)
    setNote(typeof latest.payload?.caregiverReport === 'string' ? latest.payload.caregiverReport : '')
    setProfessionalStatement(typeof latest.payload?.clinicianFindings === 'string' ? latest.payload.clinicianFindings : '')
    setRecordedDecisions(typeof latest.payload?.decisions === 'string' ? latest.payload.decisions : '')
    setRecordedInstructions(typeof latest.payload?.instructions === 'string' ? latest.payload.instructions : '')
    setUnansweredQuestions(typeof latest.payload?.unanswered === 'string' ? latest.payload.unanswered : '')
    setFollowUps(appointmentFollowUpText(latest.payload))
    restoreHealthcareInteraction(latest.payload)
    setAttachedEvidenceIds(Array.isArray(latest.payload?.attachedEvidenceIds) ? latest.payload.attachedEvidenceIds.filter((id): id is string => typeof id === 'string') : [])

    const [draftResult, proposalResult] = await Promise.allSettled([
      getJSON('/appointment-workspaces/' + encodeURIComponent(latest.id) + '/outcome-draft') as Promise<OutcomeDraft>,
      getJSON('/appointment-workspaces/' + encodeURIComponent(latest.id) + '/outcome-proposals') as Promise<{ items?: OutcomeProposal[] }>,
    ])
    setOutcome(draftResult.status === 'fulfilled' ? draftResult.value : null)
    setOutcomeProposals(proposalResult.status === 'fulfilled' ? proposalResult.value.items || [] : [])
    if (draftResult.status === 'rejected' || proposalResult.status === 'rejected') {
      setError('Some saved appointment details could not be refreshed. Your saved information has not been changed. Try again.')
    }
  }

  const prepareOutcomeReview = async () => {
    if (!record) return
    const measuredTask = beginProductUsageTask("appointments", "appointment_action", { action: "prepare_outcome_review", ...usageVersionProperties })
    setProposalBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await postJSON('/appointment-workspaces/' + encodeURIComponent(record.id) + '/outcome-proposals', {}) as { items?: OutcomeProposal[]; count?: number; written_to_lcr?: boolean }
      setOutcomeProposals(result.items || [])
      // Preparing suggestions must never be described as read-only unless the server
      // explicitly confirms that it did not write to the Care Record.
      if (result.written_to_lcr !== false) {
        if (result.written_to_lcr === true) {
          window.dispatchEvent(new Event("careRecordUpdated"))
          setError("SolenOS reported that a care detail was added before you reviewed it. Check your Care Record now before relying on these suggestions.")
        } else {
          setError("SolenOS could not confirm that your Care Record was left unchanged. Check your Care Record before relying on these suggestions.")
        }
        completeProductUsageTask(measuredTask)
        return
      }
      setMessage((result.count || 0) + ' possible care updates were prepared from your saved appointment details. Nothing is added to your Care Record until you review and approve a suggested detail.')
      completeProductUsageTask(measuredTask)
    } catch (cause) {
      if (isDefinitiveProductUsageFailure(cause)) failProductUsageTask(measuredTask, "server_rejected")
      setError('Appointment information could not be prepared for review. Please try again.')
    } finally {
      setProposalBusy(false)
    }
  }

  const reviewOutcomeProposal = async (proposal: OutcomeProposal, decision: 'accept' | 'correct' | 'reject') => {
    if (!record) return
    if (decision !== 'reject' && understandingConfirmedByProposal[proposal.id] !== true) {
      setError('Review and confirm what SolenOS understood before accepting or correcting this appointment report.')
      return
    }
    const measuredTask = beginProductUsageTask("appointments", "appointment_action", { action: "review_outcome_proposal", decision, ...usageVersionProperties })
    setProposalBusy(true)
    setError('')
    setMessage('')
    try {
      const body: Record<string, string | boolean> = { decision, understanding_confirmed: decision !== 'reject' && understandingConfirmedByProposal[proposal.id] === true }
      if (decision === 'correct') {
        body.corrected_text = correctionDrafts[proposal.id] || ''
        body.correction_context = correctionContexts[proposal.id] || ''
      }
      const result = await postJSON(
        '/appointment-workspaces/' + encodeURIComponent(record.id) + '/outcome-proposals/' + encodeURIComponent(proposal.id) + '/review',
        body,
      ) as {
        proposal: OutcomeProposal;
        corrected_proposal?: OutcomeProposal | null;
        written_to_lcr?: boolean;
        reconciliation?: { stages?: Record<string, string> } | null;
      }
      if (result.written_to_lcr === true) window.dispatchEvent(new Event("careRecordUpdated"))
      setUnderstandingConfirmedByProposal(current => {
        const next = { ...current }
        delete next[proposal.id]
        return next
      })
      setOutcomeProposals(current => {
        const updated = current.map(item => item.id === proposal.id ? result.proposal : item)
        return result.corrected_proposal && !updated.some(item => item.id === result.corrected_proposal?.id)
          ? [...updated, result.corrected_proposal]
          : updated
      })
      try {
        await refreshSavedWorkspace(appointmentId || undefined)
      } catch {
        setError('Your review was saved, but appointment details could not refresh. Open the appointment again and try refreshing.')
      }
      setMessage(decision === 'accept'
        ? (result.written_to_lcr
            ? result.reconciliation?.stages?.reconciliation === 'committed'
              ? 'Accepted as a caregiver-reviewed care record detail, and the care record was reassessed. It is not clinically verified.'
              : 'Added to your Care Record as your report. A healthcare professional has not confirmed it.'
            : 'No care record detail was created.')
        : decision === 'correct'
          ? 'Your correction was saved for review. It will not change your Care Record until you approve it.'
          : 'You chose not to add this detail. Your decision is saved in the review history.')
      completeProductUsageTask(measuredTask)
    } catch (cause) {
      if (isDefinitiveProductUsageFailure(cause)) failProductUsageTask(measuredTask, "server_rejected")
      setError('Your review could not be saved. Please try again.')
    } finally {
      setProposalBusy(false)
    }
  }

  const linkDocumentToAppointment = async (evidenceId = pendingDocumentEvidenceId, documentName = pendingDocumentName): Promise<boolean> => {
    if (!evidenceId || !appointmentId) return false
    setDocumentBusy(true)
    setDocumentMessage('')
    setPendingDocumentEvidenceId(evidenceId)
    setPendingDocumentName(documentName)
    const measuredTask = beginProductUsageTask("appointments", "appointment_action", { action: "link_document", ...usageVersionProperties })
    try {
      const nextIds = [...new Set([...attachedEvidenceIds, evidenceId])]
      const payload = {
        ...(record?.payload || {}),
        caregiverReport: note.trim(),
        clinicianFindings: professionalStatement.trim(),
        decisions: recordedDecisions.trim(),
        instructions: recordedInstructions.trim(),
        unanswered: unansweredQuestions.trim(),
        followUps: appointmentFollowUpsFromText(followUps, record?.payload, record?.id || appointmentId),
        ...(healthcareInteractionPayload() ? { healthcareInteraction: healthcareInteractionPayload() } : {}),
        attachedEvidenceIds: nextIds,
        captureStage: 'after',
      }
      const persisted = record
        ? await patchJSON('/appointment-workspaces/' + encodeURIComponent(record.id), {
            expected_version: record.version_number,
            status: record.status,
            payload,
            change_reason: 'Link saved care document to appointment',
            idempotency_key: newAppointmentSaveKey(),
          }) as WorkspaceRecord
        : await postJSON('/appointment-workspaces', {
            appointment_id: appointmentId,
            status: 'outcome_pending',
            payload,
            change_reason: 'Link saved care document to appointment',
            idempotency_key: newAppointmentSaveKey(),
          }) as WorkspaceRecord
      setRecord(persisted)
      setAttachedEvidenceIds(nextIds)
      setPendingDocumentEvidenceId('')
      setPendingDocumentName('')
      setDocumentMessage('The original document is now attached to this appointment.')
      setMessage('Document attached to the saved appointment record.')
      window.dispatchEvent(new Event('careRecordUpdated'))
      try { await refreshSavedWorkspace() } catch { /* the persisted link remains available on reload */ }
      completeProductUsageTask(measuredTask)
      return true
    } catch (cause) {
      if (isDefinitiveProductUsageFailure(cause)) failProductUsageTask(measuredTask, "server_rejected")
      setDocumentMessage('The original is saved in Documents, but its appointment link could not be saved. Retry linking; do not upload it again.')
      return false
    } finally {
      setDocumentBusy(false)
    }
  }

  const retryDocumentLink = async () => linkDocumentToAppointment()

  const updateAppointmentLifecycle = async (status: 'completed' | 'cancelled' | 'rescheduled') => {
    if (!appointmentId) return
    if (status === 'rescheduled' && rescheduleDate && !appointmentTimezone.trim()) {
      setError("Enter the clinic's IANA time zone before saving an exact appointment time.")
      return
    }
    if (appointmentRevision === null) {
      setError('The latest appointment version could not be verified. Refresh the appointment before changing it.')
      return
    }
    setProposalBusy(true)
    setError('')
    setMessage('')
    const measuredTask = beginProductUsageTask("appointments", "appointment_action", { action: "update_lifecycle", requested_status: status, ...usageVersionProperties })
    try {
      const body: Record<string, unknown> = { status, expected_revision: appointmentRevision }
      if (status === 'rescheduled') {
        if (rescheduleDate) {
          body.scheduled_at_local = rescheduleDate
          body.scheduled_at_timezone = appointmentTimezone.trim()
        } else if (rescheduleDateOnly) {
          body.scheduled_date = rescheduleDateOnly
        } else {
          body.scheduled_at = null
        }
      }
      const updated = await patchJSON('/appointments/' + encodeURIComponent(appointmentId) + '/lifecycle', body) as { revision?: number }
      if (typeof updated.revision === 'number') setAppointmentRevision(updated.revision)
      setRescheduleDate('')
      setRescheduleDateOnly('')
      window.dispatchEvent(new CustomEvent("taskChangesSaved", { detail: { task: "appointment" } }))
      setMessage(status === 'cancelled'
        ? 'The appointment is marked cancelled in the Care Record. No external booking action was taken.'
        : status === 'completed'
          ? 'You told us the visit took place. This does not mean the clinic has confirmed it.'
          : rescheduleDate
            ? 'The new date and time are saved in the Care Record. SolenOS has not contacted the provider; check the booking status above before treating the replacement slot as confirmed.'
            : rescheduleDateOnly
              ? 'The new calendar date is saved. The appointment time is still unknown. SolenOS has not contacted the provider; check the booking status above before treating the replacement slot as confirmed.'
              : 'The appointment is marked rescheduled, but its new date is still unknown. Confirmation of a replacement slot is still separate.')
      setReloadToken(value => value + 1)
      completeProductUsageTask(measuredTask)
    } catch (cause) {
      if (isDefinitiveProductUsageFailure(cause)) failProductUsageTask(measuredTask, "server_rejected")
      setError('The appointment status could not be saved. The existing appointment information has not been changed.')
    } finally {
      setProposalBusy(false)
    }
  }

  const createManualAppointment = async () => {
    if (!manualAppointmentTitle.trim()) {
      setError('Add an appointment name before saving.')
      return
    }
    if (manualAppointmentTime && (!manualAppointmentDate || !manualAppointmentTimezone.trim())) {
      setError("Enter the appointment date and the clinic's IANA time zone when adding an exact time.")
      return
    }
    setProposalBusy(true)
    setError('')
    setMessage('')
    const measuredTask = beginProductUsageTask("appointments", "appointment_action", { action: "create_manual_appointment", ...usageVersionProperties })
    try {
      const session = await ensureAnonymousSession()
      const body: Record<string, string> = {
        person_id: session.person.id,
        created_by_caregiver_id: session.caregiver.id,
        title: manualAppointmentTitle.trim(),
        provider: manualAppointmentProvider.trim(),
        healthcare_org: manualAppointmentOrg.trim(),
        location: manualAppointmentLocation.trim(),
        booking_contact: manualBookingContact.trim(),
        booking_instructions: manualBookingInstructions.trim(),
        status: manualAppointmentDate ? 'scheduled' : 'date_unknown',
        time_precision: manualAppointmentTime ? 'exact' : manualAppointmentDate ? 'date_only' : 'unknown',
        time_provenance: manualAppointmentDate ? 'caregiver_reported' : 'not_recorded',
        preparation_notes: '',
        idempotency_key: manualAppointmentIdempotencyKey,
      }
      if (manualAppointmentLocation.trim()) body.location_provenance = 'caregiver_reported'
      if (manualAppointmentTime) {
        body.scheduled_at_local = manualAppointmentDate + 'T' + manualAppointmentTime + ':00'
        body.scheduled_at_timezone = manualAppointmentTimezone.trim()
      } else if (manualAppointmentDate) {
        body.scheduled_date = manualAppointmentDate
        if (manualAppointmentTimezone.trim()) body.scheduled_at_timezone = manualAppointmentTimezone.trim()
      }
      const created = await postJSON('/appointments', body) as { id: string }
      setManualAppointmentTitle('')
      setManualAppointmentProvider('')
      setManualAppointmentOrg('')
      setManualAppointmentLocation('')
      setManualAppointmentDate('')
      setManualAppointmentTime('')
      setManualAppointmentTimezone('')
      setManualBookingContact('')
      setManualBookingInstructions('')
      setManualAppointmentIdempotencyKey(newAppointmentCreateKey())
      window.dispatchEvent(new Event('careRecordUpdated'))
      setMessage('Appointment saved to the Care Record as Not Booked. SolenOS has not contacted the provider or confirmed the booking.')
      completeProductUsageTask(measuredTask)
      try {
        await refreshSavedWorkspace(created.id)
      } catch {
        setError('The appointment was saved, but the updated appointment list could not be refreshed. Your saved record is unchanged; try refreshing.')
      }
    } catch (cause) {
      if (isDefinitiveProductUsageFailure(cause)) failProductUsageTask(measuredTask, "server_rejected")
      setError(cause instanceof Error ? cause.message : 'The appointment could not be saved. Retry with the same details to avoid creating a duplicate.')
    } finally {
      setProposalBusy(false)
    }
  }

  const updateAppointmentBookingStatus = async (status: 'booking_requested' | 'confirmed') => {
    if (!appointmentId) return
    if (appointmentRevision === null) {
      setError('The latest appointment version could not be verified. Refresh before changing its booking status.')
      return
    }
    const currentAppointment = activeAppointment
    if (status === 'confirmed') {
      if (!bookingConfirmationNote.trim() || bookingConfirmationNote.trim().length < 5) {
        setError('Record what the provider confirmed before marking this appointment as confirmed.')
        return
      }
      if (!bookingConfirmedDate && !currentAppointment?.scheduled_date && !currentAppointment?.scheduled_at) {
        setError('Enter the date the provider confirmed. A confirmed booking cannot have an unknown date.')
        return
      }
      if (bookingConfirmedTime && (!bookingConfirmedDate || !appointmentTimezone.trim())) {
        setError("Enter the appointment date and the clinic's IANA time zone for an exact confirmed time.")
        return
      }
    }
    setProposalBusy(true)
    setError('')
    setMessage('')
    const measuredTask = beginProductUsageTask("appointments", "appointment_action", { action: "update_booking_status", requested_status: status, ...usageVersionProperties })
    try {
      const body: Record<string, unknown> = {
        expected_revision: appointmentRevision,
        status,
        change_reason: status === 'confirmed'
          ? 'Caregiver recorded provider confirmation from the appointment workspace.'
          : 'Caregiver recorded that they requested the appointment from the provider.',
      }
      if (status === 'confirmed') {
        body.confirmation_method = bookingConfirmationMethod
        body.confirmation_note = bookingConfirmationNote.trim()
        if (bookingConfirmedTime) {
          body.scheduled_at_local = bookingConfirmedDate + 'T' + bookingConfirmedTime + ':00'
          body.scheduled_at_timezone = appointmentTimezone.trim()
        } else if (bookingConfirmedDate) {
          body.scheduled_date = bookingConfirmedDate
          if (appointmentTimezone.trim()) body.scheduled_at_timezone = appointmentTimezone.trim()
        }
      }
      const updated = await patchJSON('/appointments/' + encodeURIComponent(appointmentId) + '/booking-status', body) as { revision?: number; booking_status?: string }
      if (typeof updated.revision === 'number') setAppointmentRevision(updated.revision)
      setBookingConfirmedDate('')
      setBookingConfirmedTime('')
      window.dispatchEvent(new CustomEvent("taskChangesSaved", { detail: { task: "appointment" } }))
      window.dispatchEvent(new Event('careRecordUpdated'))
      setMessage(status === 'confirmed'
        ? 'You recorded that the provider confirmed this appointment. SolenOS has not independently verified the provider.'
        : 'Booking Requested recorded from your report. Provider confirmation is still pending.')
      setReloadToken(value => value + 1)
      completeProductUsageTask(measuredTask)
    } catch (cause) {
      if (isDefinitiveProductUsageFailure(cause)) failProductUsageTask(measuredTask, "server_rejected")
      setError(cause instanceof Error ? cause.message : 'The booking status could not be saved. The appointment has not been changed.')
    } finally {
      setProposalBusy(false)
    }
  }

  const saveNote = async () => {
    if (!appointmentId && !record?.appointment_id) {
      setError('We couldn’t find an existing appointment to add this note to. No new appointment was created.')
      return
    }
    if (!note.trim() && !professionalStatement.trim() && !recordedDecisions.trim() && !recordedInstructions.trim() && !unansweredQuestions.trim() && !followUps.trim() && !healthcareInteractionEnabled) {
      setMessage('Nothing to save. You can continue without adding a note.')
      if (stage === 'after' && record) {
        try { await refreshOutcome(record.id) } catch (cause) {
          setError('Appointment information could not be refreshed. Please try again.')
        }
      }
      return
    }
    setSaving(true)
    setError('')
    setMessage('')
    const measuredTask = beginProductUsageTask("appointments", "appointment_action", { action: "save_appointment_note", stage, ...usageVersionProperties })
    try {
      await ensureAnonymousSession()
      const payload = {
        ...(record?.payload || {}),
        caregiverReport: note.trim(),
        clinicianFindings: professionalStatement.trim(),
        decisions: recordedDecisions.trim(),
        instructions: recordedInstructions.trim(),
        unanswered: unansweredQuestions.trim(),
        followUps: appointmentFollowUpsFromText(followUps, record?.payload, record?.id || appointmentId),
        ...(healthcareInteractionPayload() ? { healthcareInteraction: healthcareInteractionPayload() } : {}),
        attachedEvidenceIds,
        captureStage: stage,
      }
      const nextStatus = record
        ? record.status === 'preparation' && stage !== 'prepare'
          ? stage === 'during' ? 'during_visit' : 'outcome_pending'
          : record.status === 'during_visit' && stage === 'after' ? 'outcome_pending' : record.status
        : stageStatus[stage]
      const changeReason = 'Caregiver saved an optional appointment note'
      const saveSignature = JSON.stringify({
        recordId: record?.id || null,
        expectedVersion: record?.version_number || null,
        appointmentId: appointmentId || null,
        status: nextStatus,
        payload,
        changeReason,
      })
      const requestKey = saveRetry?.signature === saveSignature ? saveRetry.key : newAppointmentSaveKey()
      setSaveRetry({ signature: saveSignature, key: requestKey })
      let saved: WorkspaceRecord
      if (record) {
        saved = await patchJSON('/appointment-workspaces/' + encodeURIComponent(record.id), {
          expected_version: record.version_number,
          status: nextStatus,
          payload,
          change_reason: changeReason,
          idempotency_key: requestKey,
        }) as WorkspaceRecord
      } else {
        saved = await postJSON('/appointment-workspaces', {
          appointment_id: appointmentId || undefined,
          status: nextStatus,
          payload,
          change_reason: changeReason,
          idempotency_key: requestKey,
        }) as WorkspaceRecord
      }
      setRecord(saved)
      window.dispatchEvent(new CustomEvent("taskChangesSaved", { detail: { task: "appointment" } }))
      window.dispatchEvent(new Event('careResponsibilitiesChanged'))
      setSaveRetry(null)
      setMessage('Your note is saved as a caregiver report.')
      // Saving after-visit notes is not itself an attendance confirmation.
      // Appointment lifecycle changes require a separate explicit caregiver action.
      try {
        await refreshSavedWorkspace()
        if (stage === 'after') {
          const prepared = await postJSON('/appointment-workspaces/' + encodeURIComponent(saved.id) + '/outcome-proposals', {}) as { items?: OutcomeProposal[]; count?: number }
          setOutcomeProposals(prepared.items || [])
          setMessage((prepared.count || 0) > 0
            ? 'Your note is saved. SolenOS prepared possible care updates for your review. Nothing has been added to your Care Record yet.'
            : 'Your note is saved. SolenOS found no separate care update to suggest from this note.')
        }
      } catch {
        setError(stage === 'after'
          ? 'Your note is saved. SolenOS could not finish preparing the review suggestions; you can retry.'
          : 'Your note was saved. Appointment details could not refresh; open appointment support again to retry.')
      }
      completeProductUsageTask(measuredTask)
    } catch (cause) {
      if (isDefinitiveProductUsageFailure(cause)) failProductUsageTask(measuredTask, "server_rejected")
      setError('Your note could not be saved. Check whether it appears before trying again.')
    } finally {
      setSaving(false)
    }
  }

  const selectedAppointmentEvidenceIds =
    brief?.appointments.find(item => item.source_id === appointmentId)?.evidence_ids ||
    brief?.next_appointment?.evidence_ids ||
    []
  const activeAppointment = brief?.appointments.find(item => item.source_id === appointmentId) || brief?.next_appointment || null
  const linkedAppointmentDocuments = (brief?.documents || []).filter(item =>
    Boolean(item.source_evidence_id && selectedAppointmentEvidenceIds.includes(item.source_evidence_id))
  )
  const otherCareDocuments = (brief?.documents || []).filter(item =>
    !item.source_evidence_id || !selectedAppointmentEvidenceIds.includes(item.source_evidence_id)
  )

  return (
    <section data-task-unsaved className="appointment-workspace guided-appointment" aria-labelledby="appointment-workspace-title" aria-busy={loading || saving}>
      <div className="appointment-heading">
        <div className="appointment-heading-icon" aria-hidden="true"><CalendarDays size={21} /></div>
        <div className="appointment-heading-copy">
          <span className="appointment-kicker">APPOINTMENTS</span>
          <h3 id="appointment-workspace-title">Your appointment, supported by SolenOS</h3>
          <p>Organize, prepare, track and follow through on healthcare appointments without losing important care information.</p>
          <p>SolenOS prepares and organises the information. You only add what it cannot know.</p>
        </div>
        <button type="button" className="appointment-primary" onClick={() => setOpen(value => !value)} aria-expanded={open}>
          {open ? 'Close' : 'Open appointment support'}
        </button>
      </div>

      {open && <>
        {appointmentId && <AppointmentCoveragePanel appointmentId={appointmentId} />}
        <div className="appointment-boundary"><ShieldCheck size={17} aria-hidden="true" /><span>You do not have to fill in forms before, during or after a visit. Notes are optional. Your reports stay marked as yours, and nothing here changes your Care Record without your approval.</span></div>
        {linkedCalendarEvents.length > 0 && <section className="guided-panel" aria-label="Linked calendar schedule">
          <div className="guided-panel-heading"><div><h4>Schedule details</h4><p>Linked from a calendar you approved. This does not confirm that the visit took place.</p></div><span className="guided-state">External source</span></div>
          {linkedCalendarEvents.map(event => <article key={event.id} className="guided-outcome">
            <strong>{caregiverSourceText(event.title) || 'Calendar event'}</strong>
            {event.is_removed && <p className="guided-muted" role="status">This calendar entry was cancelled or removed by the provider. Its saved history is retained; this does not confirm whether the visit took place.</p>}
            {event.understanding_status === 'source_changed_reconfirmation_required' && <p className="guided-muted" role="status">The calendar details changed after you last confirmed what this event meant. Review the event in Connected Apps before relying on this link.</p>}
            <p>{linkedCalendarDate(event)}</p>
            {event.location && <p>{caregiverSourceText(event.location)}</p>}
            {event.caregiver_note && <p className="guided-muted">Your calendar note: {caregiverSourceText(event.caregiver_note)}</p>}
            {event.schedule_mismatch && <p className="guided-muted" role="status">The calendar time differs from the appointment time saved in SolenOS. Review both before relying on the schedule.</p>}
            <small>{event.source} · externally supplied · not independently verified{event.last_successful_sync_at ? ' · Last checked ' + new Date(event.last_successful_sync_at).toLocaleString() : ''}</small>
            {event.sync_status && event.sync_status !== 'succeeded' && <p className="guided-footnote">The latest calendar check did not complete successfully. Treat this schedule detail as potentially out of date.</p>}
          </article>)}
        </section>}
        {linkedCalendarStatus === 'unavailable' && <p className="guided-footnote" role="status">Linked calendar details could not be checked. Your saved appointment and Care Record information are unchanged.</p>}
        <nav className="guided-stages" aria-label="Appointment stages">
          {([['prepare', 'Before'], ['during', 'During'], ['after', 'After']] as const).map(([key, label]) => (
            <button key={key} type="button" className={stage === key ? 'is-active' : ''} aria-pressed={stage === key} onClick={() => { initialTaskStage.current = key; setStage(key) }}>{label}</button>
          ))}
        </nav>
        <ContextualHelp label="Do I need to complete every stage?">
          <p>No. Use Before to prepare, During to capture what happened and After to save notes or follow-up questions. You can leave fields empty and return later. Your notes remain your reports; this view does not change the Care Record without your approval.</p>
        </ContextualHelp>

        {loading && <p className="guided-muted" role="status">Preparing your appointment view…</p>}

        {stage === 'prepare' && <div className="guided-panel">
          <div className="guided-panel-heading"><div><h4>Your visit summary</h4><p>Prepared from information already in your Care Record. Nothing to fill in.</p></div><span className="guided-state">For reference</span></div>
          <details className="guided-optional-capture">
            <summary>Manually record an appointment</summary>
            <p>Save the details you know. This creates a Not Booked appointment record; it does not contact the provider or confirm a booking.</p>
            <label className="guided-capture-label">Appointment name
              <input value={manualAppointmentTitle} onChange={event => setManualAppointmentTitle(event.target.value)} maxLength={180} placeholder="e.g. Neurology follow-up" />
            </label>
            <label className="guided-capture-label">Healthcare professional
              <input value={manualAppointmentProvider} onChange={event => setManualAppointmentProvider(event.target.value)} maxLength={180} placeholder="Name, if known" />
            </label>
            <label className="guided-capture-label">Clinic or facility
              <input value={manualAppointmentOrg} onChange={event => setManualAppointmentOrg(event.target.value)} maxLength={180} placeholder="Clinic or hospital, if known" />
            </label>
            <label className="guided-capture-label">Location
              <input value={manualAppointmentLocation} onChange={event => setManualAppointmentLocation(event.target.value)} maxLength={500} placeholder="Address or area, if known" />
            </label>
            <label className="guided-capture-label">Date (if already provided)
              <input type="date" value={manualAppointmentDate} onChange={event => setManualAppointmentDate(event.target.value)} />
            </label>
            <label className="guided-capture-label">Exact time (optional)
              <input type="time" value={manualAppointmentTime} onChange={event => setManualAppointmentTime(event.target.value)} />
            </label>
            {manualAppointmentTime && <label className="guided-capture-label">Clinic time zone (IANA)
              <input value={manualAppointmentTimezone} onChange={event => setManualAppointmentTimezone(event.target.value)} placeholder="e.g. America/New_York" autoComplete="off" />
            </label>}
            <label className="guided-capture-label">Provider contact details
              <input value={manualBookingContact} onChange={event => setManualBookingContact(event.target.value)} maxLength={1000} placeholder="Phone, email or website supplied by the family" />
            </label>
            <label className="guided-capture-label">Booking instructions
              <textarea value={manualBookingInstructions} onChange={event => setManualBookingInstructions(event.target.value)} maxLength={5000} rows={3} placeholder="What to say, ask for, or prepare before contacting the provider." />
            </label>
            <button type="button" className="guided-secondary" disabled={proposalBusy || !manualAppointmentTitle.trim()} onClick={() => void createManualAppointment()}>Save appointment · Not Booked</button>
          </details>
          {!brief && <p className="guided-muted">Your care history could not be loaded. Missing information is not treated as proof that it does not exist.</p>}
          {brief && <>
            
            <section className="appointment-quick-summary" aria-label="Appointment preparation summary">
              <h5>What SolenOS found</h5>
              {brief.lcr_retrieval_status?.status === 'failed'
                ? <div role="alert"><p className="guided-muted">We couldn’t load all of your Care Record. Your care history may still contain information that isn’t showing here.</p><button type="button" className="guided-secondary" disabled={loading} onClick={() => setReloadToken(value => value + 1)}>Try again</button></div>
                : brief.lcr_retrieval_status?.status === 'partial'
                  ? <div role="status"><p className="guided-muted">We couldn’t check all of your saved care information. This summary may be missing details.</p><button type="button" className="guided-secondary" disabled={loading} onClick={() => setReloadToken(value => value + 1)}>Try again</button></div>
                  : null}
              {brief?.source_coverage?.documents === 'failed' && <div role="alert"><p className="guided-muted">We couldn’t load your saved documents. They may still be there.</p><button type="button" className="guided-secondary" disabled={loading} onClick={() => setReloadToken(value => value + 1)}>Try again</button></div>}
              {brief.appointment_context_status?.code === 'date_unknown' && <p className="guided-muted" role="status">Appointment information exists, but its date has not been recorded. SolenOS has not supplied or assumed a date.</p>}
              {brief.appointment_context_status?.code === 'cancelled' && <p className="guided-muted" role="status">The recorded appointment is marked cancelled. SolenOS does not treat it as a current booking.</p>}
              {brief.appointment_context_status?.code === 'rescheduled' && <p className="guided-muted" role="status">A rescheduled appointment is recorded. Use only the date currently saved in the Care Record.</p>}
              {brief.appointment_context_status?.code === 'occurred' && <p className="guided-muted" role="status">The available appointment records indicate that a visit has already occurred.</p>}
              {brief.appointment_context_status?.code === 'overdue' && <p className="guided-muted" role="status">The recorded appointment date has passed, but attendance is not recorded. SolenOS does not assume that the visit happened.</p>}
              {brief.appointment_context_status?.code === 'follow_up_needed' && <p className="guided-muted" role="status">The care record contains appointment-related questions or follow-ups. These indicate work to clarify, not an external booking.</p>}
              {brief.appointment_context_status?.dependency_review_required === true && <p className="guided-muted" role="alert">An appointment was affected by a correction to the care information. It is temporarily left out of this visit summary until the appointment details have been reviewed. This does not mean the appointment was cancelled.</p>}
              {brief.appointment_context_status?.code === 'visit_recorded' && <p className="guided-muted" role="status">A visit or clinic discussion is recorded in care history, but no separate appointment booking record was found.</p>}
              {brief.appointment_context_status?.code === 'no_appointment_information' && <p className="guided-muted" role="status">We couldn’t find appointment information in the notes and documents available here. This does not mean no appointment exists.</p>}
              <p className="guided-muted">Prepared from the care information SolenOS could access. You do not need to rewrite information already in your Care Record.</p>
              {(brief.living_care_record_context?.retrieval_scan_complete !== true ||
                brief.living_care_record_context?.retrieval_projection_complete !== true ||
                brief.living_care_record_context?.schema_status !== "complete" ||
                (brief.living_care_record_context?.missing_required_sources?.length ?? 0) > 0 ||
                Object.values(brief.source_completeness ?? {}).some(item => item.retrieval_complete === false || item.has_more === true)) &&
                <p className="guided-muted" role="status">Some parts of your Care Record could not be fully checked. This summary may be incomplete; that does not mean the information is missing from your Care Record.</p>}
              {brief.events.length === 0 && brief.facts.length === 0 && !(brief.assertions?.length) && !(brief.open_questions?.length) && !(brief.appointment_needs?.length) && !(brief.contradictions?.length) && !(brief.documents?.length) && !(brief.open_loops?.length) && !(brief.prior_decisions?.length) && !(brief.decision_outcomes?.length) && !brief.next_appointment && brief.appointments.length === 0
                ? <p className="guided-muted">There is not enough saved care information available to prepare a useful visit summary yet. This is only what we could find in your Care Record. Your family may know or have saved more.</p>
                : <div className="guided-columns">
                    {brief.events.length > 0 && <section><h6>{brief.change_window?.basis === 'since_previous_recorded_appointment' ? 'Changes since the previous recorded visit' : 'Recent changes'}</h6>{brief.change_window?.basis === 'bounded_recent_fallback' && <p className="guided-footnote">There is no earlier appointment date to compare these updates with. We are showing the most recent saved care information instead.</p>}<ul>{brief.events.slice(0, 3).map(item => <li key={item.source_id}><strong>{caregiverSourceText(item.title) || "Care update"}</strong>{item.description && <p>{caregiverSourceText(item.description)}</p>}{item.information_status && item.information_status !== 'caregiver_reported' && <p className="guided-footnote">{item.information_status === 'historical_event' ? 'This earlier report was corrected or withdrawn. It is kept as history, not the current account.' : item.information_status === 'event_correction_pending' ? 'A correction is still being checked. This may not be the latest account.' : item.information_status === 'event_currentness_unknown' ? 'We could not check whether this report is current.' : 'This update has not been reviewed yet. It remains a caregiver report.'} {item.corrections?.[0]?.corrected_text ? 'Updated account: ' + caregiverSourceText(item.corrections[0].corrected_text) : item.pending_corrections?.[0]?.corrected_text ? 'Correction waiting to be checked: ' + caregiverSourceText(item.pending_corrections[0].corrected_text) : ''}</p>}<small>{item.occurred_at ? new Date(item.occurred_at).toLocaleDateString() : "Date not recorded"} · {caregiverStatusLabel(item.status) || "Not recorded"} · {item.recorded_by_role === 'caregiver' ? 'Shared by a caregiver' : 'Who shared this is not recorded'} · {item.evidence_ids?.length ? 'Related note or document available' : 'No related note or document found'}</small></li>)}</ul></section>}
                    {brief.facts.length > 0 && <section><h6>Saved care details</h6><ul>{brief.facts.slice(0, 3).map(item => <li key={item.source_id}><p>{caregiverSourceText(item.value) || "Saved care detail"}</p><small>{caregiverInformationLabel(item.epistemic_status) || "Not recorded"}</small></li>)}</ul></section>}
                    {brief.assertions?.some(item => item.person_voice_context?.source_kind === "direct_expression") ? <section><h6>The person's perspective and wishes</h6><ul>{brief.assertions?.filter(item => item.person_voice_context?.source_kind === "direct_expression").slice(0, 3).map(item => <li key={item.source_id}><strong>{caregiverFieldLabel(item.field) || "Person's perspective"}</strong><p>{caregiverSourceText(item.asserted_value) || "Recorded expression"}</p><small>{personVoiceSourceLabel(item.person_voice_context?.source_kind)} · {personVoiceCommunicationLabel(item.person_voice_context?.communication_method) || "Communication method not recorded"}{item.person_voice_context?.contributor_label ? ` · Contributor: ${caregiverSafeGeneratedText(item.person_voice_context?.contributor_label) || "Not recorded"}` : ""}</small>{item.person_voice_context?.support_used && <small>Support used: {caregiverSafeGeneratedText(item.person_voice_context?.support_used) || "Not recorded"}</small>}<small>{caregiverSafeGeneratedText(item.interpretation_limit) || "This is a caregiver-recorded report, not a verified verbatim statement or confirmed current preference."}</small>{item.person_voice_context?.record_kind === "care_decision_participation" && <div className="guided-footnote"><p>Decision considered: {caregiverSourceText(item.person_voice_context.decision_under_consideration) || "Not recorded"}</p><p>Participation: {(item.person_voice_context.participation || "not recorded").replaceAll("_", " ")} · Outcome: {(item.person_voice_context.outcome || "not recorded").replaceAll("_", " ")}</p>{item.person_voice_context.person_expression && <p>Person's expression (caregiver-recorded): {caregiverSourceText(item.person_voice_context.person_expression)}</p>}<p>Relationship to wishes: {(item.person_voice_context.relationship_to_wishes || "not assessed").replaceAll("_", " ")}</p><p>Silence or no response is not treated as agreement.</p></div>}</li>)}</ul></section> : null}
                    {brief.assertions?.some(item => item.person_voice_context?.source_kind !== "direct_expression") ? <section><h6>Other care reports and observations</h6><ul>{brief.assertions?.filter(item => item.person_voice_context?.source_kind !== "direct_expression").slice(0, 3).map(item => <li key={item.source_id}><strong>{caregiverFieldLabel(item.field) || "Care detail"}</strong><p>{caregiverSourceText(item.asserted_value) || "Saved report"}</p><small>{personVoiceSourceLabel(item.person_voice_context?.source_kind)} · {caregiverSafeGeneratedText(item.source_label) || "Saved care record"} · {caregiverInformationLabel(item.epistemic_state || "reported") || "Caregiver report"}</small>{item.person_voice_context?.contributor_label && <small>Contributor: {caregiverSafeGeneratedText(item.person_voice_context?.contributor_label) || "Not recorded"}</small>}<small>{caregiverSafeGeneratedText(item.interpretation_limit) || "This report may need context or confirmation."}</small>{item.person_voice_context?.record_kind === "care_decision_participation" && <div className="guided-footnote"><p>Decision considered: {caregiverSourceText(item.person_voice_context.decision_under_consideration) || "Not recorded"}</p><p>Participation: {(item.person_voice_context.participation || "not recorded").replaceAll("_", " ")} · Outcome: {(item.person_voice_context.outcome || "not recorded").replaceAll("_", " ")}</p>{item.person_voice_context.person_expression && <p>Person's expression (caregiver-recorded): {caregiverSourceText(item.person_voice_context.person_expression)}</p>}<p>Relationship to wishes: {(item.person_voice_context.relationship_to_wishes || "not assessed").replaceAll("_", " ")}</p><p>Silence or no response is not treated as agreement.</p></div>}</li>)}</ul></section> : null}
                    {brief.open_questions?.length ? <section><h6>Questions still needing an answer</h6><ul>{brief.open_questions.slice(0, 3).map(item => <li key={item.source_id}><strong>{caregiverSafeGeneratedText(item.question) || "Question to check"}</strong><small>{caregiverStatusLabel(item.priority) || "Priority not recorded"}</small></li>)}</ul></section> : null}
                    {brief.contradictions?.length ? <section><h6>Information that needs clarification</h6><ul>{brief.contradictions.slice(0, 2).map(item => <li key={item.source_id}><p>{caregiverSafeGeneratedText(item.description) || "Some reports do not match."}</p><small>{caregiverStatusLabel(item.resolution_status) || "Review needed"}</small></li>)}</ul></section> : null}
                    {brief.appointment_needs?.length ? <section><h6>Appointment details to check</h6><ul>{brief.appointment_needs.slice(0, 3).map(item => <li key={item.source_id}><strong>{caregiverSafeGeneratedText(item.question) || "An appointment detail needs checking"}</strong><small>{item.intended_answerer_label ? caregiverSafeGeneratedText(item.intended_answerer_label) || "Who may know was not recorded" : "Who may know was not recorded"} · {caregiverStatusLabel(item.priority) || "Priority not recorded"}</small><p>{caregiverSafeGeneratedText(item.necessity_rationale) || "This detail may matter for the visit."}</p><small>{caregiverSafeGeneratedText(item.interpretation_limit) || "This is not a booked or confirmed visit."}</small></li>)}</ul></section> : null}
                    {brief.appointment_recorded_events?.length ? <section><h6>Earlier visits and clinic discussions</h6><ul>{brief.appointment_recorded_events.slice(0, 3).map(item => <li key={item.source_id}><strong>{caregiverSourceText(item.title) || "Visit saved by a caregiver"}</strong>{item.description && <p>{caregiverSourceText(item.description)}</p>}<small>{item.occurred_at ? new Date(item.occurred_at).toLocaleString() : "Date not recorded"} · {item.recorded_by_role === 'caregiver' ? 'Added by a caregiver' : 'Who added this is not recorded'} · The clinic has not confirmed this visit</small></li>)}</ul></section> : null}
                    {brief.previous_appointment && <section><h6>Previous visit</h6><strong>{caregiverSourceText(brief.previous_appointment.title) || "Appointment"}</strong><p>{appointmentTimeLabel(brief.previous_appointment.scheduled_at, brief.previous_appointment.scheduled_at_timezone, brief.previous_appointment.scheduled_date)} · {caregiverStatusLabel(brief.previous_appointment.status) || "Not recorded"}</p></section>}
                    {activeAppointment ? <section>
                      <h6>{['cancelled', 'canceled'].includes(activeAppointment.status.toLowerCase()) ? 'Appointment cancelled' : activeAppointment.status === 'overdue' ? 'Appointment date has passed · visit not confirmed' : brief.next_appointment?.source_id === activeAppointment.source_id ? (activeAppointment.scheduled_at || activeAppointment.scheduled_date ? 'Next appointment recorded' : 'Appointment · date not recorded') : 'Selected appointment'}</h6>
                      <strong>{caregiverSourceText(activeAppointment.title) || "Appointment"}</strong>
                      <p>{appointmentTimeLabel(activeAppointment.scheduled_at, activeAppointment.scheduled_at_timezone, activeAppointment.scheduled_date)} · {caregiverStatusLabel(activeAppointment.status) || "Not recorded"}</p>
                      <small>{activeAppointment.booking_status === 'confirmed' ? 'You recorded that the provider confirmed this booking. SolenOS has not independently verified it.' : activeAppointment.booking_status === 'booking_requested' ? 'A booking request is recorded; provider confirmation has not been recorded.' : activeAppointment.booking_status === 'rescheduled' ? 'A replacement date is recorded; confirmation of the new time is still separate.' : activeAppointment.booking_status === 'cancelled' ? 'This booking is recorded as cancelled.' : 'This is saved information only. SolenOS has not booked or confirmed the appointment with the clinic.'}</small>
                      <details className="guided-optional-capture">
                        <summary>Booking status and provider confirmation</summary>
                        <p>Current booking status: {caregiverStatusLabel(activeAppointment.booking_status || 'not_booked') || 'Not Booked'}. This is separate from whether the visit has happened.</p>
                        {!['completed', 'resolved', 'historical', 'cancelled', 'canceled'].includes(activeAppointment.status.toLowerCase()) && (!activeAppointment.booking_status || activeAppointment.booking_status === 'not_booked') && <button type="button" className="guided-secondary" disabled={proposalBusy} onClick={() => void updateAppointmentBookingStatus('booking_requested')}>Record that you requested the appointment</button>}
                        {activeAppointment.booking_status === 'booking_requested' && <p>A booking request is recorded. Wait for the provider to confirm before marking it confirmed.</p>}
                        {activeAppointment.booking_status === 'rescheduled' && <p>The earlier slot is no longer current. Record the provider's confirmation of the replacement date below.</p>}
                        {activeAppointment.booking_status === 'confirmed' && <p>You recorded provider confirmation on this appointment. SolenOS did not independently verify it.</p>}
                        {activeAppointment.booking_status === 'cancelled' && <p>This booking is recorded as cancelled. Start a new booking request if the appointment needs to be arranged again.</p>}
                        {!['completed', 'resolved', 'historical', 'cancelled', 'canceled'].includes(activeAppointment.status.toLowerCase()) && ['not_booked', 'booking_requested', 'rescheduled', undefined].includes(activeAppointment.booking_status) && <>
                          <label className="guided-capture-label">How did the provider confirm?
                            <select value={bookingConfirmationMethod} onChange={event => setBookingConfirmationMethod(event.target.value as typeof bookingConfirmationMethod)}>
                              <option value="phone">Phone call</option><option value="provider_portal">Provider portal</option><option value="provider_email">Email from provider</option><option value="in_person">In person</option><option value="other">Other</option>
                            </select>
                          </label>
                          <label className="guided-capture-label">Confirmed appointment date (if not already recorded)
                            <input type="date" value={bookingConfirmedDate} onChange={event => setBookingConfirmedDate(event.target.value)} />
                          </label>
                          <label className="guided-capture-label">Exact time (optional)
                            <input type="time" value={bookingConfirmedTime} onChange={event => setBookingConfirmedTime(event.target.value)} />
                          </label>
                          {bookingConfirmedTime && <label className="guided-capture-label">Clinic or appointment time zone (IANA)
                            <input type="text" value={appointmentTimezone} onChange={event => setAppointmentTimezone(event.target.value)} placeholder="e.g. America/New_York" autoComplete="off" />
                          </label>}
                          <label className="guided-capture-label">What did the provider confirm?
                            <textarea value={bookingConfirmationNote} onChange={event => setBookingConfirmationNote(event.target.value)} rows={2} placeholder="Briefly record what the provider told you." />
                          </label>
                          <button type="button" className="guided-secondary" disabled={proposalBusy || !bookingConfirmationNote.trim()} onClick={() => void updateAppointmentBookingStatus('confirmed')}>Record provider confirmation</button>
                        </>}
                      </details>
                      {activeAppointment.provider && <small>{caregiverSourceText(activeAppointment.provider)}</small>}
                      {activeAppointment.location && <small>{caregiverSourceText(activeAppointment.location)}</small>}
                      {activeAppointment.booking_contact && <small>Provider contact: {caregiverSourceText(activeAppointment.booking_contact)}</small>}
                      {activeAppointment.booking_instructions && <p>Booking instructions: {caregiverSourceText(activeAppointment.booking_instructions)}</p>}
                      <details className="guided-optional-capture"><summary>Change appointment details (optional)</summary>
                        <p className="guided-footnote">Only change this if you know the clinic or family changed the visit. This updates your Care Record; it does not contact the clinic.</p>
                        {activeAppointment.status === 'overdue' && <button type="button" className="guided-secondary" disabled={proposalBusy} onClick={() => void updateAppointmentLifecycle('completed')}>Confirm the visit occurred</button>}
                        {!['cancelled', 'canceled'].includes(activeAppointment.status.toLowerCase()) && <button type="button" className="guided-secondary" disabled={proposalBusy} onClick={() => void updateAppointmentLifecycle('cancelled')}>Mark as cancelled</button>}
                        <label className="guided-capture-label">New date and time, if known
                          <input type="datetime-local" value={rescheduleDate} onChange={event => { setRescheduleDate(event.target.value); if (event.target.value) setRescheduleDateOnly('') }} />
                        </label>
                        <label className="guided-capture-label">Date only, if the time is not known
                          <input type="date" value={rescheduleDateOnly} onChange={event => { setRescheduleDateOnly(event.target.value); if (event.target.value) setRescheduleDate('') }} />
                        </label>
                        {rescheduleDate && <label className="guided-capture-label">Clinic or appointment time zone (IANA)
                          <input type="text" value={appointmentTimezone} onChange={event => setAppointmentTimezone(event.target.value)} placeholder="e.g. America/New_York" autoComplete="off" />
                          <small>Use the clinic's time zone, not automatically your phone's time zone. Daylight-saving times that are ambiguous will need a different time.</small>
                        </label>}
                        <button type="button" className="guided-secondary" disabled={proposalBusy} onClick={() => void updateAppointmentLifecycle('rescheduled')}>Save the new date</button>
                      </details>
                    </section> : null}
                    {brief.appointments.length > 0 && <section><h6>Appointments in your Care Record</h6><ul>{brief.appointments.slice(0, 5).map(item => <li key={item.source_id}>
                      <strong>{caregiverSourceText(item.title) || "Appointment"}</strong>
                      <small>{appointmentTimeLabel(item.scheduled_at, item.scheduled_at_timezone, item.scheduled_date)} · Visit: {caregiverStatusLabel(item.status) || "Not recorded"} · Booking: {caregiverStatusLabel(item.booking_status || 'not_booked') || "Not Booked"}</small>
                      {item.booking_contact && <small>Provider contact: {caregiverSourceText(item.booking_contact)}</small>}
                      <button type="button" className="guided-secondary" disabled={proposalBusy} onClick={() => { setStage('prepare'); void refreshSavedWorkspace(item.source_id) }}>Manage this appointment</button>
                    </li>)}</ul></section> : null}
                    {brief.open_loops?.length ? <section><h6>Still being followed up</h6><ul>{brief.open_loops.slice(0, 3).map(item => <li key={item.source_id}><strong>{caregiverSourceText(item.title) || "Follow-up"}</strong>{item.description && item.description !== item.title && <p>{caregiverSourceText(item.description)}</p>}<small>{caregiverStatusLabel(item.status) || "Not recorded"}{item.deadline_at ? ` · Due ${new Date(item.deadline_at).toLocaleDateString()}` : ""}{item.owner_label ? ` · ${caregiverSourceText(item.owner_label)}` : ""}{item.appointment_id ? ` · Linked to ${caregiverSourceText(brief.appointments.find(appointment => appointment.source_id === item.appointment_id)?.title) || 'a recorded appointment'}` : ""}</small>
                      {item.task_context?.configured && item.task_context.plan?.expectations?.length ? <div><strong>What needs to be true:</strong>{item.task_context.plan.expectations.map(expectation => <p key={expectation.id}>{caregiverSourceText(expectation.outcome)} · {expectation.status === "satisfied" && item.task_context?.evaluation?.completion_is_proven ? "Evidence currently supports this outcome" : "Still needs to be addressed"}</p>)}{item.task_context.deviations?.slice(0, 2).map((deviation, index) => <p key={index}>{caregiverSafeGeneratedText(deviation.detail)}</p>)}</div> : <p>The intended outcome and success conditions have not yet been defined.</p>}
                    </li>)}</ul></section> : null}
                    {linkedAppointmentDocuments.length ? <section><h6>Documents for this appointment</h6><ul>{linkedAppointmentDocuments.slice(0, 5).map(item => <li key={item.source_id}><strong>{caregiverSourceText(item.filename) || "Care document"}</strong>{item.extracted_text && <p>{caregiverSourceText(item.extracted_text.slice(0, 280))}</p>}<small>{caregiverStatusLabel(item.extraction_status || "available") || "Text read from the document"} · {item.recorded_at ? new Date(item.recorded_at).toLocaleDateString() : "Date not recorded"} · {caregiverSafeGeneratedText(item.interpretation_limit) || "This is from a document and has not been confirmed as a care detail"}</small></li>)}</ul></section> : null}
                    {otherCareDocuments.length ? <section><h6>Other recent care documents</h6><ul>{otherCareDocuments.slice(0, 3).map(item => <li key={item.source_id}><strong>{caregiverSourceText(item.filename) || "Care document"}</strong>{item.extracted_text && <p>{caregiverSourceText(item.extracted_text.slice(0, 280))}</p>}<small>{caregiverStatusLabel(item.extraction_status || "available") || "Text read from the document"} · {item.recorded_at ? new Date(item.recorded_at).toLocaleDateString() : "Date not recorded"} · {caregiverSafeGeneratedText(item.interpretation_limit) || "This is from a document and has not been confirmed as a care detail"}</small>
                      {item.source_evidence_id && appointmentId && <button type="button" className="guided-secondary" disabled={documentBusy || attachedEvidenceIds.includes(item.source_evidence_id)} onClick={() => void linkDocumentToAppointment(item.source_evidence_id!, item.filename || 'Care document')}>{documentBusy ? 'Adding…' : 'Add to this appointment'}</button>}
                    </li>)}</ul></section> : null}
                    {brief.prior_decisions?.length ? <section><h6>Previous care decisions</h6><ul>{brief.prior_decisions.slice(0, 2).map(item => <li key={item.id}><strong>{caregiverSourceText(item.title) || "Decision recorded"}</strong>{item.decision_text && <p>{caregiverSourceText(item.decision_text)}</p>}<small>{caregiverStatusLabel(item.decision_status || "recorded") || "Recorded"}{item.decided_at ? ` · ${new Date(item.decided_at).toLocaleDateString()}` : ""}</small></li>)}</ul></section> : null}
                    {brief.care_intelligence_decisions?.decisions?.length ? (
                      <section>
                        <h6>Care concerns and changes to discuss</h6>
                        {brief.care_intelligence_decisions.source_scan_truncated ? <p>We could not review every saved care record for this summary. The information below may not include everything.</p> : null}
                        <ul>
                          {brief.care_intelligence_decisions.decisions.slice(0, 3).map((item, index) => {
                            const statusLabel = item.urgency === "immediate"
                              ? "Needs immediate attention"
                              : item.urgency === "prompt"
                                ? "Discuss with a healthcare professional"
                                : item.classification === "positive_change"
                                  ? "Positive change noticed"
                                  : item.classification === "clarification_required"
                                    ? "More information is needed"
                                    : item.classification === "conflicting_evidence"
                                      ? "Reports do not agree"
                                      : item.classification === "emerging_pattern"
                                        ? "A possible pattern is emerging"
                                        : "Continue monitoring";
                            return (
                              <li key={item.classification + "-" + index}>
                                <strong>{caregiverSourceText(item.title) || statusLabel}</strong>
                                <small>{statusLabel}</small>
                                <p>{caregiverSourceText(item.finding)}</p>
                                <p>{caregiverSourceText(item.recommended_action)}</p>
                                {item.known_information?.length ? <p>What is known: {item.known_information.slice(0, 2).map(caregiverSourceText).filter(Boolean).join(" ")}</p> : null}
                                {item.missing_information?.length ? <p>Still to understand: {item.missing_information.slice(0, 2).map(caregiverSourceText).filter(Boolean).join(" ")}</p> : null}
                                {item.conflicting_information?.length ? <p>Reports that differ: {item.conflicting_information.slice(0, 2).map(caregiverSourceText).filter(Boolean).join(" ")}</p> : null}
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    ) : brief.care_intelligence_decisions?.status === "unavailable" ? (
                      <section><h6>Care decision review</h6><p>We could not check the latest care decisions for this visit summary. This does not mean there are no concerns.</p></section>
                    ) : null}
                    {brief.decision_outcomes?.length ? <section><h6>What happened after those decisions</h6><ul>{brief.decision_outcomes.slice(0, 2).map(item => <li key={item.id}><p>{caregiverSourceText(item.description) || "An outcome was recorded."}</p><small>{caregiverStatusLabel(item.outcome_status || "recorded") || "Outcome recorded"}{item.observed_at ? ` · ${new Date(item.observed_at).toLocaleDateString()}` : ""}</small></li>)}</ul></section> : null}
                  </div>}
              <details className="appointment-source-review">
                <summary>More about the information in this summary</summary>
                <p className="guided-footnote">This section shows what information was available and what could not be checked. You do not need to manage these details to prepare for a visit.</p>
<div className="guided-columns">
              {(Object.entries(brief.source_completeness ?? {}).some(([, coverage]) => coverage.has_more === true || coverage.retrieval_complete === false) ||
                brief.living_care_record_context == null ||
                brief.living_care_record_context.retrieval_scan_complete !== true ||
                brief.living_care_record_context.retrieval_projection_complete !== true ||
                brief.living_care_record_context.schema_status !== "complete" ||
                (brief.living_care_record_context.missing_required_sources?.length ?? 0) > 0 ||
                (brief.living_care_record_context.missing_optional_sources?.length ?? 0) > 0) && <section className="guided-muted guided-full-span" role="status">
                <h5>Some care information is missing from this summary</h5>
                <p>This appointment summary shows only some saved care information. Open your full Care Record if you need more information before the visit.</p>
                {brief.living_care_record_context == null && <p>We couldn’t check whether this summary includes everything you’ve saved. Open your Care Record to see more.</p>}
                {brief.living_care_record_context?.schema_status === "failed" && <p>We could not check the full Care Record just now. Refresh or open the Care Record before relying on this visit summary.</p>}
                {brief.living_care_record_context?.missing_required_sources?.length ? <p>Information we couldn’t load: {brief.living_care_record_context.missing_required_sources.map(source => caregiverInformationAreaLabel(source) || "Other care information").join(", ")}.</p> : null}
                {brief.living_care_record_context?.missing_optional_sources?.length ? <p>Some other saved care information is not available in this view.</p> : null}
                <ul>{Object.entries(brief.source_completeness ?? {}).filter(([, coverage]) => coverage.has_more === true || coverage.retrieval_complete === false).map(([source, coverage]) => <li key={source}>{caregiverInformationAreaLabel(source) || "Other care information"}: {coverage.returned_count} {coverage.returned_count === 1 ? "detail" : "details"} shown{coverage.has_more ? "; more saved details are available" : ""}</li>)}</ul>
                {Object.entries(brief.living_care_record_context?.sources ?? {}).filter(([, source]) => source.has_more === true || source.candidate_scan_complete === false).length > 0 && <ul>{Object.entries(brief.living_care_record_context?.sources ?? {}).filter(([, source]) => source.has_more === true || source.candidate_scan_complete === false).map(([source, coverage]) => <li key={source}>{caregiverInformationAreaLabel(source) || "Other care information"}: {coverage.returned_count ?? 0} {coverage.returned_count === 1 ? "detail" : "details"} shown{coverage.has_more ? "; more saved information remains" : ""}</li>)}</ul>}
              </section>}
              {brief.source_completeness?.open_questions?.display_limited && <p className="guided-muted guided-full-span">There may be more questions in your Care Record. This view shows the most important ones first.</p>}
              <section><h5>Recent care history</h5>{brief.events.length ? <ul>{brief.events.slice(0, 6).map(item => <li key={item.source_id}><strong>{caregiverSourceText(item.title) || 'Care update'}</strong>{item.description && <p>{caregiverSourceText(item.description) || 'No further details are available.'}</p>}{item.information_status && item.information_status !== 'caregiver_reported' && <p className="guided-footnote">{item.information_status === 'historical_event' ? 'This earlier report was corrected or withdrawn. It is kept as history, not the current account.' : item.information_status === 'event_correction_pending' ? 'A correction is still being checked. This may not be the latest account.' : item.information_status === 'event_currentness_unknown' ? 'We could not check whether this report is current.' : 'This update has not been reviewed yet. It remains a caregiver report.'} {item.corrections?.[0]?.corrected_text ? 'Updated account: ' + caregiverSourceText(item.corrections[0].corrected_text) : item.pending_corrections?.[0]?.corrected_text ? 'Correction waiting to be checked: ' + caregiverSourceText(item.pending_corrections[0].corrected_text) : ''}</p>}<small>{item.occurred_at ? new Date(item.occurred_at).toLocaleDateString() : 'Date not recorded'} · {caregiverStatusLabel(item.status) || "Not recorded"}</small></li>)}</ul> : <p className="guided-muted">No recent care updates are available for this summary.</p>}</section>
              <section><h5>Saved care details</h5>{brief.facts.length ? <ul>{brief.facts.slice(0, 6).map(item => <li key={item.source_id}><strong>Care information</strong><p>{caregiverSourceText(item.value) || 'No detail recorded'}</p><small>{caregiverInformationLabel(item.epistemic_status) || 'Not recorded'}</small></li>)}</ul> : <p className="guided-muted">No saved care details are available for this summary.</p>}{brief.source_coverage.medications_and_allergies === "unavailable" && <p className="guided-muted">A separate medication and allergy list is not available. Only details recorded in the care information above are shown.</p>}</section>
            </div>
            <section className="guided-assertions">
              <h5>The person's perspective and wishes</h5>
              {brief.assertions?.filter(item => item.person_voice_context?.source_kind === "direct_expression").length ? <ul>{brief.assertions?.filter(item => item.person_voice_context?.source_kind === "direct_expression").slice(0, 10).map(item => <li key={item.source_id}>
                <strong>{caregiverFieldLabel(item.field) || "Person's perspective"}</strong>
                <p>{caregiverSourceText(item.asserted_value) || "Recorded expression"}</p>
                <small>{personVoiceSourceLabel(item.person_voice_context?.source_kind)} · {personVoiceCommunicationLabel(item.person_voice_context?.communication_method) || "Communication method not recorded"} · {caregiverInformationLabel(item.epistemic_state || "reported") || "Caregiver report"} · {item.observed_at ? new Date(item.observed_at).toLocaleString() : caregiverSourceText(item.event_time_text) || "Event time not recorded"}</small>
                {item.person_voice_context?.contributor_label && <small>Contributor: {caregiverSafeGeneratedText(item.person_voice_context?.contributor_label) || "Not recorded"}</small>}
                {item.person_voice_context?.support_used && <small>Support used: {caregiverSafeGeneratedText(item.person_voice_context?.support_used) || "Not recorded"}</small>}
                <small>{caregiverSafeGeneratedText(item.interpretation_limit) || "This is a caregiver-recorded report, not a verified verbatim statement or confirmed current preference."}</small>
              </li>)}</ul> : <p className="guided-muted">No direct expression is included in this visit summary. This does not mean the person has no wishes or preferences recorded elsewhere.</p>}
              {brief.source_completeness?.person_voice?.status === "failed" && <p className="guided-muted">The person's perspective could not be fully retrieved for this summary. Check the full Care Record before treating this as complete.</p>}
              {brief.source_completeness?.person_voice?.has_more && <p className="guided-muted">More person-centred entries are available in the full Care Record. This visit summary includes a limited selection.</p>}
            </section>
            <section className="guided-assertions">
              <h5>What caregivers and others noticed or shared</h5>
              {brief.assertions?.filter(item => item.person_voice_context?.source_kind !== "direct_expression").length ? <ul>{brief.assertions?.filter(item => item.person_voice_context?.source_kind !== "direct_expression").slice(0, 10).map(item => <li key={item.source_id}>
                <strong>{caregiverFieldLabel(item.field) || "Care detail"}</strong>
                <p>{caregiverSourceText(item.asserted_value) || "Saved report"}</p>
                <small>{personVoiceSourceLabel(item.person_voice_context?.source_kind)} · {caregiverSafeGeneratedText(item.source_label) || "Saved care record"} · What we know: {caregiverInformationLabel(item.epistemic_state || "reported") || "Caregiver report"} · Review: {caregiverStatusLabel(item.assertion_status) || "Not recorded"} · {item.observed_at ? new Date(item.observed_at).toLocaleString() : caregiverSourceText(item.event_time_text) || "Event time not recorded"}</small>
                {item.source_text && item.source_text !== item.asserted_value && <p>{caregiverSourceText(item.source_text.slice(0, 280)) || "The original wording is available in the saved note or document."}</p>}
                {item.person_voice_context?.contributor_label && <small>Contributor: {caregiverSafeGeneratedText(item.person_voice_context?.contributor_label) || "Not recorded"}</small>}
                <small>{caregiverSafeGeneratedText(item.interpretation_limit) || "The available information may not tell the whole story."}{item.evidence_ids.length ? ` · ${item.evidence_ids.length} related ${item.evidence_ids.length === 1 ? "note or document" : "notes or documents"}` : " · No related note or document attached"}</small>
              </li>)}</ul> : <p className="guided-muted">No other caregiver reports or observations are included in this visit summary. This does not mean none exist in the full Care Record.</p>}
            </section>
            <section className="guided-questions"><h5>Questions to ask the healthcare professional</h5>{brief.source_coverage.open_questions === "failed" ? <p className="guided-muted">Questions that still need answers could not be loaded.</p> : brief.open_questions?.filter(item => item.subject_type !== "appointment").length ? <ul>{brief.open_questions.filter(item => item.subject_type !== "appointment").slice(0, 8).map(item => <li key={item.source_id}><strong>{caregiverSafeGeneratedText(item.question) || 'A question needs an answer'}</strong><small>{caregiverSafeGeneratedText(item.intended_answerer_label) || caregiverRoleLabel(item.intended_answerer_role) || "Who may know was not recorded"} · {caregiverStatusLabel(item.priority) || "Priority not recorded"} · {caregiverStatusLabel(item.status) || "Not recorded"}</small>{item.necessity_rationale && <p>{caregiverSafeGeneratedText(item.necessity_rationale) || 'More information may be needed.'}</p>}</li>)}</ul> : <p className="guided-muted">{brief.open_questions ? "No unanswered questions are shown here. This does not mean none exist." : "Questions that still need answers are not available in this summary."}</p>}</section>
            <section className="guided-conflicts"><h5>Concerns and reports that do not match</h5>{brief.source_coverage.contradictions === "failed" ? <p className="guided-muted">Reports that do not match could not be loaded.</p> : brief.contradictions?.length ? <ul>{brief.contradictions.slice(0, 8).map(item => <li key={item.source_id}><strong>Care detail · {caregiverStatusLabel(item.resolution_status) || "Review needed"}</strong><p>{caregiverSafeGeneratedText(item.description) || 'No further details are available.'}</p>{item.unresolved_remainder && <p>{caregiverSafeAssistantText(item.unresolved_remainder) || 'What remains unclear was not recorded.'}</p>}<small>Related details: {item.source_assertion_ids.length} · Notes and documents: {item.evidence_ids.length}</small></li>)}</ul> : <p className="guided-muted">{brief.contradictions ? "No reports that do not match were found in this summary." : "Information about reports that differ is not available in this summary."}</p>}</section>
            <section className="guided-appointments"><h5>Appointments</h5>{brief.appointments.length ? <ul>{brief.appointments.slice(0, 5).map(item => <li key={item.source_id}><strong>{caregiverSourceText(item.title) || "Appointment"}</strong><span>{item.scheduled_at ? new Date(item.scheduled_at).toLocaleString() : item.scheduled_date || 'Date not recorded'} · Visit: {caregiverStatusLabel(item.status) || "Not recorded"} · Booking: {caregiverStatusLabel(item.booking_status || 'not_booked') || "Not Booked"}</span></li>)}</ul> : <p className="guided-muted">No appointment details are listed here yet. This does not mean no appointment exists.</p>}<p className="guided-footnote">SolenOS does not contact providers. A Confirmed booking status means a caregiver recorded that the provider confirmed the appointment.</p></section>
            <section className="guided-lineage" aria-label="Related notes and documents">
              <h5>How these notes and documents are connected</h5>
              {brief.evidence_lineage.groups.length ? <ul>{brief.evidence_lineage.groups.map(group => <li key={group.lineage_id}><strong>{group.source_independence_status === "independence_conflict" ? "Reports about the source disagree — needs checking" : group.source_independence_status === "shared_origin" ? "Same original" : group.source_independence_status === "independent" ? "Reported separately" : group.source_independence_status === "not_assessed" ? "Not checked" : "Not known"}</strong><p>{group.evidence_ids.length} {group.evidence_ids.length === 1 ? "note or document" : "notes or documents"}</p></li>)}</ul> : <p className="guided-muted">We couldn’t confirm whether these reports came from different sources. They may describe the same event.</p>}
              <p className="guided-footnote">Related notes do not prove that a report is true or that it came from a different person.</p>
              {brief.evidence_lineage.scope_truncated && <p className="guided-muted">We couldn’t check all the links between these notes and documents. We can’t tell whether the reports came from different people.</p>}
            </section>
            <section className="guided-freshness" aria-label="How recent this information is">
              <h5>How recent this information is</h5>
              {brief.source_coverage.evidence_freshness_assessments === 'unavailable' && <p className="guided-muted">We couldn’t check how recent this information is right now.</p>}
              {brief.freshness_assessments.length ? <ul>{brief.freshness_assessments.slice(0, 8).map(item => <li key={item.assessment_id}>
                <strong>How recent: {caregiverStatusLabel(item.freshness_status) || 'Not checked'}</strong>
                <p>{caregiverSafeGeneratedText(item.rationale) || 'No further explanation is available.'}</p>
                <small>Date on the information: {item.source_time ? new Date(item.source_time).toLocaleString() : 'Not recorded'} · Checked {item.assessed_at ? new Date(item.assessed_at).toLocaleString() : 'time not recorded'}</small>
                <small>{caregiverSafeGeneratedText(item.interpretation_limit) || 'The available dates may not tell the whole story.'}</small>
              </li>)}</ul> : brief.source_coverage.evidence_freshness_assessments !== 'unavailable' && <p className="guided-muted">We couldn’t check how recent the linked information is. This does not mean it is current.</p>}
              <p className="guided-footnote">{caregiverSafeGeneratedText(brief.freshness_assessment_scope.interpretation_limit) || "The available dates may not tell the whole story."}</p>
            </section>
            <section className="guided-freshness" aria-label="Earlier reviews">
              <h5>What has been reviewed so far</h5>
              {!brief.source_coverage?.evidence_review_records || brief.source_coverage.evidence_review_records === "unavailable" || brief.source_coverage.evidence_review_records === "failed"
                ? <p className="guided-muted">Earlier reviews could not be loaded. This does not mean the notes were reviewed.</p>
                : brief.evidence_review_records?.length
                  ? <ul>{brief.evidence_review_records.slice(0, 8).map(item => <li key={item.review_id}>
                    <strong>Note or document review · {caregiverStatusLabel(item.outcome) || "Not recorded"}</strong>
                    <p>{caregiverSafeGeneratedText(item.rationale) || "No review explanation was recorded."}</p>
                    <small>{caregiverSafeGeneratedText(item.interpretation_limit) || "Reviewing a note or document does not by itself confirm that a care detail is true."}</small>
                  </li>)}</ul>
                  : <p className="guided-muted">No one has reviewed these notes yet. They remain reports, not confirmed facts.</p>}
              {!brief.source_coverage?.evidence_claim_assessments || brief.source_coverage.evidence_claim_assessments === "unavailable" || brief.source_coverage.evidence_claim_assessments === "failed"
                ? <p className="guided-muted">Earlier reviews of these care details could not be loaded.</p>
                : brief.claim_assessments?.length
                  ? <ul>{brief.claim_assessments.slice(0, 8).map(item => <li key={item.assessment_id}>
                    <strong>Care detail · {caregiverStatusLabel(item.status) || "Needs checking"}</strong>
                    <p>{caregiverSafeGeneratedText(item.rationale) || "No review explanation was recorded."}</p>
                    <small>{caregiverSafeGeneratedText(item.interpretation_limit) || "Reviewing a note does not prove that the care detail is true."}</small>
                  </li>)}</ul>
                  : <p className="guided-muted">These saved reports have not been reviewed yet.</p>}
              {!brief.source_coverage?.evidence_completeness_assessments || brief.source_coverage.evidence_completeness_assessments === "unavailable" || brief.source_coverage.evidence_completeness_assessments === "failed"
                ? <p className="guided-muted">SolenOS could not check whether any details are missing.</p>
                : brief.completeness_assessments?.length
                  ? <ul>{brief.completeness_assessments.slice(0, 8).map(item => <li key={item.assessment_id}>
                    <strong>Details in the original information · {caregiverStatusLabel(item.assessment_status) || "Not recorded"}</strong>
                    {item.missing_fields?.length ? <p>Not recorded: {item.missing_fields.map(field => caregiverFieldLabel(field)).filter(Boolean).join(", ") || "Some details"}</p> : null}
                    <p>{caregiverSafeGeneratedText(item.rationale) || "No further explanation is available."}</p>
                    <small>{caregiverSafeGeneratedText(item.interpretation_limit) || "A list of details does not prove that the information is complete enough to guide care."}</small>
                  </li>)}</ul>
                  : <p className="guided-muted">We haven’t checked whether details are missing from the linked notes yet.</p>}
            </section>
              </details>

            <p className="guided-footnote">Prepared {new Date(brief.snapshot_at).toLocaleString()}. Reports, dates and unknown details are kept separate.</p>
            </section>
          </>}

        </div>}

        {stage === 'during' && <div className="guided-panel">
          <div className="guided-panel-heading"><div><h4>Stay with the appointment</h4><p>You do not need to document while speaking with the professional.</p></div><span className="guided-state">Optional</span></div>
          <p className="guided-muted">If it helps, leave yourself one short note. You can leave this empty and return later.</p>
          <label className="guided-capture-label">Anything you want to remember?
            <textarea value={note} onChange={event => setNote(event.target.value)} rows={4} placeholder="Optional note. Your own words are enough." />
          </label>
          <button className="guided-primary" type="button" onClick={() => void saveNote()} disabled={saving}>{saving ? 'Saving…' : 'Save note and continue'}</button>
          <p className="guided-footnote">A saved note is attributed to the caregiver. It is not a verified professional statement and does not change the Care Record.</p>
        </div>}

        {stage === 'after' && <div className="guided-panel">
          <div className="guided-panel-heading"><div><h4>Information recorded after the appointment</h4><p>SolenOS organises what has actually been recorded. You can return later if nothing is available yet.</p></div><span className="guided-state">Review first</span></div>
          {appointmentId && !['completed', 'resolved', 'historical', 'cancelled', 'canceled'].includes((brief?.appointments.find(item => item.source_id === appointmentId)?.status || '').toLowerCase()) && <section className="guided-optional-capture" aria-label="Confirm appointment attendance">
            <p className="guided-footnote">Saving notes does not change the appointment status. If you know the visit took place, confirm that separately.</p>
            <button type="button" className="guided-secondary" disabled={proposalBusy} onClick={() => void updateAppointmentLifecycle('completed')}>Confirm the visit occurred</button>
          </section>}
          <label className="guided-capture-label">Add anything you remember, if you want to
            <textarea value={note} onChange={event => setNote(event.target.value)} rows={4} placeholder="A short note is enough. You can also leave this empty." />
          </label>
          <details className="guided-optional-capture">
            <summary>Add specific details or a document (optional)</summary>
            <p className="guided-footnote">Only add what you know. These notes stay as your reports until you review any suggested changes to your Care Record.</p>
            <label className="guided-capture-label">What the professional said, as you remember it
              <textarea value={professionalStatement} onChange={event => setProfessionalStatement(event.target.value)} rows={3} placeholder="Optional. Keep the wording as close as you can." />
            </label>
            <label className="guided-capture-label">Decisions recorded
              <textarea value={recordedDecisions} onChange={event => setRecordedDecisions(event.target.value)} rows={3} placeholder="Optional. What was agreed, deferred or declined?" />
            </label>
            <label className="guided-capture-label">Instructions or next steps
              <textarea value={recordedInstructions} onChange={event => setRecordedInstructions(event.target.value)} rows={3} placeholder="Optional. Record the instruction as communicated; do not infer missing details." />
            </label>
            <label className="guided-capture-label">Questions still unanswered
              <textarea value={unansweredQuestions} onChange={event => setUnansweredQuestions(event.target.value)} rows={3} placeholder="Optional. What still needs clarification?" />
            </label>
            <label className="guided-capture-label">Follow-ups that should remain open (one per line)
              <textarea value={followUps} onChange={event => setFollowUps(event.target.value)} rows={3} placeholder="Optional. For example: Ask the clinic when the test result will be available." />
              <small>Leave this empty if no follow-up is needed. Removing a previously saved follow-up cancels its tracking; it does not mark it completed. Unassigned work stays unassigned.</small>
            </label>
            <details className="guided-optional-capture">
              <summary>Track a test, result, referral or hospital stay (optional)</summary>
              <p className="guided-footnote">Record only what you were told or what appears in a document. A result being available does not mean it has been reviewed. A reported completed step is not independently confirmed.</p>
              <label className="guided-capture-label">What kind of healthcare interaction was this?
                <select value={healthcareType} onChange={event => { setHealthcareInteractionEnabled(true); setHealthcareType(event.target.value) }}>
                  <option value="consultation">Consultation</option>
                  <option value="specialist_visit">Specialist visit</option>
                  <option value="emergency_visit">Emergency visit</option>
                  <option value="hospital_admission">Hospital admission</option>
                  <option value="hospital_discharge">Hospital discharge</option>
                  <option value="referral">Referral</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label className="guided-capture-label">Healthcare professional or provider (optional)
                <input value={healthcareProvider} onChange={event => { setHealthcareInteractionEnabled(true); setHealthcareProvider(event.target.value) }} placeholder="Name or clinic, if known" />
              </label>
              <label className="guided-capture-label">Hospital or facility (optional)
                <input value={healthcareFacility} onChange={event => { setHealthcareInteractionEnabled(true); setHealthcareFacility(event.target.value) }} placeholder="Facility name, if known" />
              </label>
              <label className="guided-capture-label">When did this happen? (optional)
                <input type="datetime-local" value={healthcareOccurredAt} onChange={event => { setHealthcareInteractionEnabled(true); setHealthcareOccurredAt(event.target.value) }} />
              </label>
              <label className="guided-capture-label">Short summary (optional)
                <textarea value={healthcareSummary} onChange={event => { setHealthcareInteractionEnabled(true); setHealthcareSummary(event.target.value) }} rows={2} placeholder="What happened, in your own words?" />
              </label>
              {(healthcareType === 'hospital_admission' || healthcareType === 'hospital_discharge') && <section className="guided-optional-capture" aria-label="Hospital stay details">
                <h5>Hospital stay</h5>
                <label className="guided-capture-label">Reason for admission (optional)
                  <textarea rows={2} value={admissionReason} onChange={event => { setHealthcareInteractionEnabled(true); setAdmissionReason(event.target.value) }} placeholder="What reason was given for the admission?" />
                </label>
                <label className="guided-capture-label">Date and time admitted (optional)
                  <input type="datetime-local" value={admittedAt} onChange={event => { setHealthcareInteractionEnabled(true); setAdmittedAt(event.target.value) }} />
                </label>
                <label className="guided-capture-label">Date and time discharged (optional)
                  <input type="datetime-local" value={dischargedAt} onChange={event => { setHealthcareInteractionEnabled(true); setDischargedAt(event.target.value) }} />
                </label>
                <label className="guided-capture-label">Where was the person discharged to? (optional)
                  <input value={dischargeDestination} onChange={event => { setHealthcareInteractionEnabled(true); setDischargeDestination(event.target.value) }} placeholder="Home, rehabilitation facility, another hospital…" />
                </label>
              </section>}

              <section className="guided-optional-capture" aria-label="Investigations and results">
                <h5>Tests and results</h5>
                {investigations.map((item, index) => <div className="guided-optional-capture" key={item.id}>
                  {renderHealthcareEvidencePicker(item.evidence_ids, evidence_ids => { setHealthcareInteractionEnabled(true); setInvestigations (current => current.map((entry, i) => i === index ? { ...entry, evidence_ids } : entry)) })}

                  <label className="guided-capture-label">Test or investigation
                    <input value={item.name} onChange={event => { setHealthcareInteractionEnabled(true); setInvestigations(current => current.map((entry, i) => i === index ? { ...entry, name: event.target.value } : entry)) }} placeholder="For example, blood test or scan" />
                  </label>
                  <label className="guided-capture-label">Status
                    <select value={item.status} onChange={event => { setHealthcareInteractionEnabled(true); setInvestigations(current => current.map((entry, i) => i === index ? { ...entry, status: event.target.value } : entry)) }}>
                      <option value="recommended">Recommended</option>
                      <option value="ordered">Ordered</option>
                      <option value="scheduled">Scheduled</option>
                      <option value="collected">Sample collected</option>
                      <option value="pending">Waiting for result</option>
                      <option value="result_available">Result available</option>
                      <option value="reviewed">Result reported as reviewed</option>
                      <option value="action_documented">Next action reported as documented</option>
                      <option value="cancelled">Cancelled</option>
                      <option value="unknown">Not sure</option>
                    </select>
                  </label>
                  <label className="guided-capture-label">When was it ordered? (optional)
                    <input type="datetime-local" value={item.ordered_at || ''} onChange={event => { setHealthcareInteractionEnabled(true); setInvestigations(current => current.map((entry, i) => i === index ? { ...entry, ordered_at: event.target.value } : entry)) }} />
                  </label>
                  <label className="guided-capture-label">When was the sample or scan completed? (optional)
                    <input type="datetime-local" value={item.collected_at || ''} onChange={event => { setHealthcareInteractionEnabled(true); setInvestigations(current => current.map((entry, i) => i === index ? { ...entry, collected_at: event.target.value } : entry)) }} />
                  </label>
                  <label className="guided-capture-label">When did the result become available? (optional)
                    <input type="datetime-local" value={item.result_received_at || ''} onChange={event => { setHealthcareInteractionEnabled(true); setInvestigations(current => current.map((entry, i) => i === index ? { ...entry, result_received_at: event.target.value } : entry)) }} />
                  </label>
                  <label className="guided-capture-label">When was the result reported as reviewed? (optional)
                    <input type="datetime-local" value={item.reviewed_at || ''} onChange={event => { setHealthcareInteractionEnabled(true); setInvestigations(current => current.map((entry, i) => i === index ? { ...entry, reviewed_at: event.target.value } : entry)) }} />
                  </label>
                  <label className="guided-capture-label">What does the result say? (optional)
                    <textarea rows={2} value={item.result_summary || ''} onChange={event => { setHealthcareInteractionEnabled(true); setInvestigations(current => current.map((entry, i) => i === index ? { ...entry, result_summary: event.target.value } : entry)) }} placeholder="Only record what the report or professional said." />
                  </label>
                  <label className="guided-capture-label">Next step, if one was given (optional)
                    <input value={item.next_action || ''} onChange={event => { setHealthcareInteractionEnabled(true); setInvestigations(current => current.map((entry, i) => i === index ? { ...entry, next_action: event.target.value } : entry)) }} placeholder="What still needs to happen?" />
                  </label>
                  <label className="guided-capture-label">Who is expected to take the next step? (optional)
                    <input value={item.owner || ''} onChange={event => { setHealthcareInteractionEnabled(true); setInvestigations(current => current.map((entry, i) => i === index ? { ...entry, owner: event.target.value } : entry)) }} placeholder="Clinic, specialist, caregiver…" />
                  </label>
                  <label className="guided-capture-label">Target date (optional)
                    <input type="date" value={item.due_at || ''} onChange={event => { setHealthcareInteractionEnabled(true); setInvestigations(current => current.map((entry, i) => i === index ? { ...entry, due_at: event.target.value } : entry)) }} />
                  </label>
                  <button type="button" className="guided-secondary" onClick={() => { setHealthcareInteractionEnabled(true); setInvestigations(current => current.filter((_, i) => i !== index)) }}>Remove this test</button>
                </div>)}
                <button type="button" className="guided-secondary" onClick={() => { setHealthcareInteractionEnabled(true); setInvestigations(current => [...current, { id: newHealthcareItemId('investigation'), name: '', status: 'unknown' }]) }}>Add a test or investigation</button>
              </section>

              <section className="guided-optional-capture" aria-label="Referrals">
                <h5>Referrals</h5>
                {referrals.map((item, index) => <div className="guided-optional-capture" key={item.id}>
                  {renderHealthcareEvidencePicker(item.evidence_ids, evidence_ids => { setHealthcareInteractionEnabled(true); setReferrals (current => current.map((entry, i) => i === index ? { ...entry, evidence_ids } : entry)) })}

                  <label className="guided-capture-label">Specialist or service
                    <input value={item.specialty_or_provider} onChange={event => { setHealthcareInteractionEnabled(true); setReferrals(current => current.map((entry, i) => i === index ? { ...entry, specialty_or_provider: event.target.value } : entry)) }} placeholder="For example, memory clinic" />
                  </label>
                  <label className="guided-capture-label">Status
                    <select value={item.status} onChange={event => { setHealthcareInteractionEnabled(true); setReferrals(current => current.map((entry, i) => i === index ? { ...entry, status: event.target.value } : entry)) }}>
                      <option value="recommended">Recommended</option>
                      <option value="issued">Referral issued</option>
                      <option value="sent">Sent to provider</option>
                      <option value="receipt_confirmed">Receipt confirmed</option>
                      <option value="scheduled">Appointment scheduled</option>
                      <option value="completed">Reported completed</option>
                      <option value="declined">Declined</option>
                      <option value="cancelled">Cancelled</option>
                      <option value="unknown">Not sure</option>
                    </select>
                  </label>
                  <label className="guided-capture-label">When was the referral issued? (optional)
                    <input type="datetime-local" value={item.issued_at || ''} onChange={event => { setHealthcareInteractionEnabled(true); setReferrals(current => current.map((entry, i) => i === index ? { ...entry, issued_at: event.target.value } : entry)) }} />
                  </label>
                  <label className="guided-capture-label">When was it sent to the receiving provider? (optional)
                    <input type="datetime-local" value={item.sent_at || ''} onChange={event => { setHealthcareInteractionEnabled(true); setReferrals(current => current.map((entry, i) => i === index ? { ...entry, sent_at: event.target.value } : entry)) }} />
                  </label>
                  <label className="guided-capture-label">When was the referral reported as completed? (optional)
                    <input type="datetime-local" value={item.completed_at || ''} onChange={event => { setHealthcareInteractionEnabled(true); setReferrals(current => current.map((entry, i) => i === index ? { ...entry, completed_at: event.target.value } : entry)) }} />
                  </label>
                  <label className="guided-capture-label">Next step, if one was given (optional)
                    <input value={item.next_action || ''} onChange={event => { setHealthcareInteractionEnabled(true); setReferrals(current => current.map((entry, i) => i === index ? { ...entry, next_action: event.target.value } : entry)) }} placeholder="What still needs to happen?" />
                  </label>
                  <label className="guided-capture-label">Who is expected to take the next step? (optional)
                    <input value={item.owner || ''} onChange={event => { setHealthcareInteractionEnabled(true); setReferrals(current => current.map((entry, i) => i === index ? { ...entry, owner: event.target.value } : entry)) }} placeholder="Clinic, specialist, caregiver…" />
                  </label>
                  <label className="guided-capture-label">Target date (optional)
                    <input type="date" value={item.due_at || ''} onChange={event => { setHealthcareInteractionEnabled(true); setReferrals(current => current.map((entry, i) => i === index ? { ...entry, due_at: event.target.value } : entry)) }} />
                  </label>
                  <button type="button" className="guided-secondary" onClick={() => { setHealthcareInteractionEnabled(true); setReferrals(current => current.filter((_, i) => i !== index)) }}>Remove this referral</button>
                </div>)}
                <button type="button" className="guided-secondary" onClick={() => { setHealthcareInteractionEnabled(true); setReferrals(current => [...current, { id: newHealthcareItemId('referral'), specialty_or_provider: '', status: 'unknown' }]) }}>Add a referral</button>
              </section>


              <section className="guided-optional-capture" aria-label="Questions that still need an answer">
                <h5>Questions that still need an answer</h5>
                {healthcareQuestions.map((item, index) => <div className="guided-optional-capture" key={item.id}>
                  {renderHealthcareEvidencePicker(item.evidence_ids, evidence_ids => { setHealthcareInteractionEnabled(true); setHealthcareQuestions (current => current.map((entry, i) => i === index ? { ...entry, evidence_ids } : entry)) })}

                  <label className="guided-capture-label">Question
                    <textarea rows={2} value={item.question} onChange={event => { setHealthcareInteractionEnabled(true); setHealthcareQuestions(current => current.map((entry, i) => i === index ? { ...entry, question: event.target.value } : entry)) }} placeholder="What did the family still need to ask?" />
                  </label>
                  <label className="guided-capture-label">Status
                    <select value={item.status} onChange={event => { setHealthcareInteractionEnabled(true); setHealthcareQuestions(current => current.map((entry, i) => i === index ? { ...entry, status: event.target.value } : entry)) }}>
                      <option value="open">Still needs an answer</option>
                      <option value="awaiting_response">Waiting for a response</option>
                      <option value="answered">Answer reported</option>
                      <option value="unable_to_confirm">Could not confirm</option>
                      <option value="withdrawn">No longer relevant</option>
                      <option value="unknown">Not sure</option>
                    </select>
                  </label>
                  <label className="guided-capture-label">Who is responsible for following this up? (optional)
                    <input value={item.owner || ''} onChange={event => { setHealthcareInteractionEnabled(true); setHealthcareQuestions(current => current.map((entry, i) => i === index ? { ...entry, owner: event.target.value } : entry)) }} placeholder="Family caregiver, clinic coordinator…" />
                  </label>
                  <label className="guided-capture-label">Who may be able to answer? (optional)
                    <input value={item.intended_answerer_label || ''} onChange={event => { setHealthcareInteractionEnabled(true); setHealthcareQuestions(current => current.map((entry, i) => i === index ? { ...entry, intended_answerer_label: event.target.value } : entry)) }} placeholder="Clinic, professional or family member" />
                  </label>
                  <label className="guided-capture-label">Next step, if known (optional)
                    <input value={item.next_action || ''} onChange={event => { setHealthcareInteractionEnabled(true); setHealthcareQuestions(current => current.map((entry, i) => i === index ? { ...entry, next_action: event.target.value } : entry)) }} placeholder="What should happen next?" />
                  </label>
                  <label className="guided-capture-label">Target date (optional)
                    <input type="date" value={item.due_at || ''} onChange={event => { setHealthcareInteractionEnabled(true); setHealthcareQuestions(current => current.map((entry, i) => i === index ? { ...entry, due_at: event.target.value } : entry)) }} />
                  </label>
                  <button type="button" className="guided-secondary" onClick={() => { setHealthcareInteractionEnabled(true); setHealthcareQuestions(current => current.filter((_, i) => i !== index)) }}>Remove question</button>
                </div>)}
                <button type="button" className="guided-secondary" onClick={() => { setHealthcareInteractionEnabled(true); setHealthcareQuestions(current => [...current, { id: newHealthcareItemId('question'), question: '', status: 'open' }]) }}>Add an unanswered question</button>
              </section>
              <section className="guided-optional-capture" aria-label="Clinical recommendations">
                <h5>Recommendations and discharge instructions</h5>
                {recommendations.map((item, index) => <div className="guided-optional-capture" key={item.id}>
                  {renderHealthcareEvidencePicker(item.evidence_ids, evidence_ids => { setHealthcareInteractionEnabled(true); setRecommendations (current => current.map((entry, i) => i === index ? { ...entry, evidence_ids } : entry)) })}

                  <label className="guided-capture-label">Recommendation (optional)
                    <textarea rows={2} value={item.text} onChange={event => { setHealthcareInteractionEnabled(true); setRecommendations(current => current.map((entry, i) => i === index ? { ...entry, text: event.target.value } : entry)) }} placeholder="What was recommended?" />
                  </label>
                  <label><input type="checkbox" checked={item.follow_up_required === true} onChange={event => { setHealthcareInteractionEnabled(true); setRecommendations(current => current.map((entry, i) => i === index ? { ...entry, follow_up_required: event.target.checked } : entry)) }} /> A follow-up step is required</label>
                  <label className="guided-capture-label">Caregiver response (optional)
                    <select value={item.status || 'unknown'} onChange={event => { setHealthcareInteractionEnabled(true); setRecommendations(current => current.map((entry, i) => i === index ? { ...entry, status: event.target.value } : entry)) }}>
                      <option value="reported">Recorded, not yet decided</option>
                      <option value="accepted">Caregiver reports accepting</option>
                      <option value="declined">Caregiver reports declining</option>
                      <option value="unclear">Not clear yet</option>
                      <option value="unknown">Not known</option>
                    </select>
                  </label>
                  <label className="guided-capture-label">Specific next action (optional)
                    <input value={item.next_action || ''} onChange={event => { setHealthcareInteractionEnabled(true); setRecommendations(current => current.map((entry, i) => i === index ? { ...entry, next_action: event.target.value } : entry)) }} placeholder="What needs to happen?" />
                  </label>
                  <label className="guided-capture-label">Who is responsible for the next step? (optional)
                    <input value={item.owner || ''} onChange={event => { setHealthcareInteractionEnabled(true); setRecommendations(current => current.map((entry, i) => i === index ? { ...entry, owner: event.target.value } : entry)) }} placeholder="Clinic, professional, family caregiver…" />
                  </label>
                  <label className="guided-capture-label">Target date (optional)
                    <input type="date" value={item.due_at || ''} onChange={event => { setHealthcareInteractionEnabled(true); setRecommendations(current => current.map((entry, i) => i === index ? { ...entry, due_at: event.target.value } : entry)) }} />
                  </label>
                  <button type="button" className="guided-secondary" onClick={() => { setHealthcareInteractionEnabled(true); setRecommendations(current => current.filter((_, i) => i !== index)) }}>Remove recommendation</button>
                </div>)}
                <button type="button" className="guided-secondary" onClick={() => { setHealthcareInteractionEnabled(true); setRecommendations(current => [...current, { id: newHealthcareItemId('recommendation'), text: '', status: 'reported', follow_up_required: false }]) }}>Add a recommendation</button>

                {dischargeInstructions.map((item, index) => <div className="guided-optional-capture" key={item.id}>
                  {renderHealthcareEvidencePicker(item.evidence_ids, evidence_ids => { setHealthcareInteractionEnabled(true); setDischargeInstructions (current => current.map((entry, i) => i === index ? { ...entry, evidence_ids } : entry)) })}

                  <label className="guided-capture-label">Discharge instruction (optional)
                    <textarea rows={2} value={item.text} onChange={event => { setHealthcareInteractionEnabled(true); setDischargeInstructions(current => current.map((entry, i) => i === index ? { ...entry, text: event.target.value } : entry)) }} placeholder="What was written or said at discharge?" />
                  </label>
                  <label><input type="checkbox" checked={item.follow_up_required === true} onChange={event => { setHealthcareInteractionEnabled(true); setDischargeInstructions(current => current.map((entry, i) => i === index ? { ...entry, follow_up_required: event.target.checked } : entry)) }} /> A follow-up step is required</label>
                  <label className="guided-capture-label">Specific next action (optional)
                    <input value={item.next_action || ''} onChange={event => { setHealthcareInteractionEnabled(true); setDischargeInstructions(current => current.map((entry, i) => i === index ? { ...entry, next_action: event.target.value } : entry)) }} placeholder="What needs to happen?" />
                  </label>
                  <label className="guided-capture-label">Who is responsible for the next step? (optional)
                    <input value={item.owner || ''} onChange={event => { setHealthcareInteractionEnabled(true); setDischargeInstructions(current => current.map((entry, i) => i === index ? { ...entry, owner: event.target.value } : entry)) }} placeholder="Clinic, professional, family caregiver…" />
                  </label>
                  <label className="guided-capture-label">Target date (optional)
                    <input type="date" value={item.due_at || ''} onChange={event => { setHealthcareInteractionEnabled(true); setDischargeInstructions(current => current.map((entry, i) => i === index ? { ...entry, due_at: event.target.value } : entry)) }} />
                  </label>
                  <button type="button" className="guided-secondary" onClick={() => { setHealthcareInteractionEnabled(true); setDischargeInstructions(current => current.filter((_, i) => i !== index)) }}>Remove instruction</button>
                </div>)}
                <button type="button" className="guided-secondary" onClick={() => { setHealthcareInteractionEnabled(true); setDischargeInstructions(current => [...current, { id: newHealthcareItemId('discharge-instruction'), text: '', follow_up_required: false }]) }}>Add a discharge instruction</button>
              </section>
            </details>
            <label className="guided-capture-label">Upload a document to this appointment
              <input type="file" accept=".pdf,.txt,.md,.csv,.json,.xml,.yaml,.yml,.log,image/*" disabled={documentBusy || !appointmentId || brief?.source_coverage?.documents === 'restricted'} onChange={async event => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                if (!file) return
                setDocumentBusy(true)
                setDocumentMessage('')
                let uploadedEvidenceId = ''
                try {
                  const saved = await extractAttachedDocument(file, 'upload')
                  if (saved.status !== 'saved' || !saved.evidenceId) throw new Error(saved.errorNote || 'We couldn’t confirm that the original document was saved.')
                  uploadedEvidenceId = saved.evidenceId
                  setPendingDocumentEvidenceId(saved.evidenceId)
                  setPendingDocumentName(file.name)
                  setMessage('Document uploaded. Linking it to the appointment…')
                  await linkDocumentToAppointment(saved.evidenceId, file.name)
                } catch (cause) {
                  setDocumentMessage(uploadedEvidenceId
                    ? 'The original document is saved in Documents, but its appointment link could not be saved. Retry linking it below; do not upload it again.'
                    : 'The document could not be saved. Try again when the connection is available.')
                } finally {
                  setDocumentBusy(false)
                }
              }} />
            </label>
            {brief?.source_coverage?.documents === 'restricted' && <p className="guided-muted" role="status">Document access is restricted for this caregiver. We can’t show the document or its details here.</p>}
            {documentBusy && <p className="guided-muted" role="status">Saving the original document…</p>}
            {documentMessage && <p className="guided-muted" role="status">{documentMessage}</p>}
            {pendingDocumentEvidenceId && <div className="guided-actions"><span className="guided-muted">Saved file: {caregiverSourceText(pendingDocumentName) || 'Document'}</span><button type="button" className="guided-secondary" disabled={documentBusy} onClick={() => void retryDocumentLink()}>Try adding the saved document again</button></div>}
            {attachedEvidenceIds.length > 0 && <p className="guided-footnote">{attachedEvidenceIds.length} document {attachedEvidenceIds.length === 1 ? 'is' : 'items are'} linked to this appointment.</p>}
          </details>
          {record?.source_freshness?.status === 'stale' && <p className="guided-muted" role="status" aria-live="polite">These notes are from before a later change to the Care Record. A change to the Care Record or linked appointment may affect these notes. Keep them as history and review the newer information before relying on them.</p>}
          {record?.source_freshness?.status === 'unknown' && <p className="guided-muted" role="status" aria-live="polite">We could not confirm whether these notes still reflect the latest information. Treat them as history until you review the current Care Record.</p>}
          <div className="guided-actions">
            <button className="guided-primary" type="button" onClick={() => void saveNote()} disabled={saving}>{saving ? 'Saving…' : 'Save what I remember'}</button>
            <button className="guided-secondary" type="button" onClick={() => record && void refreshOutcome(record.id)} disabled={!record}>Refresh appointment information</button>
          </div>
          {outcome?.status === 'ready_for_review' && <div className="guided-outcome" aria-live="polite">
            <h5>Information to check</h5>
            {Object.entries(outcome.sections).filter(([, items]) => items.length).map(([key, items]) => <section key={key}><h6>Appointment details</h6>{items.map((item, index) => <p key={key + index}>{caregiverSourceText(item.text) || "Saved appointment information"}<small>{caregiverInformationLabel(item.epistemic_status) || 'Recorded information'} · {item.source_type === 'document' ? 'Document' : item.source_type === 'professional' ? 'Care professional' : 'Caregiver report'}</small></p>)}</section>)}
            {outcome.healthcare_interaction && <section className="guided-healthcare-outcome" aria-label="Recorded healthcare interaction">
              <h6>Healthcare interaction</h6>
              <p>{caregiverStatusLabel(outcome.healthcare_interaction.type) || 'Healthcare visit'}{outcome.healthcare_interaction.occurred_at ? ' · ' + new Date(outcome.healthcare_interaction.occurred_at).toLocaleString() : ''}</p>
              {outcome.healthcare_interaction.provider && <p>Provider: {caregiverSourceText(outcome.healthcare_interaction.provider) || 'Provider recorded'}</p>}
              {outcome.healthcare_interaction.facility && <p>Facility: {caregiverSourceText(outcome.healthcare_interaction.facility) || 'Facility recorded'}</p>}
              {outcome.healthcare_interaction.summary && <p>{caregiverSourceText(outcome.healthcare_interaction.summary) || 'Caregiver summary recorded'}</p>}
              {(outcome.healthcare_interaction.admission_reason || outcome.healthcare_interaction.admitted_at || outcome.healthcare_interaction.discharged_at || outcome.healthcare_interaction.discharge_destination) && <section>
                <strong>Hospital stay details</strong>
                {outcome.healthcare_interaction.admission_reason && <p>Reason for admission: {caregiverSourceText(outcome.healthcare_interaction.admission_reason) || 'Reason recorded'}</p>}
                {outcome.healthcare_interaction.admitted_at && <p>Admitted: {new Date(outcome.healthcare_interaction.admitted_at).toLocaleString()}</p>}
                {outcome.healthcare_interaction.discharged_at && <p>Discharged: {new Date(outcome.healthcare_interaction.discharged_at).toLocaleString()}</p>}
                {outcome.healthcare_interaction.discharge_destination && <p>Discharged to: {caregiverSourceText(outcome.healthcare_interaction.discharge_destination) || 'Destination recorded'}</p>}
              </section>}
              {outcome.healthcare_interaction.investigations?.map((item, index) => <p key={'investigation:' + index}><strong>{caregiverSourceText(item.name) || 'Investigation'}</strong> · {caregiverStatusLabel(item.status) || 'Status not recorded'}{item.result_summary ? ' · ' + (caregiverSourceText(item.result_summary) || 'Result summary recorded') : ''}<small>{item.ordered_at ? 'Ordered: ' + new Date(item.ordered_at).toLocaleString() + ' · ' : ''}{item.collected_at ? 'Collected: ' + new Date(item.collected_at).toLocaleString() + ' · ' : ''}{item.result_received_at ? 'Result available: ' + new Date(item.result_received_at).toLocaleString() + ' · ' : ''}{item.reviewed_at ? 'Reported reviewed: ' + new Date(item.reviewed_at).toLocaleString() : ''}{item.owner ? ' · Owner: ' + (caregiverSourceText(item.owner) || 'Not recorded') : ''}{item.due_at ? ' · Target: ' + new Date(item.due_at).toLocaleDateString() : ''}</small>{item.next_action ? <small>Next step: {caregiverSourceText(item.next_action) || 'Next step recorded'}</small> : null}{healthcareEvidenceSummary(item.evidence_ids) ? <small>{healthcareEvidenceSummary(item.evidence_ids)}</small> : null}</p>)}
              {outcome.healthcare_interaction.referrals?.map((item, index) => <p key={'referral:' + index}><strong>{caregiverSourceText(item.specialty_or_provider) || 'Referral'}</strong> · {caregiverStatusLabel(item.status) || 'Status not recorded'}<small>{item.issued_at ? 'Issued: ' + new Date(item.issued_at).toLocaleString() + ' · ' : ''}{item.sent_at ? 'Sent: ' + new Date(item.sent_at).toLocaleString() + ' · ' : ''}{item.completed_at ? 'Reported completed: ' + new Date(item.completed_at).toLocaleString() : ''}{item.owner ? ' · Owner: ' + (caregiverSourceText(item.owner) || 'Not recorded') : ''}{item.due_at ? ' · Target: ' + new Date(item.due_at).toLocaleDateString() : ''}</small>{item.next_action ? <small>Next step: {caregiverSourceText(item.next_action) || 'Next step recorded'}</small> : null}{healthcareEvidenceSummary(item.evidence_ids) ? <small>{healthcareEvidenceSummary(item.evidence_ids)}</small> : null}</p>)}
              {outcome.healthcare_interaction.recommendations?.map((item, index) => <p key={'recommendation:' + index}>{caregiverSourceText(item.text) || 'Recommendation recorded'}<small>{caregiverStatusLabel(item.status) || 'Caregiver response not recorded'} · {item.follow_up_required ? 'Follow-up marked as required' : 'No follow-up requirement recorded'}{item.owner ? ' · Owner: ' + (caregiverSourceText(item.owner) || 'Not recorded') : ''}{item.due_at ? ' · Target: ' + new Date(item.due_at).toLocaleDateString() : ''}{item.next_action ? ' · ' + (caregiverSourceText(item.next_action) || 'Next step recorded') : ''}</small>{healthcareEvidenceSummary(item.evidence_ids) ? <small>{healthcareEvidenceSummary(item.evidence_ids)}</small> : null}</p>)}
              {outcome.healthcare_interaction.discharge_instructions?.map((item, index) => <p key={'discharge-instruction:' + index}>{caregiverSourceText(item.text) || 'Discharge instruction recorded'}<small>{item.follow_up_required ? 'Follow-up marked as required' : 'No follow-up requirement recorded'}{item.owner ? ' · Owner: ' + (caregiverSourceText(item.owner) || 'Not recorded') : ''}{item.due_at ? ' · Target: ' + new Date(item.due_at).toLocaleDateString() : ''}{item.next_action ? ' · ' + (caregiverSourceText(item.next_action) || 'Next step recorded') : ''}</small>{healthcareEvidenceSummary(item.evidence_ids) ? <small>{healthcareEvidenceSummary(item.evidence_ids)}</small> : null}</p>)}
              {outcome.healthcare_interaction.questions?.map((item, index) => <p key={'question:' + index}>{caregiverSourceText(item.question) || 'Question recorded'}<small>{caregiverStatusLabel(item.status) || 'Status not recorded'}{item.owner ? ' · Follow-up owner: ' + (caregiverSourceText(item.owner) || 'Not recorded') : ''}{item.intended_answerer_label ? ' · Answerer: ' + (caregiverSourceText(item.intended_answerer_label) || 'Not recorded') : ''}{item.next_action ? ' · ' + (caregiverSourceText(item.next_action) || 'Next step recorded') : ''}</small>{healthcareEvidenceSummary(item.evidence_ids) ? <small>{healthcareEvidenceSummary(item.evidence_ids)}</small> : null}</p>)}
              <p className="guided-footnote">Saved in appointment notes · {caregiverInformationLabel(outcome.healthcare_interaction.epistemic_status) || 'Caregiver report'} · not independently verified</p>
            </section>}
            {outcome.missing_information.length > 0 && <p className="guided-muted">Not recorded: {outcome.missing_information.join(', ')}.</p>}
            <p className="guided-footnote">This is a draft for you to review. It has not been confirmed by a healthcare professional, and your saved care record has not been changed.</p>
            {outcomeProposals.length === 0 && <div className="guided-actions">
              <button className="guided-primary" type="button" onClick={() => void prepareOutcomeReview()} disabled={!record || proposalBusy}>
                {proposalBusy ? 'Preparing…' : 'Try again'}
              </button>
            </div>}
            {outcomeProposals.length > 0 && <div className="guided-proposals">
              <h5>Check these care details</h5>
              <p className="guided-muted">Each item is connected to the appointment information it came from. Accepting adds it as a caregiver report; it does not mean a healthcare professional has confirmed it.</p>
              {outcomeProposals.filter(item => item.proposed_change.source_record_version === record?.version_number).map(item => <article key={item.id} className="guided-proposal">
                <strong>{caregiverSafeAssistantText(item.proposed_change.label) || "Care detail"}</strong>
                <p>{caregiverSafeAssistantText(item.proposed_change.asserted_value) || "The saved wording is available for review."}</p>
                {item.proposed_change.asserted_value !== item.proposed_change.source_quote && <p><small>Original saved wording: {caregiverSourceText(item.proposed_change.source_quote) || "The original wording is saved in your Care Record."}</small></p>}
                <small>{caregiverStatusLabel(item.status) || 'Not recorded'} · Shared by a caregiver · not confirmed by a healthcare professional</small>
                {item.status === 'pending_authorization' && <>
                  <label className="guided-capture-label">
                    <input
                      type="checkbox"
                      checked={understandingConfirmedByProposal[item.id] === true}
                      onChange={event => setUnderstandingConfirmedByProposal(current => ({ ...current, [item.id]: event.target.checked }))}
                    />
                    I reviewed the appointment source wording and understand this is a caregiver report, not a clinically verified finding.
                  </label>
                  <label className="guided-capture-label">Correction, if needed
                    <textarea rows={2} value={correctionDrafts[item.id] || ''} onChange={event => setCorrectionDrafts(current => ({ ...current, [item.id]: event.target.value }))} placeholder="Enter the corrected statement." />
                  </label>
                  <label className="guided-capture-label">Why this correction is needed
                    <textarea rows={2} value={correctionContexts[item.id] || ''} onChange={event => setCorrectionContexts(current => ({ ...current, [item.id]: event.target.value }))} placeholder="Record the caregiver's correction context. The corrected statement must appear here." />
                  </label>
                  <div className="guided-actions">
                    <button className="guided-primary" type="button" disabled={proposalBusy || understandingConfirmedByProposal[item.id] !== true} onClick={() => void reviewOutcomeProposal(item, 'accept')}>Accept as caregiver report</button>
                    <button className="guided-secondary" type="button" disabled={proposalBusy || understandingConfirmedByProposal[item.id] !== true || !(correctionDrafts[item.id] || '').trim() || !(correctionContexts[item.id] || '').includes((correctionDrafts[item.id] || '').trim())} onClick={() => void reviewOutcomeProposal(item, 'correct')}>Save correction</button>
                    <button className="guided-secondary" type="button" disabled={proposalBusy} onClick={() => void reviewOutcomeProposal(item, 'reject')}>Reject suggestion</button>
                  </div>
                </>}
              </article>)}
            </div>}
          </div>}
          {(!outcome || outcome.status === 'no_outcome_information') && <p className="guided-muted">Nothing has been recorded about what happened at the appointment yet. You can return later; SolenOS will not invent what happened.</p>}
          {outcome?.limitations?.map((item, index) => <p className="guided-footnote" key={index}>{item}</p>)}

        </div>}

        <div className="guided-status" role="status" aria-live="polite">{message}{error && <span>{error} <button type="button" className="guided-secondary" onClick={() => setReloadToken(value => value + 1)} disabled={loading}>Try again</button></span>}</div>
        <p className="guided-footnote">You can leave notes empty. SolenOS keeps the appointment information it can find with the rest of your Care Record.</p>
      </>}

    </section>
  )
}
