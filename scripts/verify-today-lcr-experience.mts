import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isOutstandingFollowUp, sortTodayFollowUps } from "../src/components/app-shell/today-follow-up";

const read = (path: string) => readFileSync(path, "utf8");
const home = read("src/app/workspace/page.tsx");
const understanding = read("src/components/mvp-workspace/LCRCurrentUnderstanding.tsx");
const lcr = understanding;
const clarificationView = read("src/app/workspace/care-continuity/clarification/page.tsx");
const appointments = read("src/components/app-shell/UpcomingAppointmentSummary.tsx");
const styles = read("src/app/globals.css");
const experienceV2 = read("src/app/workspace/experience-design-system-v2.css");
const companion = read("src/components/workflows/AICompanion.tsx");
const homeStyles = read("src/components/app-shell/today-home.module.css");
const taskNavigationStyles = read("src/components/app-shell/TaskAdaptiveNavigation.module.css");
const recentActivity = read("src/components/app-shell/TodayRecentActivity.tsx");
const todayStyles = read("src/components/app-shell/today-home.module.css");
const settings = read("src/app/workspace/settings/page.tsx");


assert.match(home, /<h1>How can we help today\?<\/h1>/, "the caregiver landing page opens with the immediate question");
assert.match(home, /Start with what is happening\. You do not need to know where it belongs\./, "caregivers can begin without learning the product structure");
assert.match(home, /<TaskAdaptiveNavigation variant="launch" \/>/, "the four primary intentions are offered from the landing page");
assert.ok(home.indexOf("<h1>How can we help today?</h1>") < home.indexOf('<TaskAdaptiveNavigation variant="launch" />') && home.indexOf('<TaskAdaptiveNavigation variant="launch" />') < home.indexOf("<FirstUseOrientation />"), "caregivers see useful actions before optional first-use orientation");
assert.ok(home.indexOf("<FirstUseOrientation />") < home.indexOf("<LCRCurrentUnderstanding"), "first-use orientation remains inline before the care record");
assert.ok(home.indexOf('<TaskAdaptiveNavigation variant="launch" />') < home.indexOf("<LCRCurrentUnderstanding"), "the next useful action appears before the detailed care record");
assert.match(home, /More care tools and support/, "secondary care tools and caregiver support remain available through progressive disclosure");
assert.match(home, /href="\/workspace\/documents"/, "Today retains direct access to original documents");
assert.match(home, /href="\/workspace\/companion"/, "Today retains access to questions about saved care information");
assert.match(home, /See the full care picture/, "Today retains access to the complete care record");
assert.match(home, /href="\/workspace\/settings#settings-caregiver-adaptation"/, "Today exposes the existing caregiver workload and support experience without making it mandatory");
assert.match(home, /Nothing is reassigned automatically/, "the caregiver support entry must not imply automatic delegation");
assert.match(settings, /"settings-caregiver-adaptation": "personal"/, "the caregiver support deep link must activate the Personal settings panel before scrolling to the card");
assert.match(home, /<UpcomingAppointmentSummary \/>/, "upcoming appointment context remains available");
const taskNavigation = read("src/components/app-shell/TaskAdaptiveNavigation.tsx");
assert.match(taskNavigation, /Tell us what.s happening/);
assert.match(taskNavigation, /Find something from the past/);
assert.match(taskNavigation, /Prepare for an appointment/);
assert.match(taskNavigation, /Help someone take over care/);
assert.match(taskNavigation, /Start with what is happening/);
assert.match(taskNavigationStyles, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/, "primary caregiver intentions use a compact two-column layout on wider screens");
assert.match(taskNavigationStyles, /@media \(max-width: 640px\)[\s\S]*?grid-template-columns: 1fr/, "primary caregiver intentions stack cleanly on narrow screens");
assert.match(homeStyles, /\.secondaryTools > summary:focus-visible/, "secondary actions retain a visible keyboard focus state");
assert.ok(home.indexOf("todayActivity={<TodayRecentActivity />}") < home.indexOf("todayQuickActions={") && home.indexOf("todayQuickActions={") < home.indexOf("<UpcomingAppointmentSummary />"), "Today preserves the existing activity and appointment ordering");
assert.match(lcr, /lcr-first-screen-card--attention/, "Today attention must remain a distinct evidence-backed section");
assert.match(lcr, /lcr-first-screen-card--changes/, "Today care changes must remain separate from newly added record activity");
assert.match(lcr, /todayActivity\?: ReactNode; todayQuickActions\?: ReactNode/, "the LCR Today layout must own the ordering of activity and actions without duplicate data loaders");
assert.ok(lcr.indexOf("lcr-first-screen-card--attention") < lcr.indexOf("lcr-first-screen-card--changes") && lcr.indexOf("lcr-first-screen-card--changes") < lcr.indexOf("lcr-today-activity-slot") && lcr.indexOf("lcr-today-activity-slot") < lcr.indexOf("lcr-today-quick-actions-slot"), "the shared LCR markup must expose attention, changes, activity and action slots without removing complete-record content");
assert.match(lcr, /className="lcr-today-activity-slot"/, "Today activity must have a stable layout slot");
assert.match(lcr, /className="lcr-today-quick-actions-slot"/, "Today actions must have a stable layout slot");
assert.match(home, /todayActivity=\{<TodayRecentActivity \/>\}/, "Today activity must be mounted exactly once inside the guided sequence");
assert.doesNotMatch(home, /<TodayRecentActivity \/>[\s\S]*?<TodayRecentActivity \/>/, "Today must not duplicate its activity loader");
assert.match(home, /<TodayRecentActivity \/>/, "Today must show the persisted activity experience");
assert.match(recentActivity, /New since your last visit/, "record additions must be clearly distinguished from changes in care");
assert.match(recentActivity, /Changes in care are summarized above/, "the activity feed must explain that it is a record-addition feed, not a second care-change summary");
assert.match(recentActivity, /postJSON\("\/workspace-activity\/open"/, "recent activity must use the authenticated backend visit contract");
assert.match(recentActivity, /postJSON\("\/workspace-activity\/acknowledge"/, "the last-visit boundary must advance only after the browser receives activity");
assert.match(recentActivity, /requires_acknowledgement/, "the client must respect the server acknowledgement contract");
assert.match(recentActivity, /crypto\.randomUUID\(\)/, "each page visit must have a retry-safe request identifier");
assert.doesNotMatch(recentActivity, /localStorage|sessionStorage/, "browser storage must not become the authority for last-visit history");
assert.match(recentActivity, /This is your first visit/, "first visit must establish a baseline without inventing recent activity");
assert.match(recentActivity, /No new care updates or documents have been added since your last visit/, "empty activity must be explained in plain English");
assert.match(recentActivity, /Some document updates are not shown because your access is limited/, "restricted document access must not be presented as a complete activity feed");
assert.match(recentActivity, /There are more updates than shown here/, "truncated activity must not be presented as a complete list");
assert.match(recentActivity, /typeof data\.activity_complete !== "boolean"/, "the activity panel must reject an incomplete backend contract");
assert.match(recentActivity, /typeof data\.documents_visible !== "boolean"/, "document visibility must be explicit before an empty activity state is shown");
assert.match(recentActivity, /typeof data\.requires_acknowledgement !== "boolean"/, "the frontend must require the visit acknowledgement contract");
assert.match(recentActivity, /Follow-ups to review/, "Today must show the full unresolved follow-up list separately from last-visit activity");
assert.match(recentActivity, /\/open-loops\\?status=open&sort=attention&limit=/, "Today must ask the backend for unresolved work instead of paging through the full closed history");
assert.match(recentActivity, /refreshForPersonChange[\s\S]*?setResult\(null\)[\s\S]*?setOutstandingFollowUps\(null\)[\s\S]*?setLoading\(true\)/, "Today clears the previous recipient’s activity and follow-ups before loading the next care scope");
assert.match(recentActivity, /setOutstandingFollowUps\(null\);\s*setOutstandingFollowUpCount\(null\);/, "Today must clear the previous recipient's follow-up count before refreshing the new care scope");
assert.match(recentActivity, /setOutstandingFollowUpCount\(all\.total\)/, "Today must retain the server's exact outstanding count rather than infer it from the preview page");
assert.deepEqual(
  ["resolved", "closed", "completed", "answered", "reconciled", "withdrawn", "retracted", "superseded", "cancelled", "canceled", "dismissed", "not_applicable", "known"]
    .map((status) => isOutstandingFollowUp({ id: status, title: status, status, review_at: null, deadline_at: null })),
  Array(13).fill(false),
  "resolved and otherwise closed responsibilities must not reappear as outstanding work",
);
assert.equal(
  isOutstandingFollowUp({ id: "dependency-review", title: "Review dependency", status: "completed", dependency_review_required: true, review_at: null, deadline_at: null }),
  true,
  "a completed responsibility with a pending dependency review must remain visible",
);
assert.equal(
  isOutstandingFollowUp({ id: "unknown", title: "Unknown state", status: "legacy_unknown", review_at: null, deadline_at: null }),
  true,
  "an unrecognized status must remain visible rather than being silently treated as complete",
);
const rankedFollowUps = sortTodayFollowUps([
  { id: "later", title: "Later", status: "open", review_at: null, deadline_at: "2027-01-03T12:00:00Z" },
  { id: "overdue", title: "Overdue", status: "open", overdue: true, review_at: null, deadline_at: "2027-01-10T12:00:00Z" },
  { id: "earlier", title: "Earlier", status: "open", review_at: null, deadline_at: "2027-01-01T12:00:00Z" },
]);
assert.deepEqual(rankedFollowUps.map((item) => item.id), ["overdue", "earlier", "later"],
  "Today must rank explicit overdue commitments first, then the earliest recorded due date");
assert.match(recentActivity, /caregiverStatusLabel\(item\.status\)/, "Today must show the persisted follow-up state");
assert.match(recentActivity, /item\.owner_label/, "Today must show the recorded responsible person when one exists");
assert.match(recentActivity, /item\.overdue === true/, "Today must identify server-classified overdue commitments without inferring urgency");
assert.match(recentActivity, /item\.priority_reasons\?\.filter\(Boolean\)/, "Today must explain persisted priority using its recorded reasons");
assert.match(recentActivity, /item\.description \?/, "Today must preserve the saved follow-up context instead of reducing it to a title");
assert.match(recentActivity, /outstandingFollowUpCount > 100/, "Today must disclose when the server-ranked preview is bounded and the full list contains more items");
assert.match(recentActivity, /Responsible: \{caregiverSourceText\(item\.owner_label\)/, "Today must identify the saved owner without guessing a name");
assert.doesNotMatch(recentActivity, /: \{item\.assigned_caregiver_id/, "owner fallback rendering must not emit an object as JSX");

assert.match(recentActivity, /item\.dependency_blocked === true/, "Today must explain when a follow-up is waiting on a prerequisite");
assert.match(todayStyles, /\.followUpList li > span\s*\{\s*display: grid/s, "follow-up context must be vertically scannable instead of compressed into one line");
assert.match(todayStyles, /@media \(max-width: 720px\)[\s\S]*?\.followUpList li\s*\{\s*align-items: flex-start/s, "the follow-up action and context must remain readable on narrow mobile screens");

assert.match(recentActivity, /item\.deadline_at/, "Today must show an explicitly recorded due date");

assert.match(recentActivity, /dependency_review_required === true/, "completed follow-ups that need dependency review must remain visible on Today");
assert.match(recentActivity, /This completed step needs another check/, "a completed follow-up awaiting dependency review must not be presented as an ordinary open task");
assert.match(recentActivity, /item\.dependency_review_required === true/, "dependency-review explanation must not depend on a particular closed-state spelling");
assert.match(recentActivity, /outstandingFollowUps\.slice\(0, 3\)/, "Today must keep the follow-up preview deliberately short");
assert.match(recentActivity, /outstandingFollowUps !== null && outstandingFollowUps\.length === 0/, "Today may show an empty follow-up state only after the complete saved list loads");
assert.match(recentActivity, /followUpsFailed/, "a failed follow-up read must remain visible instead of looking like an empty list");
assert.doesNotMatch(recentActivity, /result\.follow_ups\.slice/, "a last-visit delta must not be substituted for the complete unresolved follow-up list");
assert.match(recentActivity, /Care update corrected/, "completed corrections must remain visible in recent activity");
assert.match(home, /<LCRCurrentUnderstanding[\s\S]*?viewMode="today"/, "Today must render the authoritative care understanding in compact mode");
assert.match(understanding, /viewMode\?: "today" \| "complete"/, "the LCR component must distinguish the compact Home view from the complete record");
const assignableFetch = understanding.indexOf('getJSON("/caregiver-access/assignable-members")');
const registeredActionsFetch = understanding.indexOf('getJSON(`/registered-actions/');
const patternsFetch = understanding.indexOf('getJSON(`/change/patterns/');
const backgroundTasksStart = understanding.indexOf("const backgroundTasks = [");
const detailFetchGate = understanding.indexOf('viewMode === "complete" ? [', backgroundTasksStart);
const firstCareReady = understanding.indexOf("setLoading(false);", understanding.indexOf("setProjection(currentCare as CurrentCareProjection)"));
assert.ok(detailFetchGate >= 0 && assignableFetch > detailFetchGate && patternsFetch > detailFetchGate, "Today must not wait for complete-record-only caregiver and pattern queries");
assert.ok(firstCareReady > 0 && firstCareReady < registeredActionsFetch && registeredActionsFetch > backgroundTasksStart, "saved-action lifecycle retrieval must run after the first care projection is ready, without blocking it");
assert.match(understanding, /setRegisteredActionsLoading\(false\)/, "saved-action retrieval must settle its loading state");
assert.match(understanding, /isDecisionAlreadyActioned/, "Today must suppress a next-step recommendation already represented by a saved action");
assert.match(understanding, /registeredActionsLoading \|\| registeredActionsError/, "Today must not recommend a next step before saved-action retrieval is known");
assert.match(understanding, /\}, \[viewMode\]\);/, "the data-loading effect must rerun when the view mode changes");
assert.match(understanding, /if \(isCurrentRequest\(\)\) setChangesLoading\(false\)/, "the recent-change loading state must settle for the active request");
assert.match(understanding, /if \(isCurrentRequest\(\)\) setAssessmentLoading\(false\)/, "the assessment loading state must settle for the active request");

assert.match(understanding, /viewMode === "complete" && \(/, "detailed history and integrity panels must not render on Today");
const firstCompletePanel = understanding.indexOf('      {viewMode === "complete" && (');
const contextualNextStep = understanding.indexOf('      {showNextStep && !hasConfirmedEmptyRecord && (');
const secondCompletePanel = understanding.lastIndexOf('      {viewMode === "complete" && (');
assert.ok(firstCompletePanel >= 0 && contextualNextStep > firstCompletePanel && secondCompletePanel > contextualNextStep, "Today next steps must remain visible between complete-record-only panels");
assert.match(understanding, /href="\/workspace\/care-continuity\/clarification" className="lcr-text-action">\s*Review questions/, "Today clarification actions must open the dedicated caregiver clarification view");
assert.match(understanding, /href="\/workspace\/care-continuity\/clarification" className="solenos-care-primary-action">Review details to check/, "the contextual next step must open the same dedicated clarification workflow");
assert.match(experienceV2, /\.lcr-first-screen-card--attention \{ order: 1; \}/, "care attention must appear first in the Today sequence");
assert.match(experienceV2, /\.lcr-today-activity-slot \{ order: 2; \}/, "new activity and open follow-ups must immediately follow care attention");
assert.match(experienceV2, /\.lcr-today-quick-actions-slot \{ order: 3; \}/, "quick actions must follow the activity and follow-up panel");
assert.match(experienceV2, /\.lcr-first-screen-card--changes \{ order: 4; \}/, "longer change history must follow the immediate actions");
assert.match(experienceV2, /\.lcr-first-screen-card--overview \{ order: 5; \}/, "the care overview must be last in the Today sequence");

assert.match(understanding, /Your Care Record starts here/, "a confirmed empty record must explain the purpose of the record");
assert.match(understanding, /No care information to review yet/, "an empty record must not be presented as evidence that nothing needs attention");
assert.match(understanding, /href="\/workspace\/daily-care" className="solenos-care-primary-action"/, "empty Today state must offer an initial care update");
assert.match(understanding, /href="\/workspace\/documents" className="solenos-care-secondary-action"/, "empty Today state must offer document upload");
assert.match(understanding, /watchMissingInformation.length > 0/, "relevant missing information must be surfaced");
assert.match(understanding, /gap_reason\?: string \| null/, "the care summary must retain structured information-gap reasons");
assert.match(understanding, /case "not_provided": return "Not provided"/, "not-provided information must remain distinct from unrecorded information");
assert.match(understanding, /case "not_documented": return "Not recorded"/, "not-recorded information must have its own caregiver label");
assert.match(understanding, /case "outdated": return "May be out of date"/, "outdated information must not be collapsed into a generic missing state");
assert.match(understanding, /case "conflicting": return "Reports do not match"/, "conflicting information must retain its conflict classification");
assert.match(understanding, /case "inaccessible": return "Source unavailable"/, "inaccessible sources must not be represented as absent information");
assert.match(understanding, /case "unverified": return "Not verified"/, "unverified information must remain distinct from information that was not provided");
assert.match(understanding, /Information still to check:/, "the caregiver-facing missing-information summary must explain the kind of gap");
assert.match(understanding, /watchMissingInformation\.slice\(0, 2\)/, "Today must show more than one distinct information gap when several remain open");
assert.match(understanding, /uncertainties_and_conflicts: Array/, "unresolved uncertainty records must be included in the care assessment");
assert.match(understanding, /gap_reason\?: string \| null/, "unresolved uncertainty records must retain their persisted gap reason");
assert.match(understanding, /missingInformationReasonLabel\(otherUncertainties\[0\]\.gap_reason, otherUncertainties\[0\]\.epistemic_status\)/, "unresolved uncertainty must be described using its recorded epistemic state");
assert.match(understanding, /Reports that do not match:/, "unresolved disagreements must be named explicitly on Today");

assert.match(understanding, /const watchUncertainties = \(assessment\?\.uncertainties_and_conflicts \?\? \[\]\)\.filter\(isUnresolvedCareInformation\)/, "resolved disagreements must not remain in the current uncertainty summary");
assert.match(understanding, /const watchMissingInformation = \(assessment\?\.missing_information \?\? \[\]\)\.filter\(isUnresolvedCareInformation\)/, "resolved or otherwise closed details must not remain in the missing-information summary");assert.match(understanding, /Sol enOS has not treated one report as the final answer|SolenOS has not treated one report as the final answer/, "Today must not silently select one conflicting report");
assert.match(understanding, /href="\/workspace\/care-continuity\/clarification"/, "the current care summary opens the dedicated clarification view");
assert.match(clarificationView, /<ConflictResolutionPanel personId=\{personId\} careFacts=\{careFacts\} \/>/, "the dedicated clarification view owns the conflict-review workflow");
assert.match(understanding, /id=\{`lcr-care-item-/, "complete-record care details must expose stable evidence anchors");
assert.match(understanding, /viewMode === "today" \? `\/workspace\/care-continuity#lcr-care-item-/, "Today evidence links must open the matching complete-record item");
assert.match(understanding, /aria-label=\{\`View \$\{displayCurrentCareTitle\(item\)\} in Care information\`\}/, "repeated evidence links must remain distinguishable to screen-reader users");

assert.match(understanding, /hasConfirmedEmptyRecord/, "an empty record must only be declared when retrieval coverage is complete");
assert.match(understanding, /hasCompleteSourceCoverage/, "an empty record must require successful or empty results from every requested source");
assert.match(understanding, /hasIncompleteProjection/, "incomplete retrieval must not be treated as an empty record");
assert.match(understanding, /sourceFreshness\?\.reassessment_recommended/, "stale understanding warnings must remain visible on Today");
assert.match(understanding, /assessment\.coverage\.is_complete/, "Today must disclose incomplete assessment coverage");
assert.match(understanding, /retrieval_status\?: "available" \| "empty" \| "partial" \| "failed"/, "Today must consume explicit retrieval states rather than infer emptiness from an empty item list");
assert.match(understanding, /projection\.retrieval_status === "empty"/, "Today must require a confirmed empty retrieval before showing the first-visit empty state");
assert.match(understanding, /projection\.evidence_authorization_status === "failed"/, "Today must treat evidence authorization failure as incomplete care information");
assert.match(understanding, /projection\.evidence_lineage_status === "failed"/, "Today must treat failed evidence-lineage checks as incomplete care information");
assert.match(understanding, /function currentCareLineageNotice/, "Today and the full Care Record must explain when correction lineage is unknown or pending");
assert.match(understanding, /correction_lineage_unverified/, "a correction without a verified source relationship must not appear as applied");
assert.match(understanding, /event_currentness_unknown/, "an event with unchecked correction history must be visibly qualified");
assert.match(understanding, /enrichment_status\?: string \| null/, "Today must receive source enrichment failures separately from base-source reads");
assert.match(understanding, /setChangesLoading\(true\)/, "Today must track the recent-change query while it is running");
assert.match(understanding, /setAssessmentLoading\(true\)/, "Today must track the care-priority query while it is running");
assert.match(understanding, /changesLoading \? \(/, "an in-flight change query must not be shown as no recent changes");
assert.match(understanding, /assessmentLoading \? \(/, "an in-flight assessment must not be shown as no care priorities");
assert.match(understanding, /saved\.status === "not_assessed" && !saved\.assessment/, "a genuinely unassessed record must remain distinct from a failed retrieval");
assert.match(understanding, /Care priorities have not been reviewed yet\. Review the saved information/, "an unassessed record must offer a truthful explanation rather than a false empty state");
assert.match(understanding, /<Link href="\/workspace\/care-continuity" className="solenos-care-primary-action">Review care information<\/Link>/, "an unassessed record must provide a useful review destination");


assert.match(understanding, /Happened: \$\{formatWhen\(item\.occurred_at\)\}/, "Today must distinguish when care happened from when it was saved");
assert.match(understanding, /item\.time_provenance === "entry_time_defaulted" \|\| !item\.occurred_at \? "Event time not provided/, "missing event time must be explicit even when no provenance marker was supplied");
assert.match(understanding, /Change review saved \{formatWhen\(change\.created_at\)\}/, "change detection time must not be confused with the event comparison window");

assert.match(home, /<UpcomingAppointmentSummary \/>/, "Today must retain recorded appointment information");
assert.ok(home.indexOf("todayQuickActions={") < home.indexOf("<UpcomingAppointmentSummary />"), "appointments must remain ahead of the final care overview");
assert.match(home, /searchParams\.getAll\("prompt"\)/, "Companion deep links must inspect repeated prompt parameters");
assert.match(home, /promptValues\.length === 1/, "ambiguous repeated prompt parameters must not select one value silently");
assert.match(home, /params\.delete\("prompt"\)/, "malformed or repeated Companion prompt parameters must be removed from the URL");
assert.match(home, /history\.replaceState\(window\.history\.state/, "cleaning a malformed prompt must preserve the framework navigation state");
assert.match(home, /const prompt = rawPrompt\?\.trim\(\)\.slice\(0, 4000\)/, "a single Companion prompt must remain bounded before entering the input");
assert.match(home, /<Companion key=\{prompt\} home initialPrompt=\{prompt\} \/>/, "a Companion prompt must be opened within the shared Today shell");
assert.ok(home.indexOf('<LCRCurrentUnderstanding showNextStep viewMode="today" />') < home.indexOf('<section className="today-companion-entry"'), "a Companion deep link must not push the current care picture below the question workspace");
assert.ok(home.indexOf("<UpcomingAppointmentSummary />") < home.indexOf('<section className="today-companion-entry"'), "an optional Companion prompt must not displace upcoming appointments");
assert.doesNotMatch(home, /if\s*\(prompt\)\s*\{/, "a prompt query must not replace the Home shell");
assert.doesNotMatch(home, /When you’re ready, here are two ways to continue/, "the fixed two-action panel must not return");

assert.doesNotMatch(home, /FirstVisitWorkspaceRouter/, "Today must not depend on a second first-visit presentation router");
assert.doesNotMatch(home, /CognitiveWorkspace/, "first visits must not be forced through a separate capture-only route");
assert.match(understanding, /No care information recorded yet|first-empty/, "the shared LCR view must retain an explicit empty-record state");

assert.match(understanding, /showNextStep\?: boolean/, "contextual next steps must be opt-in for the Home surface");
assert.match(understanding, /immediateCareDecisions\.length > 0/, "saved immediate follow-ups must influence the next step");
assert.match(understanding, /clarificationCareDecisions\.length > 0 \|\| watchMissingInformation\.length > 0/, "uncertainty and relevant missing information must influence the next step");
assert.match(understanding, /importantCareDecisions\.length > 0 \|\| watchChanges\.length > 0/, "important changes must influence the next step");
assert.match(understanding, /linkedImportantCareDecisions\.slice\(0, 1\)/, "Today must surface one primary routine review item rather than a list of competing cards");
assert.match(understanding, /linkedImmediateCareDecisions\.slice\(0, 1\)/, "Today must surface one primary immediate concern");
assert.match(understanding, /Supporting information/, "the primary concern must expose its supporting information without another disclosure step");
assert.match(understanding, /A supporting care record could not be linked to this item/, "an unlinked priority must disclose the missing evidence link instead of implying the source was found");
assert.match(understanding, /Nothing in the information reviewed is marked for immediate attention/, "important review items must not be mislabeled as urgent");

assert.match(understanding, /Your Care Record starts here/, "a confirmed empty record must offer initial-record guidance");
assert.match(understanding, /refreshWholeRecord\(\)/, "failed or unavailable understanding must offer recovery rather than a fabricated action");
assert.match(understanding, /response\.person_id !== scopedPersonId/, "the LCR projection must be checked against the active care recipient");

assert.match(appointments, /appointment-workspaces\/preparation-brief\?window_days=90/, "appointments must use the existing persisted appointment contract");
assert.match(appointments, /Appointment information is unavailable/, "appointment retrieval failures must remain visible");
assert.match(appointments, /appointmentTime - now <= 24 \* 60 \* 60 \* 1000/, "appointments due within 24 hours must receive contextual prominence");
assert.match(companion, /initialPrompt\?\.trim\(\)\.slice\(0, 4000\)/, "all Companion entry points must bound prompt text");
assert.match(companion, /history\.replaceState\(window\.history\.state, '', nextUrl\)/, "consuming a Companion prompt must preserve Next.js navigation state");

console.log("PASS: Today, first-visit convergence, Companion prompt context, record-driven next steps and appointment failure states");
