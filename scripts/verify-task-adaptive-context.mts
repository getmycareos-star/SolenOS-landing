import assert from "node:assert/strict";
import { readTaskAdaptiveContext, updateTaskAdaptiveContext } from "../src/lib/task-adaptive/context";

assert.deepEqual(readTaskAdaptiveContext(), {}, "server-side reads have no task context");

const location = new URL("https://solenos.example/workspace/appointments?source=today");
const history = {
  state: { preserved: true },
  replaceState(_state: unknown, _title: string, url: string) {
    location.href = new URL(url, location).href;
  },
};
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: { location, history },
});

location.search = "?source=today&task_context=" + encodeURIComponent(JSON.stringify({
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
}, "only the allow-listed, correctly typed task state is restored");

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
}, "task updates merge without discarding another workflow's state");
assert.equal(new URLSearchParams(location.search).get("source"), "today", "unrelated query parameters survive context updates");

location.search = "?task_context=%7Bbroken";
assert.deepEqual(readTaskAdaptiveContext(), {}, "malformed task context fails closed");

location.search = "?task_context=" + encodeURIComponent(JSON.stringify({ appointmentStage: "during" })) + "&task_context=" + encodeURIComponent(JSON.stringify({ appointmentStage: "after" }));
assert.deepEqual(readTaskAdaptiveContext(), {}, "duplicate task context parameters fail closed rather than choosing one silently");

location.search = "?task_context=" + encodeURIComponent("x".repeat(1201));
assert.deepEqual(readTaskAdaptiveContext(), {}, "oversized task context fails closed");

location.search = "?task_context=" + encodeURIComponent(JSON.stringify({
  quickUpdateMode: "invented",
  appointmentStage: "unknown",
  evidenceOriginalsOpen: "true",
  handoffDraftId: "../other-care-record",
}));
assert.deepEqual(readTaskAdaptiveContext(), {}, "invalid enum values, types and draft identifiers are rejected");

location.search = "?task_context=" + encodeURIComponent(JSON.stringify({ handoffPrepareAudience: "professional", handoffPreparePurpose: "family_transition" }));
assert.equal(readTaskAdaptiveContext().handoffPreparePurpose, "professional_appointment", "professional handoff purpose cannot restore a family-only purpose");

location.search = "?task_context=" + encodeURIComponent(JSON.stringify({ handoffPrepareAudience: "professional" }));
assert.equal(readTaskAdaptiveContext().handoffPreparePurpose, "professional_appointment", "professional handoff context without a purpose receives a valid default");

location.search = "?source=today&task_context=" + encodeURIComponent(JSON.stringify({ appointmentStage: "after" }));
updateTaskAdaptiveContext({ appointmentStage: null });
assert.equal(new URLSearchParams(location.search).has("task_context"), false, "clearing the last context field removes the context parameter");
assert.equal(new URLSearchParams(location.search).get("source"), "today", "clearing context preserves unrelated query parameters");

delete (globalThis as { window?: Window }).window;
console.log("Task-adaptive context validation passed.");
