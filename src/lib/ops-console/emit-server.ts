/**
 * Server-side ops event emit — fire-and-forget, never throws to caller.
 * Production persistence failures are surfaced rather than buffered in ephemeral memory.
 */
import { insertSolenEvent } from "./insert-event";
export function emitOpsEventServer(input: { event_name: string; session_id?: string | null; user_id?: string | null; metadata?: Record<string, unknown> }): void {
  void insertSolenEvent({ user_id: input.user_id ?? null, event_name: input.event_name, session_id: input.session_id?.trim() || `server_${Date.now()}`, metadata: input.metadata ?? {} })
    .then((result) => {
      if (result.persistence_status === "memory_only") console.warn("[solen_events] development-only memory event; it is not durable.");
      else if (result.persistence_status === "not_persisted") console.error("[solen_events] event was not persisted.", { reason: result.reason, event_name: input.event_name });
    })
    .catch(() => console.error("[solen_events] event could not be recorded in the telemetry store."));
}
