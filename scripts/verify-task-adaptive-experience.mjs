import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");
const component = read("src/components/app-shell/TaskAdaptiveNavigation.tsx");
const home = read("src/app/workspace/page.tsx");
const quickUpdate = read("src/app/workspace/daily-care/page.tsx");
const evidence = read("src/app/workspace/care-continuity/clarification/page.tsx");
const appointment = read("src/app/workspace/appointments/page.tsx");
const handoff = read("src/app/workspace/handoffs/page.tsx");

for (const route of [
  "/workspace/daily-care",
  "/workspace/care-continuity/clarification",
  "/workspace/appointments",
  "/workspace/handoffs",
]) {
  assert.ok(component.includes(`href: "${route}"`), `task route must target the existing workflow: ${route}`);
}
assert.match(home, /TaskAdaptiveNavigation variant="launch"/);
assert.match(quickUpdate, /TaskAdaptiveNavigation activeTask="quick-update" variant="switch"/);
assert.match(evidence, /TaskAdaptiveNavigation activeTask="evidence" variant="switch"/);
assert.match(appointment, /TaskAdaptiveNavigation activeTask="appointment" variant="switch"/);
assert.match(handoff, /TaskAdaptiveNavigation activeTask="handoff" variant="switch"/);
assert.match(component, /aria-current=\{isCurrent \? "page" : undefined\}/);
assert.match(component, /Choose what you need right now/);
assert.doesNotMatch(component, /localStorage|sessionStorage|lastSeen|lastActive|idleTime|useCaregiverAdaptationPolicy|useAdaptationPolicy/i,
  "task navigation must not infer caregiver capacity, willingness or emotional state");
