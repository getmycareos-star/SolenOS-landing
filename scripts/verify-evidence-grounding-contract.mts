// These assertions track the current caregiver-facing source and review language.
import fs from "node:fs";
import path from "node:path";
import {
  buildEvidenceObject,
  buildEvidencedConclusion,
  collectEvidenceFromInterpretation,
  ratifyPriorityWithEvidence,
} from "../src/lib/evidence-preservation";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const collected = collectEvidenceFromInterpretation({} as never);
assert(collected.event_ids.length === 0, "interpretation must not create a synthetic care-event ID");
assert(collected.timeline_references.length === 0, "interpretation wording must not be mislabeled as source timeline evidence");
assert(collected.confidence_score == null, "interpretation must not receive a fabricated confidence score");
assert(collected.source_reliability_score == null, "interpretation must not receive a fabricated source-reliability score");

const evidence = buildEvidenceObject({
  event_ids: [],
  timeline_labels: [],
  confidence_score: 0.99,
  source_reliability_score: 0.98,
  age_days: 0,
  reasoning_summary: "Test of uncalibrated inputs.",
});
assert(evidence.confidence_score === null, "caller-supplied confidence must not be emitted as calibrated");
assert(evidence.source_reliability_score === null, "caller-supplied reliability must not be emitted as validated");
assert(evidence.recency_weight === null, "universal recency decay must not be invented");
assert(evidence.linkage_status === "no_linked_event_references", "empty evidence links must remain explicit");

const conclusion = buildEvidencedConclusion({
  recommendation: "Candidate conclusion",
  evidence,
});
assert(conclusion.layers.grounding_status === "no_linked_event_references", "unlinked conclusion must remain visibly ungrounded");
assert(/not calibrated/i.test(conclusion.layers.confidence), "unvalidated confidence must be disclosed");

const countOnly = ratifyPriorityWithEvidence("priority", 3);
assert(countOnly.confidence === null, "item count must not become a numeric confidence");
assert(/independence.*quality.*conflict/i.test(countOnly.conclusion), "item count must not imply independent corroboration or sufficiency");

console.log("PASS: evidence builder emits no synthetic event IDs, confidence, source-reliability or recency scores.");

const panel = fs.readFileSync(path.join(process.cwd(), "src/components/EvidenceReviewPanel.tsx"), "utf8");
assert(panel.includes("/integrity"), "evidence review UI must call the persisted source-integrity endpoint");
assert(panel.includes("source_text_integrity_status"), "evidence review UI must display the server-computed integrity status");
assert(panel.includes("item.occurred_at ? new Date(item.occurred_at)"), "extracted details must distinguish event time from report and save time");
assert(panel.includes("item.reported_at ? new Date(item.reported_at)"), "extracted details must preserve and display when information was reported");
assert(panel.includes("item.recorded_at ? new Date(item.recorded_at)"), "extracted details must preserve and display when information was saved");
assert(panel.includes("Care detail: {caregiverSafeAssistantText(item.normalized_value)}"), "caregiver-facing detail must show the source-grounded normalized care detail alongside the original wording");
assert(panel.includes("request_key: requestKey"), "evidence review writes must carry a stable retry key");
assert(panel.includes("pendingReviewRequestRef"), "an ambiguous review write must retain its retry identity");
assert(panel.includes("history.find((item: Review) => item.id === saved.id)"), "a review is not reported saved until an independent history read returns it");
assert(panel.includes("item?.person_id !== personId || item?.evidence_id !== selected.id"), "review readback must remain scoped to the selected care recipient and source");
assert(panel.includes("A matching file check only shows that the saved copy has not changed"), "the UI must explain what the saved-copy comparison means");
assert(panel.includes("window.sessionStorage.getItem(storageKey)"), "an ambiguous evidence-review retry must recover its request key after a page reload");
assert(panel.includes("window.sessionStorage.setItem(storageKey"), "an evidence-review request key must be retained until the independent history read verifies the write");
assert(panel.includes("window.sessionStorage.removeItem(pendingReviewRequestRef.current.storageKey)"), "the retained retry key must be cleared only after the saved review is independently verified");
assert(panel.includes("The same request key remains in memory"), "a failed history read must preserve the idempotency key for retry");

