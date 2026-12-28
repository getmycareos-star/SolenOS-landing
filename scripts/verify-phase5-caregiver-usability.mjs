import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");
const feature = {
  documents: read("src/app/workspace/documents/page.tsx"),
  appointments: read("src/app/workspace/appointments/page.tsx"),
  handoffs: read("src/app/workspace/handoffs/page.tsx"),
  openLoops: read("src/app/workspace/open-loops/page.tsx"),
  reminders: read("src/app/workspace/reminders/page.tsx"),
  companion: read("src/app/workspace/companion/page.tsx"),
  settings: read("src/app/workspace/settings/page.tsx"),
};
const handoffWorkflow = read("src/components/workflows/CareHandoffSharing.tsx");
const companionWorkflow = read("src/components/workflows/AICompanion.tsx");
const appointmentWorkflow = read("src/components/workflows/AppointmentWorkspace.tsx");
const introduction = read("src/components/ui/FeatureIntroduction.tsx");
const contextualHelp = read("src/components/ui/ContextualHelp.tsx");
const recordState = read("src/components/ui/RecordState.tsx");
const designSystem = read("src/app/workspace/experience-design-system-v2.css");
const browserJourneys = read("e2e/critical-care-journeys.mjs");

function requireText(source, pattern, message) {
  assert.ok(pattern.test(source), message);
}

for (const [key, source] of Object.entries(feature)) {
  requireText(source, /<FeatureIntroduction\b/, key + " must use the shared feature orientation");
  requireText(source, /purpose="[^"]{24,}"/, key + " must explain its purpose in plain language");
  requireText(source, /actionLabel="[^"]+"/, key + " must expose a primary action");
  requireText(source, /actionHref="#[^"]+"/, key + " primary action must target a workflow anchor");
}