assert.doesNotMatch(component, /useCaregiverAdaptationPolicy|useAdaptationPolicy/);
assert.match(component, /Living Care Record and its evidence remain the source of truth/);
const taskNavigation = read("src/components/app-shell/TaskAdaptiveNavigation.tsx");
const quickUpdatePage = read("src/app/workspace/daily-care/page.tsx");
const appointmentWorkflow = read("src/components/workflows/AppointmentWorkspace.tsx");
const handoffWorkflow = read("src/components/workflows/CareHandoffSharing.tsx");
assert.match(taskNavigation, /document\.addEventListener\("focusin"/);
assert.match(taskNavigation, /document\.addEventListener\("click", onDocumentClick, true\)/);
assert.match(taskNavigation, /window\.addEventListener\("beforeunload"/);
assert.match(taskNavigation, /window\.addEventListener\("popstate", onPopState\)/);
assert.match(taskNavigation, /window\.history\.pushState\(window\.history\.state, "", lastKnownUrl\)/);
assert.match(taskNavigation, /window\.confirm\("You have unsaved changes in this task/);
assert.match(taskNavigation, /dirtyControls\.size/);
assert.match(taskNavigation, /if \(!target\.form && !target\.closest\("\[data-task-unsaved\]"\)\) return false/);
assert.match(taskNavigation, /\["button", "submit", "reset", "search"\]/);
assert.match(read("src/components/workflows/NaturalLanguageDailyUpdate.tsx"), /data-task-unsaved/);
assert.match(read("src/components/workflows/StructuredDailyCapture.tsx"), /data-task-unsaved/);
assert.match(read("src/components/workflows/QuickDailyCheckIn.tsx"), /data-task-unsaved/);
assert.match(read("src/components/workflows/DailyCarePhotoCapture.tsx"), /data-task-unsaved/);
assert.match(appointmentWorkflowSource, /data-task-unsaved/);
assert.match(handoffWorkflowSource, /data-task-unsaved/);
assert.match(evidence, /data-task-unsaved/);
assert.match(taskNavigation, /onTaskChangesSaved/);
assert.match(taskNavigation, /task === activeTask/);
assert.match(taskNavigation, /CustomEvent<\{ task\?: string \}>/);
assert.match(quickUpdatePage, /You have an unsaved care update/);
assert.match(appointmentWorkflow, /CustomEvent\("taskChangesSaved", \{ detail: \{ task: "appointment" \} \}\)/);
assert.match(handoffWorkflow, /CustomEvent\("taskChangesSaved", \{ detail: \{ task: "handoff" \} \}\)/);
const taskContext = read("src/lib/task-adaptive/context.ts");
const appointmentWorkflowSource = read("src/components/workflows/AppointmentWorkspace.tsx");
assert.match(taskContext, /getAll\("task_context"\)/);
assert.match(taskContext, /task_context/);
assert.match(taskContext, /raw\.length > 1200/);
assert.match(taskContext, /quickUpdateMode === "update"/);
assert.match(taskContext, /appointmentStage === "prepare"/);
assert.match(taskContext, /handoffPreparePurpose === "family_transition"/);
assert.match(taskContext, /handoffPrepareWindowDays === "90"/);
assert.match(quickUpdate, /const context = readTaskAdaptiveContext\(\)/);
assert.match(quickUpdate, /context\.quickUpdateMode/);
assert.doesNotMatch(quickUpdate, /useState\(\(\) => readTaskAdaptiveContext/);
assert.match(quickUpdate, /updateTaskAdaptiveContext\(\{ quickUpdateMode: captureMode/);
assert.match(evidence, /readTaskAdaptiveContext\(\)\.evidenceOriginalsOpen/);
assert.doesNotMatch(evidence, /useState\(\(\) => readTaskAdaptiveContext/);
assert.match(evidence, /updateTaskAdaptiveContext\(\{ evidenceOriginalsOpen: evidenceOpen \}\)/);
assert.match(evidence, /open=\{evidenceOpen\}/);
assert.ok(appointmentWorkflowSource.includes('from "@/lib/task-adaptive/context"'), "appointment workflow imports the task-context contract");
assert.match(appointmentWorkflowSource, /const restoredStage = readTaskAdaptiveContext\(\)\.appointmentStage/);
assert.doesNotMatch(appointmentWorkflowSource, /useRef<Stage \| null>\(readTaskAdaptiveContext/);
assert.match(appointmentWorkflowSource, /updateTaskAdaptiveContext\(\{ appointmentStage: stage \}\)/);
const handoffPage = read("src/app/workspace/handoffs/page.tsx");
const handoffWorkflowSource = read("src/components/workflows/CareHandoffSharing.tsx");
assert.match(handoffPage, /readTaskAdaptiveContext\(\)\.handoffDraftId/);
assert.match(handoffPage, /updateTaskAdaptiveContext\(\{ handoffDraftId: savedDraft\.draft_id \}\)/);
assert.match(handoffPage, /resumeDraftId=\{resumeDraftId\}/);
assert.match(handoffWorkflowSource, /resumeDraftId\?: string \| null/);
assert.match(handoffWorkflowSource, /autoResumeAttemptRef\.current === resumeDraftId/);
assert.match(handoffWorkflowSource, /draftsLoaded/);
assert.match(handoffWorkflowSource, /savedDrafts\.some\(\(item\) => item\.draft_id === resumeDraftId\)/);
assert.match(handoffWorkflowSource, /full\.draft_id === resumeDraftId/);
assert.match(handoffWorkflowSource, /const context = readTaskAdaptiveContext\(\)/);
assert.match(handoffWorkflowSource, /context\.handoffPreparePurpose/);
assert.doesNotMatch(handoffWorkflowSource, /useState\(\(\) => readTaskAdaptiveContext/);
assert.match(handoffWorkflowSource, /updateTaskAdaptiveContext\(\{/);
assert.match(handoffPage, /handoffPrepareAppointmentId: null/);
assert.match(appointmentWorkflowSource, /initialTaskStage\.current = key/);
assert.doesNotMatch(appointmentWorkflowSource, /setStage\(\x27prepare\x27\)/, "loading must not overwrite the caregiver\x27s explicitly selected appointment stage");
assert.doesNotMatch(taskNavigation, /careRecordUpdated/, "unsaved edits clear only after a successful task write, not after a generic record refresh");
assert.match(read("src/components/workflows/NaturalLanguageDailyUpdate.tsx"), /detail: \{ task: "quick-update" \}/);
assert.match(read("src/components/workflows/StructuredDailyCapture.tsx"), /detail: \{ task: "quick-update" \}/);
assert.match(read("src/components/workflows/DailyCarePhotoCapture.tsx"), /detail: \{ task: "quick-update" \}/);
assert.match(read("src/components/workflows/QuickDailyCheckIn.tsx"), /detail: \{ task: "quick-update" \}/);
const e2e = read("e2e/critical-care-journeys.mjs");
assert.match(e2e, /encodeTaskContext/);
assert.match(e2e, /Task-switch guard check/);
assert.match(e2e, /waitForEvent\("dialog"\)/);
assert.match(e2e, /cancelling task navigation preserves the unsaved text/);
assert.match(e2e, /quickUpdateMode: "photo"/);
assert.match(e2e, /evidenceOriginalsOpen: true/);
assert.match(e2e, /appointmentStage: "during"/);
assert.match(e2e, /handoffPrepareWindowDays: "60"/);
console.log("Task-adaptive navigation and task-context preservation checks passed.");
