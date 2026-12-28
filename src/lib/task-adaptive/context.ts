export type TaskAdaptiveContext = {
  quickUpdateMode?: "update" | "photo" | "checkin";
  quickUpdateStructuredMode?: "medicine" | "measurement" | "note";
  evidenceOriginalsOpen?: boolean;
  appointmentStage?: "prepare" | "during" | "after";
  handoffDraftId?: string;
  handoffPreparePurpose?: "family_transition" | "return_to_care" | "professional_appointment" | "hospital_discharge" | "period_summary";
  handoffPrepareAudience?: "family" | "professional";
  handoffPrepareWindowDays?: "7" | "30" | "60" | "90" | "120" | "240" | "365";
  handoffPrepareWindowMode?: "rolling" | "fixed";
  handoffPrepareWindowStart?: string;
  handoffPrepareWindowEnd?: string;
  handoffPrepareAppointmentId?: string;
};

const STORAGE_KEY = "solenos_task_adaptive_context";
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));

export function readTaskAdaptiveContext(): TaskAdaptiveContext {
  if (typeof window === "undefined") return {};
  let raw: string | null = null;
  try { raw = window.sessionStorage.getItem(STORAGE_KEY); } catch { return {}; }
  if (!raw || raw.length > 1200) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const result: TaskAdaptiveContext = {};
    if (parsed.quickUpdateMode === "update" || parsed.quickUpdateMode === "photo" || parsed.quickUpdateMode === "checkin") result.quickUpdateMode = parsed.quickUpdateMode;
    if (parsed.quickUpdateStructuredMode === "medicine" || parsed.quickUpdateStructuredMode === "measurement" || parsed.quickUpdateStructuredMode === "note") result.quickUpdateStructuredMode = parsed.quickUpdateStructuredMode;
    if (typeof parsed.evidenceOriginalsOpen === "boolean") result.evidenceOriginalsOpen = parsed.evidenceOriginalsOpen;
    if (parsed.appointmentStage === "prepare" || parsed.appointmentStage === "during" || parsed.appointmentStage === "after") result.appointmentStage = parsed.appointmentStage;
    if (typeof parsed.handoffDraftId === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(parsed.handoffDraftId)) result.handoffDraftId = parsed.handoffDraftId;
    if (parsed.handoffPreparePurpose === "family_transition" || parsed.handoffPreparePurpose === "return_to_care" || parsed.handoffPreparePurpose === "professional_appointment" || parsed.handoffPreparePurpose === "hospital_discharge" || parsed.handoffPreparePurpose === "period_summary") result.handoffPreparePurpose = parsed.handoffPreparePurpose;
    if (parsed.handoffPrepareAudience === "family" || parsed.handoffPrepareAudience === "professional") result.handoffPrepareAudience = parsed.handoffPrepareAudience;
    if (parsed.handoffPrepareWindowDays === "7" || parsed.handoffPrepareWindowDays === "30" || parsed.handoffPrepareWindowDays === "60" || parsed.handoffPrepareWindowDays === "90" || parsed.handoffPrepareWindowDays === "120" || parsed.handoffPrepareWindowDays === "240" || parsed.handoffPrepareWindowDays === "365") result.handoffPrepareWindowDays = parsed.handoffPrepareWindowDays;
    if (parsed.handoffPrepareWindowMode === "rolling" || parsed.handoffPrepareWindowMode === "fixed") result.handoffPrepareWindowMode = parsed.handoffPrepareWindowMode;
    if (typeof parsed.handoffPrepareWindowStart === "string" && /^\\d{4}-\\d{2}-\\d{2}$/.test(parsed.handoffPrepareWindowStart)) result.handoffPrepareWindowStart = parsed.handoffPrepareWindowStart;
    if (typeof parsed.handoffPrepareWindowEnd === "string" && /^\\d{4}-\\d{2}-\\d{2}$/.test(parsed.handoffPrepareWindowEnd)) result.handoffPrepareWindowEnd = parsed.handoffPrepareWindowEnd;
    if (typeof parsed.handoffPrepareAppointmentId === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(parsed.handoffPrepareAppointmentId)) result.handoffPrepareAppointmentId = parsed.handoffPrepareAppointmentId;
    if (result.handoffPrepareAudience === "professional" && (!result.handoffPreparePurpose || result.handoffPreparePurpose === "family_transition" || result.handoffPreparePurpose === "return_to_care")) result.handoffPreparePurpose = "professional_appointment";
    return result;
  } catch { return {}; }
}

export function updateTaskAdaptiveContext(patch: Partial<{ [K in keyof TaskAdaptiveContext]: TaskAdaptiveContext[K] | null }>) {
  if (typeof window === "undefined") return;
  const next: TaskAdaptiveContext = { ...readTaskAdaptiveContext() };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined) delete next[key as keyof TaskAdaptiveContext];
    else Object.assign(next, { [key]: value });
  }
  try {
    if (Object.keys(next).length) window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Context restoration is a convenience. Storage failure must never block care tasks.
  }
}