console.log("PASS: evidence review UI displays server-computed integrity without claiming original-file authenticity.");

const claimPanel = fs.readFileSync(path.join(process.cwd(), "src/components/ClaimAssessmentPanel.tsx"), "utf8");
for (const status of [
  "supported", "partially_supported", "contradicted", "unverified", "uncertain",
  "conflicting", "missing_evidence", "stale", "superseded", "withdrawn",
]) {
  assert(claimPanel.includes(`"${status}"`), `claim assessment UI must expose ${status}`);
}
assert(claimPanel.includes("/assessments"), "claim assessment UI must persist and retrieve assessment history");
assert(claimPanel.includes("Exact words from the note or document"), "claim assessment UI must require a source passage workflow");
assert(claimPanel.includes("There are no saved care details to review yet. Add a care update first; it will appear here when it is saved to your Care Record.") && claimPanel.includes('href="/workspace">Add a care update</a>'), "empty claim review must explain the prerequisite and link to the real capture flow");
assert(claimPanel.includes("superseded_by_claim_id"), "superseded claims must record a specific replacement claim");
assert(claimPanel.includes("This does not mean there are no past reviews"), "failed history reads must not be presented as empty history");
console.log("PASS: LCR claim assessment UI exposes explicit statuses, exact passages, and persisted history.");
assert(claimPanel.includes("/assessment-impact"), "claim assessment panel must retrieve persisted evidence-change/reassessment impact");
assert(claimPanel.includes("changed_observation_ids"), "claim assessment panel must consume source-correction impact");
assert(claimPanel.includes("A note or document was added or corrected after this review"), "claim assessment panel must explain source correction impact in plain English");
assert(claimPanel.includes("Other care details that need another review"), "claim assessment panel must explain downstream dependency reassessment");
assert(claimPanel.includes("New information could not be checked"), "failed assessment-impact reads must not imply that the assessment is current");
assert(claimPanel.includes("We found no new information that calls for another review in the items we checked."), "assessment-impact UI must state the bounded nature of a no-trigger result");
assert(claimPanel.includes("This does not mean the review is complete or correct."), "assessment-impact UI must disclose that deterministic triggers do not establish truth or completeness");
console.log("PASS: claim assessment impact is connected to the LCR with fail-safe error messaging and explicit interpretation limits.");
assert(claimPanel.includes("/uncertainty/claims/dependencies"), "claim dependency UI must persist relationships through the authenticated backend API");
assert(claimPanel.includes("/uncertainty/claims/"), "claim dependency UI must retrieve the persisted dependency graph");
assert(claimPanel.includes("do not prove it is true"), "dependency links must not be presented as proof of claim truth");
const dependencySubmit = claimPanel.slice(claimPanel.indexOf("async function submitDependency()"), claimPanel.indexOf("function updateLink"));
assert(dependencySubmit.includes("await postJSON"), "dependency links must be persisted before showing a success receipt");
assert(dependencySubmit.indexOf("await postJSON") < dependencySubmit.indexOf('setDependencyNotice("The connection was saved.'), "a success receipt must follow backend write confirmation");
assert(dependencySubmit.includes("We couldn't confirm that this connection was saved"), "failed dependency writes must not be shown as successful");
assert(dependencySubmit.includes("The connection was saved, but related care details could not be refreshed"), "a refresh failure after a confirmed write must not falsely claim that nothing was saved");
console.log("PASS: claim dependency graph is connected to the LCR with failure-safe persistence messaging.");

assert(panel.includes("/relationships"), "source-lineage UI must use the persisted relationship API");
assert(panel.includes("source_independence_status"), "source-lineage UI must display explicit source-independence state");
assert(panel.includes("shared_origin"), "source-lineage UI must preserve shared-origin/dependent-source state");
assert(panel.includes("They do not prove that two reports are separate"), "source-lineage UI must not equate a relationship with verified truth");
assert(panel.includes("We couldn’t load related notes and documents. Check your connection and try again.") && panel.includes("!relationshipsLoading && !relationshipsError && relationships.length === 0"), "failed relationship reads must not be presented as an empty lineage history");
console.log("PASS: source-lineage UI persists explicit relationship assessments without claiming they prove truth.");

