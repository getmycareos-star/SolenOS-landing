export type TaskAdaptiveContext = {
  quickUpdateMode?: "update" | "photo" | "checkin";
  quickUpdateStructuredMode?: "medicine" | "measurement" | "note";
  evidenceOriginalsOpen?: boolean;
  appointmentStage?: "prepare" | "during" | "after";
  handoffDraftId?: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));

export function readTaskAdaptiveContext(): TaskAdaptiveContext {
  if (typeof window === "undefined") return {};
  const contextValues = new URLSearchParams(window.location.search).getAll("task_context");
  if (contextValues.length !== 1) return {};
  const raw = contextValues[0];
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
  const url = new URL(window.location.href);
  if (Object.keys(next).length) url.searchParams.set("task_context", JSON.stringify(next));
  else url.searchParams.delete("task_context");
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
}