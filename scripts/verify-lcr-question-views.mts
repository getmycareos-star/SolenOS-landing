import assert from "node:assert/strict";
import fs from "node:fs";

const navigation = fs.readFileSync("src/lib/workspace-navigation.ts", "utf8");
const questionNav = fs.readFileSync("src/components/mvp-workspace/CareInformationQuestionNav.tsx", "utf8");
const currentView = fs.readFileSync("src/app/workspace/care-continuity/page.tsx", "utf8");
const historyView = fs.readFileSync("src/app/workspace/timeline/page.tsx", "utf8");
const temporalReconstruction = fs.readFileSync("src/components/mvp-workspace/TemporalReconstructionPanel.tsx", "utf8");
const dependencyQueue = fs.readFileSync("src/components/mvp-workspace/DependencyReassessmentQueue.tsx", "utf8");
const changesView = fs.readFileSync("src/app/workspace/care-continuity/changes/page.tsx", "utf8");
const clarificationView = fs.readFileSync("src/app/workspace/care-continuity/clarification/page.tsx", "utf8");
const followUpsView = fs.readFileSync("src/app/workspace/open-loops/page.tsx", "utf8");
const styles = fs.readFileSync("src/app/workspace/experience-design-system-v2.css", "utf8");
const currentUnderstanding = fs.readFileSync("src/components/mvp-workspace/LCRCurrentUnderstanding.tsx", "utf8");
const careRecordOverview = fs.readFileSync("src/components/app-shell/CareRecordOverview.tsx", "utf8");
const evidenceReview = fs.readFileSync("src/components/EvidenceReviewPanel.tsx", "utf8");
const integrityPanel = fs.readFileSync("src/components/CareContinuityIntegrityPanel.tsx", "utf8");
const safetyIncident = fs.readFileSync("src/components/mvp-workspace/SafetyIncidentPanel.tsx", "utf8");

for (const id of ["current-understanding", "care-history", "changes", "clarification", "follow-ups"]) {
  assert.match(navigation, new RegExp(`id: "${id}"`), `question navigation includes ${id}`);
}
assert.match(questionNav, /aria-label="Five views of the care record"/);
assert.match(questionNav, /aria-current=\{active \? "page" : undefined\}/);
assert.match(questionNav, /aria-label=\{item\.label\}/);
assert.match(questionNav, /PRIMARY_CARE_INFORMATION_NAVIGATION\.map/);
assert.match(questionNav, /hashchange/);