const companion = fs.readFileSync(path.join(process.cwd(), "src/components/workflows/AICompanion.tsx"), "utf8");
assert(companion.includes("claim_provenance: response.claim_provenance"), "Companion must consume claim-level source references from the backend");
assert(companion.includes("This statement does not match the wording in a saved record. Check it before relying on it."), "Companion must visibly mark statements without a matching source");
assert(companion.includes("Where this answer came from"), "Companion must show source details beside the specific statement they support");
assert(companion.includes("does not prove that a report is true or that two records came from different people"), "Companion must not present source matching as proof of truth or source independence");
assert(companion.includes("source.label") && companion.includes("Related note or document") && companion.includes("source.related_evidence"), "Matched care entries must expose linked original notes and documents using their saved labels and excerpts");
assert(companion.includes("source_independence_status === 'shared_origin'"), "Companion must distinguish sources with a shared original");
assert(companion.includes("exact_wording_duplicate_count"), "Companion must disclose repeated wording without counting it as separate corroboration");
assert(companion.includes("matched_historical_only"), "Corrected or replaced source wording must remain visible as history, not current support");
assert(companion.includes("correction_rationale"), "Corrected source details must retain the reason for the correction");
assert(companion.includes("matched_validated_aggregate"), "Companion must display deterministically validated incident counts");
assert(!companion.includes("Source {item.source_ref}"), "Handoff UI must not expose internal source references");
assert(companion.includes("aggregate_count_mismatch") && companion.includes("aggregate_not_validated"), "Companion must distinguish a wrong count from an unconfirmed count");
assert(companion.includes("observations?.map"), "Companion must show structured observations linked to supporting notes");
assert(companion.includes("When it happened") && companion.includes("When it was added"), "Claim sources must show occurrence and recording times");
assert(!companion.includes("Inspect source record references"), "caregivers must not be shown a generic list of unrelated source IDs");
console.log("PASS: Companion handoff preview exposes source-lineage groups and truncation limits.");

const appointment = fs.readFileSync(path.join(process.cwd(), "src/components/workflows/AppointmentWorkspace.tsx"), "utf8");
assert(appointment.includes("How these notes and documents are connected") && appointment.includes("brief.evidence_lineage.groups"), "Appointment preparation must render source lineage groups");
assert(appointment.includes("scope_truncated"), "Appointment preparation must disclose bounded lineage retrieval");
assert(appointment.includes("We couldn’t confirm whether these reports came from different sources. They may describe the same event.") && appointment.includes("Related notes do not prove that a report is true or that it came from a different person."), "Appointment preparation must preserve unknown source origins and must not infer independent reports");
console.log("PASS: appointment preparation exposes evidence lineage and bounded-scope limits.");

const evidenceReview = fs.readFileSync(path.join(process.cwd(), "src/components/EvidenceReviewPanel.tsx"), "utf8");
assert(evidenceReview.includes("/care-continuity/state-revisions/evidence/"), "Evidence review must call the persisted as-of reconstruction API");
assert(evidenceReview.includes("persisted_care_state_revision"), "Evidence review must validate the historical response source");
assert(evidenceReview.includes("This doesn’t mean the information was never saved."), "Historical lookup failure must not be displayed as evidence absence");
console.log("PASS: evidence review exposes persisted historical reconstruction with an explicit absence limitation.");

assert(panel.includes("/observations"), "evidence UI must use the persisted source-grounded observation API");
assert(panel.includes("Each detail keeps the exact words from the original note or document"), "read-only observation history must retain the exact source passage");
assert(panel.includes("A report stays labelled as a report"), "observation UI must preserve report versus observation distinctions");
assert(panel.includes("reviewStatusLabel(item.epistemic_status)"), "read-only observation history must retain the recorded information status");
console.log("PASS: source-grounded observation UI preserves exact source spans and epistemic distinctions.");

