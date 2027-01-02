import assert from "node:assert/strict";
import fs from "node:fs";

const page = fs.readFileSync("src/app/workspace/open-loops/page.tsx", "utf8");
const dailyAttentionQueue = fs.readFileSync("src/components/app-shell/TodayAttentionQueue.tsx", "utf8");
const careContinuity = fs.readFileSync("src/components/mvp-workspace/LCRCurrentUnderstanding.tsx", "utf8");
const appointmentWorkspace = fs.readFileSync("src/components/workflows/DetailedAppointmentWorkspace.tsx", "utf8");
const caregiverLanguage = fs.readFileSync("src/lib/caregiver-language.ts", "utf8");
const responsibilitiesPanel = fs.readFileSync("src/components/workflows/CareResponsibilitiesPanel.tsx", "utf8");
const careInformationPage = fs.readFileSync("src/app/workspace/care-continuity/page.tsx", "utf8");
const crossProductViews = [
  "src/app/workspace/daily-care/page.tsx",
  "src/app/workspace/appointments/page.tsx",
  "src/app/workspace/documents/page.tsx",
  "src/app/workspace/handoffs/page.tsx",
  "src/components/workflows/AICompanion.tsx",
].map((path) => fs.readFileSync(path, "utf8")).join("\n");
const allCareViews = page + "\n" + careContinuity;

