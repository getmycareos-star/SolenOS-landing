import { recordProductUsageEvent } from "@/api/client";

export type MeasuredWorkflow = "daily_care" | "documents" | "appointments" | "handoffs" | "companion";

export type ProductUsageTask = {
  workflow: MeasuredWorkflow;
  task_key: string;
  task_instance_id: string;
  started_at_ms: number;
  adaptation_version?: number;
};

function newTaskInstanceId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Best-effort product telemetry. The caller's care operation must never await
 * or depend on analytics delivery. Only coarse task identifiers and operation
 * names are recorded; care text, record IDs and document names are excluded.
 */
export function beginProductUsageTask(
  workflow: MeasuredWorkflow,
  task_key: string,
  properties: Record<string, string | number | boolean> = {},
): ProductUsageTask {
  const rawAdaptationVersion = properties.adaptation_version;
  const adaptationVersion = (
    typeof rawAdaptationVersion === "number"
    && Number.isInteger(rawAdaptationVersion)
    && rawAdaptationVersion >= 0
  ) ? rawAdaptationVersion : (
    typeof rawAdaptationVersion === "string"
    && /^\d+$/.test(rawAdaptationVersion)
  ) ? Number(rawAdaptationVersion) : undefined;
  const task: ProductUsageTask = {
    workflow,
    task_key,
    task_instance_id: newTaskInstanceId(),
    started_at_ms: Date.now(),
    ...(adaptationVersion !== undefined ? { adaptation_version: adaptationVersion } : {}),
  };
  const safeProperties = { ...properties };
  delete safeProperties.adaptation_version;
  recordProductUsageEvent("workflow_started", workflow, {
    ...safeProperties,
    ...(adaptationVersion !== undefined ? { adaptation_version: adaptationVersion } : {}),
    task_key,
    task_instance_id: task.task_instance_id,
  });
  return task;
}

export function completeProductUsageTask(
  task: ProductUsageTask,
  properties: Record<string, string | number | boolean> = {},
): void {
  const elapsed = Date.now() - task.started_at_ms;
  recordProductUsageEvent("workflow_completed", task.workflow, {
    ...properties,
    ...(elapsed >= 0 && elapsed <= 30 * 60 * 1000 ? { task_elapsed_ms: elapsed } : {}),
    task_key: task.task_key,
    task_instance_id: task.task_instance_id,
    ...(task.adaptation_version !== undefined ? { adaptation_version: task.adaptation_version } : {}),
  });
}

export function failProductUsageTask(
  task: ProductUsageTask,
  failure_code: string,
  properties: Record<string, string | number | boolean> = {},
): void {
  const elapsed = Date.now() - task.started_at_ms;
  recordProductUsageEvent("save_failed", task.workflow, {
    ...properties,
    ...(elapsed >= 0 && elapsed <= 30 * 60 * 1000 ? { task_elapsed_ms: elapsed } : {}),
    task_key: task.task_key,
    task_instance_id: task.task_instance_id,
    failure_code,
    ...(task.adaptation_version !== undefined ? { adaptation_version: task.adaptation_version } : {}),
  });
}

export function isDefinitiveProductUsageFailure(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("status" in error)) return false;
  const status = Number((error as { status?: unknown }).status);
  return [400, 403, 404, 409, 422].includes(status);
}