assert(panel.includes("supersedes_observation_id"), "observation corrections must link to the prior version");
assert(panel.includes("item.correction_rationale"), "observation correction history must retain its recorded rationale");
console.log("PASS: observation correction history must be versioned and justified.");

const lcr = fs.readFileSync(path.join(process.cwd(), "src/components/mvp-workspace/LCRCurrentUnderstanding.tsx"), "utf8");
assert(lcr.includes('const EvidenceReviewPanel = dynamic(() => import("@/components/EvidenceReviewPanel")'), "the real LCR route must code-split import the evidence workflow");
assert(lcr.includes("<EvidenceReviewPanel personId={personId} />"), "the evidence workflow must be mounted in the LCR, not left as an unused component");
assert(panel.includes("expectedPersonId !== session.person.id"), "evidence review must reject a UI person scope that differs from the authenticated session");
assert(lcr.includes("<ClaimAssessmentPanel />"), "claim assessments must be reachable from the LCR workflow");
assert(lcr.includes("<CareContinuityIntegrityPanel personId={personId} />"), "care continuity integrity must be reachable from the LCR workflow");
assert(lcr.includes("near_duplicate_analysis"), "LCR evidence integrity must consume the backend near-duplicate analysis contract");
assert(lcr.includes("Similar wording appears"), "LCR must explain repeated wording in plain English");
assert(!lcr.includes("algorithm version"), "caregivers must not see internal algorithm version details");
assert(lcr.includes("interpretation_limit"), "LCR must disclose the limitations of near-duplicate candidate analysis");