requireText(feature.documents, /id="documents-upload-actions"/, "Documents action must reach the real upload controls");
requireText(feature.documents, /hospital discharge summaries.*prescription lists.*appointment letters.*test reports.*care instructions/i, "Documents must explain familiar document examples");
requireText(feature.documents, /original file.*not medically verified/i, "Documents must distinguish original files from unverified extraction");
requireText(feature.appointments, /id="appointment-workspace"/, "Appointments action must reach the appointment workspace");
requireText(appointmentWorkflow, /\['prepare', 'Before'\].*\['during', 'During'\].*\['after', 'After'\]/s, "Appointment workflow must preserve Before, During and After stages");
requireText(appointmentWorkflow, /const \[open, setOpen\] = useState\(true\)/, "Appointment support must be expanded on entry so the primary action opens a usable workflow");
requireText(appointmentWorkflow, /retrieval_status\?\.status === 'partial'/, "Appointment preparation must disclose partial retrieval");
requireText(feature.handoffs, /actionHref="#prepare-handoff-heading"/, "Handoffs action must target the preparation workflow");
requireText(handoffWorkflow, /id="prepare-handoff-heading"/, "Handoffs target must exist in the real workflow");
assert.ok(handoffWorkflow.includes("reviewConfirmed") && handoffWorkflow.includes("selectedRecipients") && handoffWorkflow.includes("shareReviewedFamilyHandoff"), "Handoff sharing must retain explicit review and recipient selection");
requireText(feature.openLoops, /title="Things that still need attention"/, "Open Loops must use the caregiver-facing name in its page heading");
requireText(feature.appointments, /actionLabel="Prepare for an appointment"/, "Appointments must name the caregiver’s next step");
requireText(feature.openLoops, /id="followups-needs-attention"/, "Open Loops action must target the unresolved matters list");
assert.ok(feature.openLoops.indexOf('id="followups-needs-attention"') < feature.openLoops.indexOf('{loading ? <section className="followups-empty"'), "Open Loops action destination must remain mounted during loading and failure states");
requireText(feature.openLoops, /Previous updates|history/i, "Open Loops must preserve access to history");
requireText(feature.reminders, /id="care-reminder-form"/, "Reminders action must target the real creation form");
requireText(feature.reminders, /ContextualHelp/, "Reminders must provide point-of-need help");
requireText(feature.reminders, /Email alerts are not sent/, "Reminders must not imply email delivery");
requireText(feature.companion, /actionHref="#companion-message-input"/, "Companion action must target the question input");
requireText(companionWorkflow, /id="companion-message-input"/, "Companion question input must exist");
requireText(companionWorkflow, /What this answer is based on|What care information was checked|Saved information behind this answer/, "Companion must expose answer evidence or coverage");
requireText(feature.settings, /actionHref="#settings-panel"/, "Settings action must target the preferences panel");
requireText(feature.settings, /Personal.*Notifications.*Access.*Privacy & help/s, "Settings must explain its everyday preference categories");
requireText(feature.settings, /id="settings-appearance"/, "Settings must explain the Appearance category");
for (const [name, source] of [
  ["Documents", feature.documents],
  ["Appointments", feature.appointments],
  ["Handoffs", feature.handoffs],
  ["Open Loops", feature.openLoops],
  ["Reminders", feature.reminders],
  ["Companion", feature.companion],
  ["Settings", feature.settings],
]) {
  requireText(source, /help=\{<p>/, name + " must provide collapsed, contextual guidance instead of relying on the page introduction alone");
}
requireText(feature.settings, /aria-busy=\{!entryReady\}/, "Settings must expose initial preference loading to assistive technology");

requireText(browserJourneys, /00b seven feature introductions lead to their real primary workflows on mobile/, "Phase 5 must be exercised in a real mobile browser journey");
requireText(browserJourneys, /details\.feature-introduction-help[\s\S]*?helpSummary\.focus\(\)[\s\S]*?page\.keyboard\.press\("Enter"\)/, "Browser acceptance must open contextual help on every feature route");
requireText(browserJourneys, /api\/v1\/care-continuity\/situation-understanding/, "Open Loops failure acceptance must fail both the follow-up list and its assessment source");
requireText(browserJourneys, /dataset\.solenosTheme = "dark"/, "Feature journeys must be checked in dark theme");
requireText(browserJourneys, /setProperty\("--solenos-text-scale", "1\.25"\)/, "Feature journeys must be checked with enlarged text");
requireText(browserJourneys, /page\.keyboard\.press\("Enter"\)/, "Feature primary actions must be operable by keyboard");

for (const [route, action, target, control] of [
  ["/workspace/documents", "Add a document", "documents-upload-actions", ".documents-upload-action"],
  ["/workspace/appointments", "Prepare for an appointment", "appointment-workspace", ".appointment-primary[aria-expanded=true]"],
  ["/workspace/handoffs", "Prepare a care summary", "prepare-handoff-heading", "form button[type=button]"],
  ["/workspace/open-loops", "Review open matters", "followups-needs-attention", "#followups-needs-attention h2"],
  ["/workspace/reminders", "Add a reminder", "care-reminder-form", "#care-reminder-form button[type=submit]"],
  ["/workspace/companion", "Ask a question", "companion-message-input", "#companion-message-input"],
  ["/workspace/settings", "Change a preference", "settings-panel", "#settings-panel [role=tab]"],
]) {
  const browserEntry = browserJourneys.split("\n").find((line) => line.includes('path: "' + route + '"'));
  assert.ok(browserEntry && browserEntry.includes('action: "' + action + '"') && browserEntry.includes('target: "' + target + '"') && browserEntry.includes('control: "' + control + '"'),
    route + " must have a mobile browser assertion for its visible primary workflow control");
}

requireText(read("src/components/accessibility/GlobalDisplayPreferences.tsx"), /id="solenos-display-trigger"/, "Appearance settings must link to the existing global display controls rather than duplicate them");

requireText(introduction, /useId\(\)/, "Feature headings must use unique accessible IDs");
requireText(introduction, /aria-labelledby=\{titleId\}/, "Feature introduction must associate its heading semantically");
requireText(introduction, /window\.requestAnimationFrame\(\(\) => \{\s*document\.getElementById\(targetId\)\?\.focus\(\{ preventScroll: true \}\);/, "Primary actions must move keyboard focus to the workflow they open");
requireText(feature.documents, /id="documents-upload-actions" tabIndex=\{-1\}/, "Documents action target must accept programmatic focus");
requireText(feature.appointments, /id="appointment-workspace" tabIndex=\{-1\}/, "Appointments action target must accept programmatic focus");
requireText(handoffWorkflow, /id="prepare-handoff-heading" tabIndex=\{-1\}/, "Handoffs action target must accept programmatic focus");
requireText(feature.openLoops, /id="followups-needs-attention" tabIndex=\{-1\}/, "Open Loops action target must accept programmatic focus");
requireText(feature.reminders, /id="care-reminder-form" tabIndex=\{-1\}/, "Reminders action target must accept programmatic focus");
requireText(companionWorkflow, /<textarea\s+id="companion-message-input"[^>]*ref=\{textareaRef\}/, "Companion action target must resolve to the real focusable message input rendered by the shared workflow");
requireText(feature.settings, /id="settings-panel" tabIndex=\{-1\}/, "Settings action target must accept programmatic focus");

requireText(introduction, /<ContextualHelp className="feature-introduction-help"/, "Extra feature guidance must stay collapsed until the caregiver requests it");
requireText(contextualHelp, /<details[\s\S]*<summary>/, "Contextual help must use native disclosure semantics");
requireText(feature.documents, /ContextualHelp/, "Documents must explain extraction and review at the point of need");
requireText(appointmentWorkflow, /ContextualHelp/, "Appointments must explain the visit stages at the point of need");
requireText(handoffWorkflow, /ContextualHelp/, "Handoffs must explain draft review and explicit sharing at the point of need");
for (const state of ["loading", "error", "forbidden", "unavailable", "saving", "success", "partial", "offline", "stale"]) {
  requireText(recordState, new RegExp('"' + state + '"'), "Shared RecordState must distinguish " + state);
}
requireText(feature.documents, /id="documents-upload-actions"[^>]*aria-busy=\{uploading\}/, "Document upload activity must be exposed to assistive technology");
requireText(appointmentWorkflow, /aria-busy=\{loading \|\| saving\}/, "Appointment loading and save activity must be exposed to assistive technology");
requireText(handoffWorkflow, /aria-busy=\{loading \|\| preparing \|\| busy\}/, "Handoff preparation and sharing activity must be exposed to assistive technology");
requireText(feature.openLoops, /id="followups-needs-attention"[^>]*aria-busy=\{loading \|\| Boolean\(busyId\)\}/, "Open Loops loading and update activity must be exposed to assistive technology");
requireText(feature.reminders, /id="care-reminder-form"[^>]*aria-busy=\{saving\}/, "Reminder creation activity must be exposed to assistive technology");
requireText(companionWorkflow, /aria-busy=\{loading \|\| loadingOlderMessages \|\| loadingConversationHistory\}/, "Companion response and history loading activity must be exposed to assistive technology");
for (const [name, source] of [
  ["Documents", feature.documents],
  ["Appointments", appointmentWorkflow],
  ["Handoffs", handoffWorkflow],
  ["Open Loops", feature.openLoops],
  ["Reminders", feature.reminders],
  ["Companion", companionWorkflow],
  ["Settings", feature.settings],
]) {
  requireText(source, /role="alert"/, name + " must announce blocking failures to assistive technology");
  requireText(source, /role="status"/, name + " must announce non-blocking progress or confirmation to assistive technology");
}


requireText(designSystem, /@media \(max-width: 640px\)[\s\S]*feature-introduction/, "Feature orientation must have a mobile layout");
requireText(designSystem, /feature-introduction-action:focus-visible/, "Primary action must have a visible keyboard focus state");
requireText(designSystem, /:where\(#documents-upload-actions, #appointment-workspace, #prepare-handoff-heading, #followups-needs-attention, #care-reminder-form, #settings-panel, #companion-message-input\):focus/, "The destination must retain a visible focus indicator after primary-action navigation");
requireText(feature.companion, /flex-direction: column/, "Companion orientation must stack above the conversation instead of stealing horizontal workspace");
requireText(feature.reminders, /kind="saving"/, "Reminder writes must show an in-progress state");
requireText(feature.reminders, /kind="success"/, "Reminder writes must show a confirmed-success state");
requireText(feature.reminders, /value={reminder.assigned_to_caregiver_id \|\| ""}/, "An unassigned reminder must not display its creator as the responsible caregiver");
requireText(feature.reminders, /Not assigned/, "Reminders must show when no caregiver is assigned");

console.log("PASS: Phase 5 caregiver orientation, workflow targets, evidence boundaries, operation states and responsive/accessibility contracts.");