assert.match(currentView, /CareInformationQuestionNav activeId="current-understanding"/);
assert.match(currentView, /<summary>More care details<\/summary>/);
assert.match(currentView, /additionalCareDetailsOpen \? \(/);
assert.match(currentView, /const CareResponsibilitiesPanel = dynamic/);
assert.match(currentView, /const MedicationContinuityPanel = dynamic/);
assert.match(currentView, /<CareResponsibilitiesPanel \/>/);
assert.match(currentView, /<MedicationContinuityPanel \/>/);

assert.match(currentView, /<LCRCurrentUnderstanding \/>/);
assert.match(historyView, /CareInformationQuestionNav activeId="care-history"/);
assert.match(historyView, /<TemporalReconstructionPanel \/>/);
assert.match(currentUnderstanding, /<DependencyReassessmentQueue \/>/);
assert.match(dependencyQueue, /Reviews required after a care correction/);
assert.match(dependencyQueue, /completing a review does not automatically restore/);
assert.match(dependencyQueue, /Confirm dependent record remains current/);
assert.match(dependencyQueue, /Reject dependent record/);
assert.match(dependencyQueue, /person-wide safety barrier/);
assert.match(dependencyQueue, /system_reconciliation_required/);
assert.match(dependencyQueue, /This is a caregiver review outcome, not independent verification/);
assert.match(dependencyQueue, /It must not be treated as a current accepted record/);
assert.match(dependencyQueue, /postJSON\(/);
assert.match(dependencyQueue, /rationale\.length < 8/);
assert.match(styles, /\.dependency-reassessment-actions/);
assert.match(temporalReconstruction, /event_as_of: eventDate\.toISOString\(\)/);
assert.match(temporalReconstruction, /precision === "date"/);
assert.match(temporalReconstruction, /precision === "approximate"/);
assert.match(temporalReconstruction, /recorded_as_of: recordedDate\.toISOString\(\)/);
assert.match(temporalReconstruction, /Events added later are kept out of the earlier record view/);
assert.match(temporalReconstruction, /Recorded events with no event time/);
assert.match(temporalReconstruction, /Stored event timestamp not used for chronology because its precision is unverified/);
assert.match(temporalReconstruction, /Linked evidence records:/);
assert.match(temporalReconstruction, /Event-time source:/);
assert.match(temporalReconstruction, /Narrow the time window to inspect a smaller period/);
assert.match(temporalReconstruction, /events_occurred_by_event_cutoff_but_recorded_later/);
assert.match(temporalReconstruction, /Past state could not be reconstructed/);
assert.match(temporalReconstruction, /Historical state unavailable/);
assert.match(temporalReconstruction, /candidate_scan_truncated/);
assert.match(temporalReconstruction, /revision_scan_truncated/);
assert.match(temporalReconstruction, /response\.person_id !== personId/);
assert.match(styles, /\.timeline-temporal-reconstruction/);
assert.match(styles, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
assert.match(historyView, /daily-care\/intelligence\/history/);
assert.match(historyView, /occurred_at/);
assert.match(historyView, /recorded_at/);
assert.match(historyView, /<dt>Reported by<\/dt>/);
assert.match(historyView, /<dt>Added by<\/dt>/);
assert.match(historyView, /currentCaregiverId/);
assert.match(historyView, /event\.created_by_caregiver_id === currentCaregiverId \? "You"/);
assert.match(historyView, /event\.reported_by_caregiver_id === currentCaregiverId \? "You"/);
assert.match(historyView, /event\.reported_by_caregiver_id/);
assert.match(historyView, /lcrFields\.reported_by_label/);
assert.doesNotMatch(historyView, /lcrFields\.original_author/);
assert.match(historyView, /event\.created_by_caregiver_id/);
assert.match(historyView, /Document uploaded by/);
assert.match(historyView, /event\.uploaded_by_caregiver_id/);
assert.match(historyView, /source_type === "correction"/);

assert.match(changesView, /CareInformationQuestionNav activeId="changes"/);
assert.match(changesView, /PersonalBaselineMonitoringPanel/);
assert.match(changesView, /BehaviouralIntelligencePanel/);
assert.match(changesView, /ChangeIntelligencePanel/);
assert.match(changesView, /CareChangeHistoryPanel/);
assert.match(changesView, /const PersonalBaselineMonitoringPanel = dynamic/);
assert.match(changesView, /const BehaviouralIntelligencePanel = dynamic/);
assert.match(changesView, /const ChangeIntelligencePanel = dynamic/);
assert.match(changesView, /personIdChanged/);
assert.match(changesView, /onAction=\{\(\) => setLoadVersion/);
assert.match(changesView, /does not by itself prove why it happened/);

assert.match(clarificationView, /CareInformationQuestionNav activeId="clarification"/);
assert.match(clarificationView, /ClarificationWorkflowPanel personId=\{personId\}/);
assert.match(clarificationView, /ConflictResolutionPanel personId=\{personId\}/);
assert.match(clarificationView, /EvidenceReviewPanel personId=\{personId\}/);
assert.match(clarificationView, /const ClarificationWorkflowPanel = dynamic/);
assert.match(clarificationView, /const ConflictResolutionPanel = dynamic/);
assert.match(clarificationView, /const EvidenceReviewPanel = dynamic/);
assert.match(clarificationView, /evidenceOpen \? <EvidenceReviewPanel personId=\{personId\} \/>/);
assert.match(clarificationView, /personIdChanged/);
assert.match(clarificationView, /onAction=\{\(\) => setLoadVersion/);
assert.match(clarificationView, /keeps competing accounts visible/);

assert.match(followUpsView, /CareInformationQuestionNav activeId="follow-ups"/);
assert.match(followUpsView, /Needs attention now/);
assert.match(followUpsView, /Resolved/);
assert.match(followUpsView, /No longer relevant/);

assert.match(styles, /\.lcr-question-nav/);
assert.match(styles, /@media \(max-width: 900px\)[\s\S]*?\.lcr-question-nav/);
assert.match(styles, /\.lcr-question-view__section/);
assert.match(currentUnderstanding, /This record reflects the care information saved here/);
assert.match(currentUnderstanding, /type LCRFiveViews =/);
assert.match(currentUnderstanding, /function LCRFiveViewsPanel/);
assert.match(currentUnderstanding, /<LCRFiveViewsPanel data=\{projection\?\.views\} \/>/);
for (const label of ["What we know", "What happened", "What changed", "What is uncertain", "What needs follow-up"]) {
  assert.ok(currentUnderstanding.includes(label), `five-view panel includes ${label}`);
}
assert.match(currentUnderstanding, /Caregiver-reported; not independently verified/);
assert.match(currentUnderstanding, /This follow-up needs review because related care information was corrected/);
assert.match(currentUnderstanding, /This view is incomplete/);
assert.match(currentUnderstanding, /Previously recorded:/);
assert.match(currentUnderstanding, /Now recorded:/);
assert.match(currentUnderstanding, /Saved in:/);
assert.match(currentUnderstanding, /Linked source records:/);
assert.match(currentUnderstanding, /Original source:/);
assert.match(currentUnderstanding, /Reported by:/);
assert.match(currentUnderstanding, /Saved by:/);
assert.match(currentUnderstanding, /recorded_by_caregiver_id/);
assert.doesNotMatch(currentUnderstanding, /Reported by: \{caregiverSafeGeneratedText\(source\.source_label\)/);
assert.match(currentUnderstanding, /Source: \{caregiverSafeGeneratedText\(source\.source_label\)/);
assert.match(currentUnderstanding, /Saved by: \{item\.recorded_by_caregiver_id/);
assert.match(currentUnderstanding, /Reported by: \{item\.reported_by_caregiver_id/);
assert.doesNotMatch(currentUnderstanding, /reported_by_caregiver_id \? "another caregiver" : caregiverSafeGeneratedText\(item\.source_label\)/);

assert.match(careRecordOverview, /Reported by: \{item\.reported_by_caregiver_id \? caregiverSafeGeneratedText\(item\.reported_by_label\)/);
assert.match(careRecordOverview, /Saved by: \{item\.recorded_by_caregiver_id/);
assert.match(careRecordOverview, /Source: \{caregiverSafeGeneratedText\(item\.source_label\)/);
assert.doesNotMatch(careRecordOverview, /Reported by: \{caregiverSafeGeneratedText\(item\.source_label\)/);
assert.match(evidenceReview, /Reported by[\s\S]{0,250}selected\.reported_by_label/);
assert.match(evidenceReview, /Added by[\s\S]{0,250}selected\.uploaded_by_caregiver_id/);
assert.match(integrityPanel, /Reported by: \{caregiverSafeGeneratedText\(item\.reported_by_label\)/);
assert.match(integrityPanel, /Source: \{caregiverSafeGeneratedText\(item\.source_label\)/);
assert.match(integrityPanel, /recorded_by_caregiver_id/);
assert.match(integrityPanel, /Saved by: \{item\.recorded_by_caregiver_id/);
assert.match(safetyIncident, /reporter_kind: reporterKind/);
assert.match(safetyIncident, /Reported by: \{incident\.reported_by_caregiver_id/);
assert.doesNotMatch(safetyIncident, /record\.observer_caregiver_id \|\| record\.created_by_caregiver_id/);
assert.match(safetyIncident, /Saved by: \{recorderName\}/);
assert.match(safetyIncident, /incident\.reported_by_label/);


console.log("LCR question-view contract passed: five shared destinations, dedicated current/history/changes/clarification/follow-up views, responsive navigation, source-preserving history, and explicit uncertainty/conflict review.");