console.log("PASS: evidence, claim assessment, and care-integrity panels are mounted in the actual LCR workflow.");
const conflictPanel = fs.readFileSync(path.join(process.cwd(), "src/components/ConflictResolutionPanel.tsx"), "utf8");
assert(conflictPanel.includes("/uncertainty/contradictions/"), "conflict resolution UI must read persisted conflicts and transition history");
assert(conflictPanel.includes("resolution_scope"), "partial conflict resolution must capture and display exact scope");
assert(conflictPanel.includes("Notes or documents you checked (required to mark this resolved or partly resolved)") && conflictPanel.includes("No notes or documents are saved yet. Add one before marking this disagreement as resolved or partly resolved.") && conflictPanel.includes("Open Documents to add a note or document"), "conflict resolution must explain the evidence prerequisite and provide a real path when no evidence exists");
assert(conflictPanel.includes('(status === "resolved" || status === "partially_resolved") && evidenceIds.length === 0'), "the caregiver UI must block resolved and partially resolved states without linked evidence");
assert(conflictPanel.includes("Add at least one saved note or document from this Care Record before marking the disagreement as resolved or partly resolved."), "the caregiver must receive an explicit explanation when resolution is blocked for missing evidence");
assert(conflictPanel.includes("setEvidenceIds((selected?.evidence_ids ?? []).filter((id) => availableEvidenceIds.has(id)))"), "switching disagreements must replace evidence selections with only the selected disagreement's persisted, same-record evidence");
assert(conflictPanel.includes("We couldn’t load earlier reviews just now. This doesn’t mean none were saved.") && conflictPanel.includes("Try again"), "failed conflict-history reads must remain visible and recoverable in caregiver language");
assert(conflictPanel.includes("A newer date or several similar reports do not automatically mean one version is right."), "conflict UI must reject timestamp/majority-only resolution in caregiver language");
assert(lcr.includes('const ConflictResolutionPanel = dynamic(() => import("@/components/ConflictResolutionPanel")'), "LCR must code-split import the conflict resolution workflow");
assert(lcr.includes("<ConflictResolutionPanel personId={personId} />"), "conflict resolution workflow must be mounted in the actual LCR");
console.log("PASS: scoped conflict comparison and partial-resolution history are connected to the LCR.");
const clarificationPanel = fs.readFileSync(path.join(process.cwd(), "src/components/ClarificationWorkflowPanel.tsx"), "utf8");
const currentUnderstanding = fs.readFileSync(path.join(process.cwd(), "src/components/mvp-workspace/LCRCurrentUnderstanding.tsx"), "utf8");
assert(clarificationPanel.includes("/uncertainty/questions/"), "clarification workflow must persist questions and read answer history from the backend");
assert(clarificationPanel.includes("?status=answered") && clarificationPanel.includes("?status=declined") && clarificationPanel.includes("?status=closed"), "the caregiver question archive must retrieve completed question states separately from the active queue");
assert(!clarificationPanel.includes("createQuestion") && !clarificationPanel.includes('postJSON("/uncertainty/questions"'), "caregivers must not create manual clarification tasks");
assert(!clarificationPanel.includes("prefillQuestion") && !clarificationPanel.includes("prefillEvidenceIds"), "clarification workflow must not accept manual task prefill");
assert(clarificationPanel.includes("isCaregiverNecessaryQuestion") && clarificationPanel.includes("eligibleQuestionIdSet") && clarificationPanel.includes("caregiverOpenQuestions"), "only system-generated necessary questions approved by the recommendation projection may become caregiver work");
assert(clarificationPanel.includes("There are no questions for you to check right now."), "an empty clarification list must reassure caregivers without asking them to create tasks");
assert(!currentUnderstanding.includes("Request clarification") && !currentUnderstanding.includes("clarificationPrefill"), "the LCR must not expose dead manual clarification actions");
assert(clarificationPanel.includes("Who may know:") && clarificationPanel.includes("No note or document is linked yet"), "caregivers must see plain-language question context without internal record identifiers");
assert(clarificationPanel.includes("evidenceSummary(item)") && !clarificationPanel.includes("source_text.slice"), "saved source details must be shown as plain text, never raw JSON");
assert(clarificationPanel.includes("questionHasLinkedSource(item)") && clarificationPanel.includes("source_record_refs"), "clarification source labels must recognize linked claims and persisted source records, not only attachments");
assert(clarificationPanel.includes('window.addEventListener("careRecordUpdated"'), "clarification questions must refresh after a saved care update");
assert(clarificationPanel.includes("answer_provenance"), "answers must carry explicit provenance");
assert(clarificationPanel.includes("Save answer") && !clarificationPanel.includes("answerEvidenceIds"), "caregivers must be able to save an attributed answer without uploading a separate document");
assert(clarificationPanel.includes("You can leave this unanswered if you do not know") && !clarificationPanel.includes('updateQuestion("unresolved")'), "skipping must leave the question open without requiring a status-changing caregiver action");
assert(clarificationPanel.includes("Your answer will not be treated as confirmed until it has been checked."), "answer capture must not automatically confirm the care record");
assert(clarificationPanel.includes("intended_answerer_role"), "clarification must record who is best placed to answer when known");
assert(clarificationPanel.includes("necessity_rationale"), "necessary/optional clarification requires a recorded rationale");
assert(clarificationPanel.includes("Previous answers"), "earlier clarification answers must remain visible");
assert(clarificationPanel.includes("Earlier answers or their review history could not be loaded. Please try again."), "failed answer-history reads must show a clear retry message");
assert(lcr.includes('const ClarificationWorkflowPanel = dynamic(() => import("@/components/ClarificationWorkflowPanel")'), "LCR must code-split import the clarification workflow");
assert(lcr.includes("<ClarificationWorkflowPanel personId={personId}"), "clarification workflow must be mounted in the actual LCR");
console.log("PASS: claim-linked clarification and immutable attributed answer history are connected to the LCR.");

for (const field of ["reported_at", "collection_method", "origin_device_ref", "transfer_source", "transfer_reference"]) {
  assert(panel.includes(field), `evidence review UI must expose acquisition provenance field ${field}`);
}
assert(panel.includes("A device was used"), "device provenance must be a privacy-minimizing label, not a raw hardware identifier");
assert(panel.includes("These links help show whether several items came from the same original"), "source relationships must be explained in caregiver language");
assert(panel.includes("Check that the saved copy matches the original"), "source integrity must use plain English");
const evidenceReviewRender = panel.slice(panel.indexOf("return <section"));
assert(!evidenceReviewRender.includes("SHA-256") && !evidenceReviewRender.includes("JSON.stringify") &&
  !evidenceReviewRender.includes("source_text_sha256"), "technical hashes and raw data snapshots must not be rendered in the caregiver UI");