const required: Array<[string, RegExp]> = [
  ["loads every persisted follow-up page before presenting the list", /async function loadAllOpenLoops\(\)[\s\S]*?limit=\$\{pageSize\}&offset=\$\{offset\}[\s\S]*?expectedCount[\s\S]*?records\.length > expectedCount[\s\S]*?records\.length === expectedCount/],
  ["rejects incomplete, duplicate or invalid follow-up pages instead of presenting partial history as complete", /seenIds\.has\(row\.id\)[\s\S]*?could not be fully retrieved[\s\S]*?larger than the available page limit/],
  ["loads the canonical situation-understanding assessment", /getJSON\("\/care-continuity\/situation-understanding"\)/],
  ["keeps partial source failures visible", /Promise\.allSettled\([\s\S]*?if \(!nextLoops && !nextAssessment\)/],
  ["refreshes a missing or stale assessment through the existing endpoint", /status === "not_assessed"[\s\S]*?reassessment_recommended === true[\s\S]*?postJSON\("\/care-continuity\/situation-understanding\/reassess"/],
  ["does not use an assessment belonging to another person", /nextAssessmentResponse\.assessment\.person_id === personId/],
  ["refreshes when a care record is changed or the caregiver returns", /careRecordUpdated[\s\S]*?window\.addEventListener\("focus"/],
  ["ignores stale refresh responses after a newer refresh starts", /const requestSequence = \+\+refreshSequence\.current[\s\S]*?const isCurrentRequest = \(\) =>[\s\S]*?requestSequence === refreshSequence\.current[\s\S]*?if \(!isCurrentRequest\(\)\) return/],
  ["invalidates in-flight refreshes when the follow-up page unmounts", /active = false;[\s\S]*?refreshSequence\.current \+= 1/],
  ["records the caregiver response against the existing loop type", /if \(\["awaiting_response", "follow_up"\]\.includes\(loop\.loop_type\)\)[\s\S]*?postJSON\(`\/open-loops\/\$\{encodeURIComponent\(loop\.id\)\}\/responses`, updatePayload\)[\s\S]*?else[\s\S]*?postJSON\(`\/open-loops\/\$\{encodeURIComponent\(loop\.id\)\}\/outcomes`, updatePayload\)/],
  ["submits the exact displayed loop version with caregiver response and outcome updates", /const updatePayload = \{[\s\S]*?expected_version: loop\.version[\s\S]*?postJSON\(`\/open-loops\/\$\{encodeURIComponent\(loop\.id\)\}\/responses`, updatePayload\)/],
  ["submits the exact displayed loop version with caregiver action notes", /function recordAction[\s\S]*?\/actions[\s\S]*?expected_version: loop\.version/],
  ["refreshes after stale decisions and explains that the caregiver must review the latest details", /const staleVersion = error instanceof ApiResponseError[\s\S]*?await refresh\(\)[\s\S]*?review the latest details before trying again/],
  ["reuses the same idempotency key when a caregiver update response is uncertain", /pendingUpdateKeys\.current\[loop\.id\][\s\S]*?pending\?\.signature === signature \? pending\.key : crypto\.randomUUID\(\)/],
  ["clears the pending update key only after the saved view refreshes", /await refresh\(\)[\s\S]*?delete pendingUpdateKeys\.current\[loop\.id\]/],
  ["preserves the caregiver report draft after an uncertain save", /onUpdate\(loop, updateText\.trim\(\)\)[\s\S]*?\.catch\(\(\) => \{ \/\* Keep the exact report text available for a safe retry\. \*\//],
  ["states that a caregiver update is not a verified outcome", /Your update was saved\. SolenOS has not marked this as resolved\./],
  ["fails closed when the update cannot be confirmed", /The update could not be confirmed\. Nothing has been marked resolved\./],
  ["discloses bounded or incomplete source coverage", /assessmentIsBounded[\s\S]*?Some saved care information is missing or has not been checked/],
  ["shows evidence status and incomplete history beside LCR care changes", /item\.evidence_status[\s\S]*?item\.history_completeness[\s\S]*?Some earlier care information may be missing/],
  ["shows linked follow-up status and outcome in both care views", /item\.linked_follow_up_outcome_status[\s\S]*?caregiverStatusLabel/],
  ["renders the four explicit attention classifications", /needs_attention_now[\s\S]*?important_to_address[\s\S]*?can_wait_with_documented_basis[\s\S]*?needs_clarification/],
  ["separates immediate attention, important non-immediate matters, monitoring and clarification", /<h2>Needs attention now<\/h2>[\s\S]*?<h2>Important to address<\/h2>[\s\S]*?<h2>Being monitored<\/h2>[\s\S]*?<h2>Needs clarification<\/h2>/],
  ["maps persisted follow-up states to caregiver-facing progress labels", /function lifecycleLabel/],
  ["shows completed items whose prerequisites changed as needing review", /dependency_review_required[\s\S]*?return "Needs review"/],
  ["explains why a completed item needs review before downstream work continues", /isCompletedDependencyReview[\s\S]*?This completed step needs another check[\s\S]*?another care step is waiting/],
  ["explains review of an active responsibility without implying it is complete", /This care responsibility needs another check[\s\S]*?This review does not mark it complete[\s\S]*?Confirm this responsibility still applies/],
  ["submits caregiver confirmation of a still-valid completion to the dependency review endpoint", /function reviewDependency[\s\S]*?review-dependency[\s\S]*?expected_version: loop\.version[\s\S]*?idempotency_key: idempotencyKey/],
  ["maps information waits from persisted loop types", /awaiting_response[\s\S]*missing_information[\s\S]*professional_input[\s\S]*unconfirmed_outcome/],
  ["maps action waits from persisted loop types", /pending_action[\s\S]*follow_up[\s\S]*pending_decision/],
  ["shows progress only after a response or outcome is recorded", /response_evidence\.length > 0[\s\S]*outcome_evidence\.length > 0[\s\S]*return "In progress"/],
  ["lists cancelled follow-ups separately and shows the cancellation reason", /No longer relevant[\s\S]*cancellation_reason/],
  ["keeps resolved follow-ups separate from cancelled items", /Items marked as resolved/],
  ["shows lifecycle status separately from urgency", /Status: \{lifecycleLabel\(loop\)\}/],
  ["shows linked notes and documents", /Related notes and documents[\s\S]*?uniqueEvidenceIds/],
  ["reads the appointment ID from the persisted Open Loop projection", /appointment_id\?: string \| null/],
  ["shows appointment lineage in the caregiver-facing follow-up card", /Related to a saved appointment/],
  ["explains that appointment follow-ups remain connected to the visit history", /Related appointment[\s\S]*?connected to a saved appointment and its history/],
  ["passes a linked follow-up review date into its card", /review_at: loop\.review_at/],
  ["labels a due review as requested rather than as a future date", /Check-in requested/],
  ["records caregiver actions without marking the concern resolved", /function recordAction[\s\S]*?postJSON\("\/open-loops\/" \+ encodeURIComponent\(loop\.id\) \+ "\/actions"[\s\S]*?The concern has not been marked as resolved\./],
  ["does not expose a second general-purpose follow-up writer", /function shareUpdate[\s\S]*?const updatePayload =[\s\S]*?postJSON\(`\/open-loops\/\$\{encodeURIComponent\(loop\.id\)\}\/responses`, updatePayload\)[\s\S]*?postJSON\(`\/open-loops\/\$\{encodeURIComponent\(loop\.id\)\}\/outcomes`, updatePayload\)/],
  ["reassesses saved follow-ups before refreshing the page", /postJSON\("\/open-loops\/reassess"/],
  ["loads all follow-up event and occurrence history pages", /loadAllLoopRecords<LoopHistoryEvent>[\s\S]*?\/history[\s\S]*?loadAllLoopRecords<LoopOccurrence>[\s\S]*?\/occurrences/],
  ["uses offset pagination and rejects duplicate or incomplete history pages", /async function loadAllLoopRecords[\s\S]*?offset=\$\{page \* pageSize\}[\s\S]*?seenIds\.has\(row\.id\)[\s\S]*?rows\.length < pageSize/],
  ["distinguishes unavailable saved context from a genuinely empty context list", /contextOptionsUnavailable[\s\S]*?Saved care sources could not be loaded[\s\S]*?No additional saved care sources were found/],
  ["distinguishes unavailable evidence from a genuinely empty eligible-evidence list", /evidenceOptionsUnavailable[\s\S]*?Saved evidence could not be loaded[\s\S]*?No eligible saved evidence was found/],
  ["does not present assignment options as empty when caregiver access lookup fails", /assignableMembersUnavailable[\s\S]*?Family assignment options could not be loaded[\s\S]*?disabled=\{assignableMembersUnavailable\}/],
];

for (const [label, pattern] of required) {
  assert.match(allCareViews, pattern, `Follow-ups contract missing: ${label}`);
}

assert.match(page, /scopeSequenceRef\.current \+= 1[\s\S]*?setLoops\(\[\]\)/, "recipient changes invalidate follow-up mutations and clear the old record");
assert.match(page, /async function loadHistory[\s\S]*?if \(!isCurrentScope\(\)\) return/, "follow-up history responses from a previous recipient cannot repopulate the new record");
assert.match(page, /item\.category === "needs_attention_now" \? "Needs attention now"[\s\S]*?item\.category === "important_to_address" \? "Important to address"/, "the card label preserves the difference between immediate and important non-immediate matters");
assert.doesNotMatch(page, /followup-status/, "follow-up cards avoid repeated internal status text");
const openLoopCreateWrites = page.match(/postJSON\("\/open-loops",/g) ?? [];
assert.equal(openLoopCreateWrites.length, 1, "event-derived follow-ups must use one canonical create writer");
assert.match(page, /async function createFollowUp\(item: AttentionDecision\)[\s\S]*?if \(\(item\.source !== "events" && item\.source !== "persisted_change"\) \|\| !item\.record_id\) return;[\s\S]*?postJSON\("\/open-loops",\s*\{[\s\S]*?source_type: item\.source,[\s\S]*?source_id: item\.record_id,[\s\S]*?idempotency_key: idempotencyKey/s, "follow-up creation must remain bound to a persisted source record and retry-safe");
assert.doesNotMatch(page, /function createLoop/, "do not add a second general-purpose follow-up writer");
assert.match(page, /!loop && \(item\.source === "events" \|\| item\.source === "persisted_change"\) && item\.record_id/, "persisted change candidates must expose the same explicit Add a follow-up action");
assert.match(page, /item\.evidence_status/, "follow-up cards must expose evidence status separately from care significance");
assert.match(page, /item\.history_completeness/, "follow-up cards must disclose incomplete history");
assert.match(page, /Who is following up:[\s\S]*?loop\?\.owner_label/, "follow-up cards must show who is responsible or say no one is assigned");
assert.match(page, /item\.source === "open_loop_records" \? caregiverSourceText\(item\.title\) : caregiverSafeGeneratedText\(item\.title\)/, "caregiver-written follow-up titles retain their exact wording while generated titles are screened");
assert.match(page, /title: caregiverSafeGeneratedText\(item\.title\)/, "new follow-ups must not persist an internal generated title");
assert.match(page, /rawDescriptionLines[\s\S]*?safeDescriptionLines[\s\S]*?safeDescriptionLines\.length === rawDescriptionLines\.length[\s\S]*?The reason needs to be checked against the original care information/, "generated follow-up explanations must be caregiver-safe before persistence; rejected text must not be stored raw");
assert.match(page, /reasonLines\.length > 0[\s\S]*?No reason was recorded for this follow-up yet\./,
  "a follow-up must explain its reason or say plainly when no reason was recorded");
assert.match(page, /reasonCandidates\.length > 0[\s\S]*?The explanation could not be shown clearly/,
  "filtered follow-up reasons must remain visible as unavailable rather than disappearing");

assert.match(page, /Last updated:[\s\S]*?loop\?\.updated_at/, "follow-up cards must show the last saved update when available");

assert.match(page, /caregiverSafeGeneratedText\(line\)/, "system-generated follow-up reasons must be filtered before display");
assert.match(page, /loopHistoryLoadFailed/, "a failed follow-up history read must be tracked separately from an empty history");
assert.match(page, /We couldn’t check which follow-ups have been resolved just now\. Your last saved list remains visible\./, "a failed history read must not be presented as no resolved follow-ups");
assert.match(page, /We couldn’t check what can wait or needs a check-in just now/, "a failed attention assessment must not be presented as an empty monitoring list");
assert.match(page, /We couldn’t check which details need clarification just now/, "a failed attention assessment must not be presented as no clarification needed");


assert.match(page, /const unclassifiedFollowUpItems: AttentionDecision\[\] = unclassifiedLoops\.map\([\s\S]*?category: "needs_clarification"[\s\S]*?We do not yet have enough information to tell whether this needs action or can wait/, "unclassified saved follow-ups must remain explicitly unassessed rather than being represented as safe to wait");
assert.match(page, /<h2>Being monitored<\/h2>[\s\S]*?categorized\.monitored\.map\([\s\S]*?<h2>Needs clarification<\/h2>[\s\S]*?unclassifiedFollowUpItems\.map\(/, "unclassified follow-ups must appear in Needs clarification, not Being monitored");
assert.doesNotMatch(page, /<h2>Being monitored<\/h2>[\s\S]*?unclassifiedLoops\.map\(/, "Being monitored must contain only items with an explicit documented basis to wait");
assert.doesNotMatch(page, /action_status: loop\.status/, "Open Loop lifecycle status must not be copied into the independent action-status dimension");
assert.doesNotMatch(page, /linkedToSavedFollowUp/, "a linked Open Loop must not suppress the care-attention classification from the latest assessment");
assert.match(page, /const needsAttentionNow = unique\(care\?\.needs_attention_now \|\| \[\]\)[\s\S]*?const needsAttentionNowKeys = new Set\(needsAttentionNow\.map\(decisionKey\)\)[\s\S]*?const importantToAddress = unique\(care\?\.important_to_address \|\| \[\]\)[\s\S]*?filter\(\(item\) => !needsAttentionNowKeys\.has\(decisionKey\(item\)\)\)/, "linked follow-ups retain separate assessment-derived priority categories and immediate matters win if a source is duplicated");
assert.match(page, /const unclassifiedLoops = linkedLoops\.filter\(\(loop\) => !allAttention\.some\(\(item\) =>[\s\S]*?item\.source === loop\.source_type && item\.record_id === loop\.source_id/, "only loops with no matching assessed source may enter the unclassified clarification group");
assert.match(page, /item\.action_status === "not_recorded"/, "follow-up cards must distinguish missing action records from completed actions");
assert.match(caregiverLanguage, /outcome_unknown: "Outcome not recorded"/, "an unknown follow-up outcome must not be described as resolved");
assert.ok(page.includes('title="Things that still need attention"'), "unresolved care matters must use the plain-language page heading");
assert.ok(page.includes("These are care matters that remain unresolved"), "caregiver copy must explain what follow-ups are based on");
assert.match(careContinuity, /item\.evidence_status[\s\S]*?item\.history_completeness[\s\S]*?Some earlier care information may be missing/, "LCR important changes must show evidence status and incomplete history");
assert.match(careContinuity, /item\.linked_follow_up_outcome_status[\s\S]*?caregiverStatusLabel/, "LCR important changes must show the linked follow-up outcome");


assert.match(careContinuity, /Only items that may need your attention appear here[\s\S]*?This is not a diagnosis/, "Care priorities must remain a short, non-diagnostic current summary");
assert.match(careContinuity, /These are changes or things that are still unclear in the saved care history[\s\S]*?not automatically tasks[\s\S]*?Needs attention page/, "monitoring signals must remain distinct from the follow-up workflow");
assert.match(careContinuity, /href="\/workspace\/open-loops"[\s\S]*?See Follow-ups/, "Care priorities must link to the dedicated Follow-ups page");
assert.match(careContinuity, /href="\/workspace\/open-loops"[\s\S]*?See Follow-ups/, "Changes to keep an eye on must link to the dedicated Follow-ups page");

assert.match(page, /function TaskContextExpectationsPanel/,
  "each linked responsibility must expose the shared task, context and expectations editor");
assert.match(page, /if \(!expanded \|\| record\) return;/,
  "task context and evidence options must load lazily rather than issuing requests for every collapsed card");
assert.match(page, /expected_revision: record\?\.revision \?\? null/,
  "caregiver outcome edits must use optimistic revision control");
assert.match(page, /evidence-options\?limit=75/,
  "the expectation editor must offer saved, person-scoped evidence choices");
assert.match(page, /Related care information[\s\S]*?Add saved care context[\s\S]*?care events, questions, contradictions, handoffs and related care records/,
  "caregivers must select readable context across the saved care record rather than type internal source IDs");
assert.match(page, /context-options\?limit=100[\s\S]*?contextOptions\.slice\(0, showAllContextOptions \? 100 : 30\)/,
  "the editor must offer bounded, expandable context options across all supported LCR source families");
assert.match(page, /inheritedContextRefs\.some[\s\S]*?disabled=\{inherited \|\|/,
  "automatically inherited source links must remain attached and cannot be mistakenly removed as manual selections");
assert.match(page, /sourceTimeLabel\(source\.occurred_at, source\.recorded_at, source\.scheduled_at, source\.event_time_text\)/,
  "context source selection must distinguish observed, reported, scheduled and saved times");
assert.doesNotMatch(page, /Use source type followed by a colon and its saved ID/,
  "internal source identifiers must not be exposed as a caregiver workflow");
assert.match(page, /contextRefs\.length >= 50/,
  "the context editor must enforce the backend's maximum source-reference count");
assert.match(page, /status === "satisfied" && !item\.evidence_ids\.length/,
  "an outcome cannot be marked supported without explicit saved evidence");
assert.match(page, /window\.addEventListener\("careRecordUpdated", refreshTaskContext\)/,
  "task context must refresh after Daily Care, Companion and document writes");
assert.match(responsibilitiesPanel, /window\.addEventListener\("careRecordUpdated", refresh\)/,
  "cross-product responsibility summaries must refresh when the LCR changes");
assert.match(responsibilitiesPanel, /requestSequence\.current[\s\S]*?personId !== getPersonId\(\)[\s\S]*?caregiverId !== getCaregiverId\(\)/,
  "late responsibility board responses must not cross caregiver or care-recipient scopes");
assert.match(responsibilitiesPanel, /resetForPersonChange[\s\S]*?setItems\(\[\]\)[\s\S]*?setTotal\(0\)/,
  "the previous care recipient's responsibilities must clear immediately on a scope switch");
assert.match(responsibilitiesPanel, /dependencies\?\.map/,
  "the shared responsibility summary must show prerequisite status");
assert.match(responsibilitiesPanel, /owner_assignment_active === false/,
  "the shared responsibility summary must flag an inactive assigned caregiver");
assert.match(careInformationPage, /<CareResponsibilitiesPanel \/>/,
  "the central Care Record must surface the shared responsibility intelligence layer");
assert.match(crossProductViews, /CareResponsibilitiesPanel/,
  "Daily Care, Appointments, Documents, Handoffs and Companion must consume the same responsibility board");

assert.ok(dailyAttentionQueue.includes("const expectedVersion = item.version;") && !dailyAttentionQueue.includes("assigned_caregiver_id: null"), "delegation must not release a responsibility in a separate write before creating the recipient-accepted transfer");
assert.ok(dailyAttentionQueue.includes("The existing assignment remains recorded until the receiving caregiver explicitly accepts"), "recovery delegation must explain that the old assignment remains in force until acceptance");
assert.ok(dailyAttentionQueue.includes("Your current access allows review but not booking-status changes"), "read-only caregivers must be told why appointment booking controls are unavailable");
assert.ok(dailyAttentionQueue.includes("can_update_booking?: boolean;") && dailyAttentionQueue.includes('item.source === "appointment" && item.can_update_booking && <>'), "appointment booking controls must be gated by the backend-derived permission");
assert.ok(dailyAttentionQueue.includes('"/appointment-workspaces/appointments/" + encodeURIComponent(item.id) + "/booking-status"'), "appointment booking updates must use the authoritative booking lifecycle endpoint");
assert.ok(dailyAttentionQueue.includes('status: "confirmed", expected_revision: item.version') && dailyAttentionQueue.includes("confirmation_method: appointmentConfirmationMethod") && dailyAttentionQueue.includes("confirmed_at: new Date().toISOString()"), "provider confirmation must include the current appointment revision and attributable confirmation evidence");
assert.ok(dailyAttentionQueue.includes("SolenOS did not contact the clinic or independently verify the booking"), "caregiver-reported booking confirmation must not be represented as independent provider verification");
assert.ok(dailyAttentionQueue.includes("Record provider confirmation") && dailyAttentionQueue.includes("Record booking requested") && dailyAttentionQueue.includes("Record booking cancelled") && dailyAttentionQueue.includes("Record not booked"), "appointment booking lifecycle actions must be reachable from the daily queue");
assert.ok(dailyAttentionQueue.includes("respite_handoff") && dailyAttentionQueue.includes("Respite support request"), "temporary respite requests must appear as a distinct daily queue source");
assert.ok(dailyAttentionQueue.includes("/caregiver-handoffs/") && dailyAttentionQueue.includes("/not-delivered") && dailyAttentionQueue.includes("completion_evidence"), "respite accept, decline, completion and non-delivery actions must use persisted handoff lifecycle endpoints");
assert.ok(dailyAttentionQueue.includes("Decline request") && dailyAttentionQueue.includes("Record respite completed") && dailyAttentionQueue.includes("Report not delivered"), "respite actions must be available directly from the daily queue with required evidence");
assert.ok(dailyAttentionQueue.includes("appointment_coverage") && dailyAttentionQueue.includes("Appointment coverage"), "family appointment coverage commitments must appear as a distinct daily queue source");
assert.ok(dailyAttentionQueue.includes("/caregiver/adaptation/appointments/") && dailyAttentionQueue.includes("/respond") && dailyAttentionQueue.includes("/complete") && dailyAttentionQueue.includes("/withdraw"), "appointment coverage accept, decline, completion and withdrawal must use persisted lifecycle endpoints");
assert.ok(dailyAttentionQueue.includes("Record coverage completed") && dailyAttentionQueue.includes("Accept coverage") && dailyAttentionQueue.includes("Decline"), "incoming appointment coverage actions must be reachable from the daily queue");
assert.ok(dailyAttentionQueue.includes("appointment_outcome_review") && dailyAttentionQueue.includes("Appointment outcome review"), "pending appointment outcome proposals must be represented as a distinct daily review source");
assert.ok(dailyAttentionQueue.includes('item.source === "appointment_outcome_review"') && dailyAttentionQueue.includes("Original caregiver wording"), "appointment outcome reviews must preserve the source wording and link caregivers to the original appointment workflow");
assert.ok(dailyAttentionQueue.includes("function validWorkloadSummary(") && dailyAttentionQueue.includes("!validWorkloadSummary(response.workload_summary)"), "the queue must reject missing or malformed workload projection data instead of silently displaying stale or incomplete counts");
assert.ok(dailyAttentionQueue.includes("setWorkloadSummary(response.workload_summary);"), "initial and subsequent queue responses must both hydrate the workload projection");
assert.ok(dailyAttentionQueue.includes("setWorkloadSummary(response.workload_summary);"), "initial queue refresh must hydrate the workload projection instead of leaving the summary blank until an action occurs");
assert.ok(dailyAttentionQueue.includes("The priority projection currently covers") && !dailyAttentionQueue.includes("Partial projection: showing"), "partial projection counts must not be described as the number of rows currently visible on the page");
assert.ok(dailyAttentionQueue.includes("Preserve the last successfully loaded page during an ordinary refresh"), "a failed refresh must preserve the last successfully loaded attention items");
assert.ok(dailyAttentionQueue.includes("A failed refresh must never turn previously visible work into an empty queue"), "refresh failure must not silently erase outstanding work");
assert.ok(dailyAttentionQueue.includes("const refreshPerson = () => {") && dailyAttentionQueue.includes("window.addEventListener(\"personIdChanged\", refreshPerson)"), "changing care recipient must trigger a scope-safe refresh");
assert.ok(dailyAttentionQueue.includes("requestSequence.current += 1;") && dailyAttentionQueue.includes("Invalidate every in-flight request synchronously before React schedules"), "care-recipient changes must invalidate in-flight responses before they can repopulate the previous scope");
assert.ok(dailyAttentionQueue.includes("setItems([]); setCount(null); setHasMore(false); setSources({});"), "changing care recipient must clear the previous person queue");
assert.ok(dailyAttentionQueue.includes("No empty state is being assumed. Try again."), "a failed initial queue request must not be represented as no outstanding work");
assert.ok(dailyAttentionQueue.includes("repeated an item across pages"), "pagination must reject repeated source identities across loaded pages");
assert.match(dailyAttentionQueue, /if \(append && count !== null && response\.count !== count\)[\s\S]*?count changed while pages were being loaded/, "pagination must stop and request a refresh when the outstanding queue count changes between pages");
assert.ok(dailyAttentionQueue.includes("{!loading && !error && hasMore && ("), "the Load more control must be hidden after a pagination consistency error until the first page is refreshed");
assert.ok(dailyAttentionQueue.includes("item.can_close ? <button") && dailyAttentionQueue.includes("Record outcome"), "Open Loop completion must remain gated by backend verification and otherwise record an outcome");
assert.match(dailyAttentionQueue, /const STATE_LABELS[\s\S]*?due_today: "Due today"[\s\S]*?due_soon: "Due soon"[\s\S]*?overdue: "Overdue"[\s\S]*?awaiting_review: "Awaiting review"[\s\S]*?waiting_for_another_person: "Waiting for another person"[\s\S]*?blocked_by_missing_information: "Blocked by missing information"[\s\S]*?in_progress: "In progress"/, "the daily queue must render explicit human-readable attention states instead of raw backend codes");
assert.match(dailyAttentionQueue, /item\.ownership_status === "pending_acceptance"[\s\S]*?Proposed to you · not yet accepted[\s\S]*?item\.ownership_status === "waiting_for_acceptance"[\s\S]*?Waiting for[\s\S]*?Not assigned/, "the daily queue must distinguish pending acceptance, waiting for a recipient, and unassigned ownership");
assert.match(dailyAttentionQueue, /count !== null[\s\S]*?outstanding[\s\S]*?No outstanding follow-ups or reminders were found in the connected sources/, "the interface must distinguish a real empty result from a failed queue request");

console.log("FOLLOW_UPS_UI_CONTRACT=PASS");
console.log(`Assertions=${required.length + 8}`);
console.log("Scope=frontend source contract; not a browser or deployed-system test");

assert.match(page, /Pages use immutable creation order[\s\S]*?displayOrdered[\s\S]*?deadline_at[\s\S]*?setLoops\(displayOrdered\)/,
  "caregiver priority ordering is restored only after the complete paginated list has been retrieved");

assert.match(page, /response\.count !== expectedCount[\s\S]*?changed while it was being loaded/,
  "follow-up pagination must fail visibly if the collection changes between pages");

assert.match(appointmentWorkspace, /const latestLoop = await getJSON\('\/open-loops\/' \+ encodeURIComponent\(loopId\)\)[\s\S]*?patchJSON\('\/open-loops\/' \+ encodeURIComponent\(loopId\)[\s\S]*?expected_version: expectedVersion/, "appointment follow-up edits must use the latest persisted version");
assert.match(appointmentWorkspace, /if \(item\.status === 'Done'[\s\S]*?const expectedVersion = loopVersion[\s\S]*?\/outcomes[\s\S]*?expected_version: expectedVersion/, "appointment completion must use the version returned by the preceding saved write");
assert.match(appointmentWorkspace, /const staleFollowUp = error instanceof ApiResponseError[\s\S]*?changed after it was shown[\s\S]*?Refresh the care record/, "stale appointment follow-up conflicts must tell the caregiver to refresh and review");

assert.match(page, /function lifecycleNextStepLabel/, "every follow-up state must map to a plain next step");
assert.match(page, /What needs to happen first[\s\S]*?blocking_prerequisites[\s\S]*?not yet confirmed complete/, "blocked follow-ups must explain which care step is still outstanding");
assert.equal((page.match(/<AttentionCard/g) ?? []).length, (page.match(/onReviewDependency=\{reviewDependency\}/g) ?? []).length, "every caregiver follow-up category must wire the dependency review action");
assert.match(page, /const linkedLoops = loops\.filter\(\(loop\) =>[\s\S]*?loop\.dependency_review_required/, "completed matters awaiting dependency review must remain visible in Needs attention");
assert.match(page, /Next step: \{lifecycleNextStepLabel\(loop\)\}/, "follow-up cards must display the next step beside the current status");
assert.match(page, /No action is needed unless new information changes this/, "resolved follow-ups must not create unnecessary work");
assert.match(page, /Ask the person who may know, or add the information when it becomes available/, "missing-information follow-ups must explain a practical next step");

assert.match(page, /loop\?\.priority_reasons/, "saved follow-up reasons must be included in the caregiver explanation");
assert.match(page, /What information is missing/, "follow-ups that need clarification must show the missing information section");
assert.match(page, /caregiverSafeGeneratedText\(detail\)/, "missing-information details must pass through the caregiver language boundary");
assert.match(page, /The specific information needed has not been recorded yet/, "missing-information states must not invent details");

assert.match(page, /records\.length > expectedCount[\s\S]*?count did not match the records returned/, "follow-up pagination must reject more rows than the API reports, including a zero-count response with rows");

assert.match(page, /requires_source_review/, "healthcare follow-ups must disclose when linked evidence is withdrawn or unavailable");
assert.match(page, /A linked note or document is missing or withdrawn/, "source withdrawal must be explained in plain caregiver language");
assert.match(page, /Historical follow-up notes remain saved/, "source withdrawal must not erase the historical follow-up");

assert.match(page, /review_blocked/, "healthcare follow-ups must expose source quality or reliability review blocks");
assert.match(page, /Source review found this note may be insufficient/, "adverse evidence reviews must be explained without treating the source as current support");
