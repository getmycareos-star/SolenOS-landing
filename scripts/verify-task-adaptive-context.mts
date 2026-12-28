import assert from "node:assert/strict";
import { readTaskAdaptiveContext, updateTaskAdaptiveContext } from "../src/lib/task-adaptive/context";

assert.deepEqual(readTaskAdaptiveContext(), {}, "server-side reads have no task context");

const STORAGE_KEY = "solenos_task_adaptive_context";
const values = new Map<string, string>();
const sessionStorage = {
  getItem(key: string) { return values.get(key) ?? null; },
  setItem(key: string, value: string) { values.set(key, value); },
  removeItem(key: string) { values.delete(key); },
};
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: { sessionStorage } as unknown as Window,
});

values.set(STORAGE_KEY, JSON.stringify({
  quickUpdateMode: "photo",
  quickUpdateStructuredMode: "measurement",
  evidenceOriginalsOpen: true,
  appointmentStage: "during",
  handoffDraftId: "draft_123",
  handoffPreparePurpose: "professional_appointment",
  handoffPrepareAudience: "professional",
  handoffPrepareWindowDays: "60",
  handoffPrepareAppointmentId: "appointment_123",
  ignored: "must not be retained",
}));
assert.deepEqual(readTaskAdaptiveContext(), {
  quickUpdateMode: "photo",
  quickUpdateStructuredMode: "measurement",
  evidenceOriginalsOpen: true,
  appointmentStage: "during",
  handoffDraftId: "draft_123",
  handoffPreparePurpose: "professional_appointment",
  handoffPrepareAudience: "professional",
  handoffPrepareWindowDays: "60",
  handoffPrepareAppointmentId: "appointment_123",
}, "only allow-listed, correctly typed task state is restored from tab-scoped storage");

updateTaskAdaptiveContext({ appointmentStage: "after", quickUpdateMode: null });
assert.deepEqual(readTaskAdaptiveContext(), {
  quickUpdateStructuredMode: "measurement",
  evidenceOriginalsOpen: true,
  appointmentStage: "after",
  handoffDraftId: "draft_123",
  handoffPreparePurpose: "professional_appointment",
  handoffPrepareAudience: "professional",
  handoffPrepareWindowDays: "60",
  handoffPrepareAppointmentId: "appointment_123",
}, "task updates merge without discarding another workflow context");

values.set(STORAGE_KEY, "{broken");
assert.deepEqual(readTaskAdaptiveContext(), {}, "malformed task context fails closed");
values.set(STORAGE_KEY, "x".repeat(1201));
assert.deepEqual(readTaskAdaptiveContext(), {}, "oversized task context fails closed");
values.set(STORAGE_KEY, JSON.stringify({
  quickUpdateMode: "invented",
  appointmentStage: "unknown",
  evidenceOriginalsOpen: "true",
  handoffDraftId: "../other-care-record",
}));
assert.deepEqual(readTaskAdaptiveContext(), {}, "invalid enum values, types and draft identifiers are rejected");

values.set(STORAGE_KEY, JSON.stringify({ handoffPrepareAudience: "professional", handoffPreparePurpose: "family_transition" }));
assert.equal(readTaskAdaptiveContext().handoffPreparePurpose, "professional_appointment", "professional handoff purpose cannot restore a family-only purpose");
values.set(STORAGE_KEY, JSON.stringify({ handoffPrepareAudience: "professional" }));
assert.equal(readTaskAdaptiveContext().handoffPreparePurpose, "professional_appointment", "professional handoff context without a purpose receives a valid default");

updateTaskAdaptiveContext({
  quickUpdateMode: null,
  quickUpdateStructuredMode: null,
  evidenceOriginalsOpen: null,
  appointmentStage: null,
  handoffDraftId: null,
  handoffPreparePurpose: null,
  handoffPrepareAudience: null,
  handoffPrepareWindowDays: null,
  handoffPrepareAppointmentId: null,
});
assert.deepEqual(readTaskAdaptiveContext(), {}, "clearing every task field removes the tab-scoped context");
assert.equal(values.has(STORAGE_KEY), false, "empty context is removed from session storage");

Object.defineProperty(globalThis, "window", { configurable: true, value: { sessionStorage: { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } } } as unknown as Window });
assert.deepEqual(readTaskAdaptiveContext(), {}, "blocked browser storage fails closed");
assert.doesNotThrow(() => updateTaskAdaptiveContext({ appointmentStage: "during" }), "storage quota or privacy restrictions never block care workflows");
delete (globalThis as { window?: Window }).window;
console.log("Task-adaptive context validation passed.");