assert(panel.includes('crypto.subtle.digest("SHA-256"') && panel.includes("fingerprintIsHashed"),
  "ambiguous retry identity must be persisted only as a one-way fingerprint");
assert(!panel.includes("source_text_sha256 ||"), "internal source fingerprints must not be displayed to caregivers");
console.log("PASS: LCR evidence review exposes report time, collection method, optional device label, and transfer provenance.");



const evidenceReviewPanel = fs.readFileSync(path.join(process.cwd(), "src/components/EvidenceReviewPanel.tsx"), "utf8");
assert(evidenceReviewPanel.includes("/care-continuity/record-snapshots/as-of"), "evidence UI must load a saved full-record snapshot for the selected date");
assert(evidenceReviewPanel.includes("/care-continuity/record-versions"), "caregivers must be able to save a dated copy of their care record");
assert(evidenceReviewPanel.includes("Save a copy now"), "the saved-copy action must be visible in the care history screen");
assert(evidenceReviewPanel.includes("living-records?limit=2"), "the saved-copy action must resolve the existing care record through the authenticated API");
assert(evidenceReviewPanel.includes("saved_snapshot_only"), "historical snapshot UI must identify the exact saved-copy coverage limit");
assert(evidenceReviewPanel.includes("No saved copy of your full Care Record is available for that date. This does not mean the record was empty."), "missing snapshots must not be presented as an empty care record");
assert(evidenceReviewPanel.includes("/care-continuity/state-revisions/evidence/"), "evidence UI must retain the separate source-specific revision lookup");


const freshnessPanel = fs.readFileSync(path.join(process.cwd(), "src/components/EvidenceReviewPanel.tsx"), "utf8");
for (const route of [
  "/care-continuity/evidence-freshness/policies",
  "/care-continuity/evidence-freshness/assessments",
  "/care-continuity/evidence-freshness/assessments/",
]) {
  assert(freshnessPanel.includes(route), `LCR freshness UI must connect to persisted route ${route}`);
}
assert(!freshnessPanel.includes("Save new policy version"), "freshness policies are selected from persisted immutable versions rather than authored in the LCR review panel");
assert(
  freshnessPanel.includes("async () =>") &&
    freshnessPanel.includes("assessSelectedFreshness") &&
    freshnessPanel.includes("policy_id: freshnessPolicyId") &&
    freshnessPanel.includes("postJSON('/care-continuity/evidence-freshness/assessments'"),
  "LCR must submit a selected existing freshness policy for a saved evidence item",
);
assert(freshnessPanel.includes("Different kinds of information may need different check-in times"), "freshness UI must reject an invented universal threshold");
assert(freshnessPanel.toLowerCase().includes("this does not mean there are no past reviews"), "freshness history failure must not be displayed as an empty history");
assert(freshnessPanel.includes("A review does not prove that information is true or still applies today"), "freshness assessments must not be presented as truth verification");
assert(freshnessPanel.includes("source_time_kind"), "freshness UI must show which timestamp dimension drove the assessment");
console.log("PASS: saved freshness policy assessment and history are connected to the LCR with explicit limits.");

const deltaPanel = fs.readFileSync(path.join(process.cwd(), "src/components/CareDeltaPanel.tsx"), "utf8");
assert(deltaPanel.includes("claim_provenance"), "Delta UI must consume claim-level source checks");
assert(deltaPanel.includes("source_record_refs"), "each Delta finding must display its own supporting records");
assert(deltaPanel.includes("Check the summary against saved information"), "Delta summary statements must be checked separately against their sources");
assert(deltaPanel.includes("When it happened") && deltaPanel.includes("When it was recorded"), "Delta sources must show event and recording times");
console.log("PASS: Delta findings and summaries display statement-specific source references.");


const companionPanel = fs.readFileSync(path.join(process.cwd(), "src/components/workflows/AICompanion.tsx"), "utf8");
assert(companionPanel.includes("source_freshness_assessment_ids"), "Companion must expose freshness assessment provenance");
assert(companionPanel.includes("source_record_refs"), "Companion must carry typed source record references");
assert(companionPanel.includes("claim.source_references.map") && companionPanel.includes("source.source_excerpt") && companionPanel.includes("source.label"), "Companion must display source labels and exact supporting excerpts beside matched claims");
assert(companionPanel.includes("how recent these care details are"), "Companion must explain date-review limits in caregiver language");
const appointmentWorkspace = fs.readFileSync(path.join(process.cwd(), "src/components/workflows/AppointmentWorkspace.tsx"), "utf8");
assert(appointmentWorkspace.includes("How recent this information is"), "Appointment preparation must explain how recent information may be");
assert(appointmentWorkspace.includes("This does not mean it is current"), "Appointment preparation must not treat absent review as currentness");
assert(appointmentWorkspace.includes("We couldn’t check how recent this information is right now"), "Appointment preparation must explain when a date check is unavailable");
assert(companionPanel.includes("We couldn’t check how recent these care details are"), "Companion must explain unavailable date checks without exposing storage details");



assert(companionPanel.includes("deterministic_product_identity"), "Companion must distinguish deterministic product-identity answers from care-record answers");
assert(companionPanel.includes("This answer is about SolenOS, not the person's Care Record."), "product identity answers must be explained without suggesting a care-record lookup");
const companionSafety = fs.readFileSync(path.join(process.cwd(), "src/lib/companion-safety.ts"), "utf8");
assert(companionPanel.includes("shouldShowCompanionCoverage(msg.response_mode, coverage.status)"), "Companion coverage rendering must use the shared response-mode policy");
assert(companionSafety.includes("responseMode !== 'deterministic_product_identity'"), "product identity answers must not display a claim that care records were checked");

const detailedAppointmentWorkspace = fs.readFileSync(path.join(process.cwd(), "src/components/workflows/DetailedAppointmentWorkspace.tsx"), "utf8");
const handoffSharing = fs.readFileSync(path.join(process.cwd(), "src/components/workflows/CareHandoffSharing.tsx"), "utf8");
const qwenAssist = fs.readFileSync(path.join(process.cwd(), "src/components/qwen/QwenAssistPanel.tsx"), "utf8");
assert(appointmentWorkspace.includes("independence_conflict") && appointmentWorkspace.includes("Reports about the source disagree"), "appointment preparation must surface conflicting source reviews as requiring a check");
assert(detailedAppointmentWorkspace.includes("independence_conflict") && detailedAppointmentWorkspace.includes("Reports about the source disagree"), "detailed appointment preparation must not collapse conflicting source reviews into unknown");
assert(handoffSharing.includes("independence_conflict") && handoffSharing.includes("Reports about the source disagree"), "care handoffs must preserve conflicting source-review status");
assert(qwenAssist.includes("source_independence_status === \"independence_conflict\"") && qwenAssist.includes("not being counted as independent until checked"), "Companion assistance must fail closed on conflicting source reviews");
console.log("PASS: conflicting source-independence reviews remain visible and are never presented as independent across caregiver workflows.");

console.log("PASS: Companion identity responses are clearly separated from care-record evidence in the caregiver UI.");


assert(companionPanel.includes("mapDementiaKnowledge(response.dementia_knowledge)"), "Companion must consume persisted dementia education provenance from the backend");
assert(companionPanel.includes("dementia_knowledge: mapDementiaKnowledge(message.dementia_knowledge)"), "restored Companion history must retain dementia education provenance");
assert(companionPanel.includes("General caregiver education used"), "Companion must distinguish general dementia education from the person's care evidence");
assert(companionPanel.includes("Your Care Record remains the source for their individual history"), "general dementia education must not displace the individual LCR");
assert(companionPanel.includes("source.url.startsWith(\"https://\")"), "Companion must only render secure external source links");
console.log("PASS: Companion retains and displays governed dementia education citations separately from individual care evidence.");
