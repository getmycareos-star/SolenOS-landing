/**
 * Regression guard for the caregiver-facing change-intelligence integration.
 *
 * This is an architecture/contract check, not a browser or production test.
 * It ensures the panel remains a view of persisted backend assessments and
 * fails visibly rather than fabricating findings when the API is unavailable.
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const panel = fs.readFileSync(path.join(root, "src/components/mvp-workspace/ChangeIntelligencePanel.tsx"), "utf8");
const situationResponse = fs.readFileSync(path.join(root, "src/components/mvp-workspace/SituationResponsePanel.tsx"), "utf8");
const api = fs.readFileSync(path.join(root, "src/api/change-intelligence.ts"), "utf8");
const historyPanel = fs.readFileSync(path.join(root, "src/components/mvp-workspace/CareChangeHistoryPanel.tsx"), "utf8");
const lcr = fs.readFileSync(path.join(root, "src/components/mvp-workspace/LCRCurrentUnderstanding.tsx"), "utf8");
const timeline = fs.readFileSync(path.join(root, "src/app/workspace/timeline/page.tsx"), "utf8");
const dailyCapture = fs.readFileSync(path.join(root, "src/components/workflows/StructuredDailyCapture.tsx"), "utf8");
const caregiverLanguage = fs.readFileSync(path.join(root, "src/lib/caregiver-language.ts"), "utf8");
const baselinePanel = fs.readFileSync(path.join(root, "src/components/mvp-workspace/PersonalBaselineMonitoringPanel.tsx"), "utf8");
const behaviouralPanel = fs.readFileSync(path.join(root, "src/components/mvp-workspace/BehaviouralIntelligencePanel.tsx"), "utf8");
const designSystemCss = fs.readFileSync(path.join(root, "src/app/workspace/experience-design-system-v2.css"), "utf8");

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

for (const contract of [
  ["panel lists persisted changes within its person scope", /listPersistedChanges\(undefined, 100, 0, personId\)/],
  ["panel lists persisted patterns within its person scope", /listPersistedPatterns\(undefined, 100, 0, personId\)/],
  ["panel loads persisted care situations within its person scope", /listPersistedSituations\(personId\)/],
  ["caregiver trajectory decisions are explicit and evidence-linked", /transitionSituationState\(situation\.id, targetState, reason, evidenceIds, personId\)/],
  ["caregiver-facing status controls and history are present", /Status shared by caregiver[\s\S]*Earlier updates/],
  ["care situation source details can be loaded", /getPersistedSituationDetail\(situationId, personId\)/],
  ["care situation linked records are reviewable", /Review related notes and documents[\s\S]*source_records\.map/],
  ["caregiver status history is visible", /state_history/],
  ["panel is bound to the displayed person", /export function ChangeIntelligencePanel\(\{ personId \}: \{ personId: string \}\)/],
  ["panel reloads when the displayed person changes", /\}, \[personId\]\);/],
  ["completed Daily Care processing refreshes persisted change assessments", /window\.addEventListener\("careRecordUpdated", refreshAfterSavedCareUpdate\)/],
  ["automatic refresh reads saved assessments without running a second reconciliation", /refreshAfterSavedCareUpdate[\s\S]*?listPersistedChanges\(undefined, 100, 0, personId\)[\s\S]*?listPersistedPatterns\(undefined, 100, 0, personId\)[\s\S]*?listPersistedSituations\(personId\)/],
  ["caregiver change panel removes its refresh listener on unmount", /window\.removeEventListener\("careRecordUpdated", refreshAfterSavedCareUpdate\)/],
  ["stale person responses are discarded", /personIdRef\.current !== personId/],
  ["older change assessments can be loaded", /Load earlier changes/],
  ["older patterns can be loaded", /Load earlier changes/],
  ["panel offers an explicit saved-assessment refresh", /Check for updates/],
  ["manual refresh is visibly in progress", /Checking for updates…/],
  ["panel keeps backend reassessment available for deliberate refresh", /reassessPersistedChangeIntelligence\(personId\)/],
  ["resolved decisions are restricted to cessation/disappearance with complete coverage", /\["cessation", "disappearance"\][\s\S]*?baseline_coverage_status === "covered"[\s\S]*?current_coverage_status === "covered"[\s\S]*?changeStatus\(change\.id, "resolved"\)/],
  ["historical assessments remain visible", /setChanges\(changeRows\)/],
  ["inactive reviews remain in the care history", /Earlier review/],
  ["change explanations use the caregiver-safe change language filter", /caregiverSafeChangeText\(change\.explanation\)/],
  ["change source details are user-reviewable", /See the notes and documents/],
  ["pattern source details are user-reviewable", /Review notes and updates/],
  ["missing earlier information is not proof an event did not happen", /Some earlier care information may be missing\. That does not mean the event did not happen\./],
  ["failed loads are exposed as an error state", /role="alert"/],
  ["empty state does not claim no changes occurred", /This does not mean nothing changed/],
] as const) {
  const matches = contract[1] instanceof RegExp ? contract[1].test(panel) : contract[1];
  assert(matches, `Missing UI contract: ${contract[0]}`);
}
assert(!/\bconfidence\b/i.test(panel), "uncalibrated model confidence must not be displayed in caregiver-facing change intelligence");
assert(/monitoring_dimensions\?: string\[\]/.test(baselinePanel), "canonical backend monitoring dimensions must be consumed when available");
assert(/dimensionsForRow\(row\)\.includes\(dimension\.id\)/.test(baselinePanel), "monitoring records must use canonical dimension mapping");
assert(/Array\.isArray\(row\.monitoring_dimensions\)/.test(baselinePanel), "an explicit empty backend dimension list must remain unclassified rather than falling back to guesses");
assert(/Other care information/.test(baselinePanel), "unclassified monitoring records must remain visible instead of disappearing");
assert(/Some details do not fit the sections above[\s\S]*?guessing where they belong/.test(baselinePanel), "unclassified monitoring records must disclose taxonomy limitations");
assert(/fall\(\?:s\|en\)\?\(\?! asleep\)/.test(fs.readFileSync(path.join(root, "src/lib/baseline-intelligence-engine/contract-constants.ts"), "utf8")), "ordinary falling asleep language must not be classified as a mobility fall");
assert(!/changes\.slice\(0,\s*8\)/.test(panel), "change history must not be silently truncated to eight rows");
assert(!/patterns\.slice\(0,\s*8\)/.test(panel), "pattern history must not be silently truncated to eight rows");

assert(/classification\?: string/.test(historyPanel), "persisted Delta classifications must reach caregiver history");
assert(/claim_supported === true/.test(historyPanel), "only positively supported claims may be presented as established changes");
assert(/potential_worsening: "May be getting worse"/.test(historyPanel), "possible worsening must remain qualified");
assert(/potential_improvement: "May be improving"/.test(historyPanel), "possible improvement must remain qualified");
assert(/potential_resolution: "May no longer be happening"/.test(historyPanel), "possible resolution must remain qualified");
assert(/source_reference_status === "partial"/.test(historyPanel), "partial source matching must be disclosed");
assert(/Review available source details/.test(historyPanel), "review-only findings must expose available source records");
for (const [term, expected] of [
  ["potential_worsening", "May be getting worse"],
  ["potential_improvement", "May be improving"],
  ["potential_resolution", "May no longer be happening"],
  ["recurring", "Happening again"],
] as const) {
  assert(caregiverLanguage.includes(`${term}: "${expected}"`), `caregiver label for ${term} must preserve uncertainty`);
}


for (const [message, pattern] of [
  ["CIDE decisions are loaded from the person-scoped backend API", /listCideDecisions\(personId\)/],
  ["the panel displays operational care decisions from persisted records", /What may need attention/],
  ["urgent findings are announced assertively", /role=\{urgent \? "alert" : "group"\}/],
  ["urgent findings retain an immediate-action label", /case "immediate_safety_concern": return "Immediate safety concern"/],
  ["the caregiver can record that a decision was reviewed", /caregiver_response", "acknowledged"/],
  ["the caregiver can record a planned action", /action_planned", "planned"/],
  ["the caregiver can record an action actually taken", /action_taken", "completed"/],
  ["decision outcome history remains visible", /Earlier updates \(\{decision\.outcomes\.length\}\)/],
  ["decision lifecycle controls require a caregiver explanation", /Explain what has changed before updating this concern/],
  ["partial and full resolution use saved linked evidence", /decision_partially_resolved[\s\S]*?decision\.evidence_ids/],
  ["a resolved concern can be reopened without deleting history", /decision_reopened/],
  ["decision outcomes are written through the backend API", /recordCideDecisionOutcome\(decision\.id/],
  ["decision results refresh after a saved care update without a second reconciliation", /refreshAfterSavedCareUpdate[\s\S]*?refreshCideDecisions\(false\)/],
]) {
  assert(pattern.test(panel), "Missing CIDE caregiver interface contract: " + message);
}
for (const [message, pattern] of [
  ["CIDE decisions have a person-scoped list endpoint", /change\/cide\/\$\{personId\}\/decisions\?limit=100/],
  ["CIDE evaluation uses the deterministic backend endpoint", /change\/cide\/\$\{personId\}\/evaluate/],
  ["decision outcomes use the person-scoped backend endpoint", /change\/cide\/\$\{personId\}\/decisions\//],
]) {
  assert(pattern.test(api), "Missing CIDE API contract: " + message);
}

const initialLoadStart = panel.indexOf("useEffect(() => {");
const initialLoadEnd = panel.indexOf("  return (", initialLoadStart);
assert(initialLoadStart >= 0 && initialLoadEnd > initialLoadStart, "initial persisted assessment load must exist");
const initialLoad = panel.slice(initialLoadStart, initialLoadEnd);
assert(
  !/reassessPersistedChangeIntelligence\(\)/.test(initialLoad)
    && !/evaluateCideDecisions\(personId\)/.test(initialLoad),
  "opening the LCR must read persisted assessments without triggering a write/reassessment",
);
assert(
  /async function refreshSavedAssessments\(\)[\s\S]*?await reassessPersistedChangeIntelligence\(personId\)/.test(panel),
  "reassessment must be available only through the explicit refresh action",
);

assert(!/recordObservationCoverage|submitCoverage|Save observation coverage|lcr-coverage-editor|<form\b/.test(panel), "observation coverage cannot be independently submitted from this panel");

for (const [source, pattern, label] of [
  [historyPanel, /care-delta\/runs/, "saved Delta history must come from the backend"],
  [historyPanel, /offset=\$\{runs\.length\}/, "older saved comparisons must be paginated from the backend"],
  [historyPanel, /Load earlier comparisons/, "caregivers must be able to retrieve older saved comparisons"],
  [historyPanel, /change\.certainty === "supported"/, "only supported changes may be promoted"],
  [historyPanel, /change\.evidence_supported === true/, "promoted changes require source evidence"],
  [historyPanel, /change\.claim_supported === true/, "promoted changes require affirmative backend claim support"],
  [historyPanel, /change\.source_record_refs\.length > 0/, "promoted changes require linked source records"],
  [historyPanel, /What still needs checking/, "uncertain findings must remain visible as uncertain"],
  [historyPanel, /Reports that differ/, "conflicting reports must remain visible"],
  [historyPanel, /const comparisonCurrent = freshnessStatus === "current"/, "only explicitly current source history may be promoted"],
  [historyPanel, /const confirmed = comparisonCurrent \? changes\.filter\(supported\) : \[\]/, "stale or unchecked comparisons must not be presented as supported changes"],
  [historyPanel, /const needsReview = comparisonCurrent \? changes\.filter/, "all findings from stale or unchecked comparisons must remain review-only"],
  [historyPanel, /SolenOS could not confirm that the source history for this comparison is current/, "unchecked source freshness must be disclosed to caregivers"],
  [timeline, /<CareChangeHistoryPanel personId=\{personId\} \/>/, "saved comparisons must appear in the dedicated Care Timeline"],
  [timeline, /<ChangeIntelligencePanel personId=\{personId\} \/>[\s\S]*?<CareChangeHistoryPanel personId=\{personId\} \/>/, "persisted change intelligence and Delta history must appear together in the historical view"],
  [lcr, /<section className="lcr-record-section" aria-labelledby="lcr-current-understanding-heading">[\s\S]*?<h2 id="lcr-current-understanding-heading">\{viewMode === "today" \? "Current care picture" : "Your Care Record"\}<\/h2>[\s\S]*?<section className="lcr-first-screen-summary" aria-label="Care at a glance">/, "Today and the full Care Record share the same current-understanding projection"],
  [historyPanel, /if \(!personId\) return null/, "history must wait for a scoped care record"],
]) {
  assert(pattern.test(source), "Missing persisted care-change contract: " + label);
}

assert(
  /function requirePersonId\(requestedPersonId\?\: string\)[\s\S]*?requestedPersonId !== activePersonId/.test(api),
  "Change intelligence requests must reject a person id outside the active caregiver session",
);
assert(
  /getJSON\(\`\/change\/changes\/\$\{personId\}/.test(api),
  "Change listings must be read from the authoritative backend API",
);
assert(
  /new URLSearchParams\(\{ limit: String\(limit\), offset: String\(offset\) \}\)/.test(api),
  "change and pattern history reads must support server-side pagination",
);
assert(
  /getJSON\(\`\/change\/patterns\/\$\{personId\}/.test(api),
  "Pattern listings must be read from the authoritative backend API",
);
assert(
  /getJSON\(\`\/change\/situations\/\$\{personId\}/.test(api),
  "Care situations must be read from the authoritative backend API",
);
assert(
  /getJSON\(\`\/change\/situations\/\$\{personId\}\/\$\{encodeURIComponent\(situationId\)\}\/detail\`/.test(api),
  "Situation evidence details must be read from the person-scoped backend API",
);
assert(
  /postJSON\(\s*\`\/change\/situations\/\$\{personId\}\/\$\{encodeURIComponent\(situationId\)\}\/state\`/.test(api),
  "Caregiver trajectory updates must use the person-scoped backend API",
);
assert(
  /postJSON\(\`\/change\/changes\/reassess\?person_id=\$\{personId\}/.test(api),
  "Reassessment must invoke the backend, not the local pattern mock",
);
assert(
  !/runPatternEngine|runPatternIntelligence|resetPatternIntelligenceStore/.test(panel),
  "The live panel must not synthesize findings with the local pattern-intelligence store",
);

assert(
  !/CareDeltaPanel|deltaAutoInput|care-delta\/reconcile/.test(dailyCapture),
  "Daily Care must not launch a second browser-side Delta reconciliation; the persisted backend worker owns the authoritative processing path",
);
assert(
  /window\.dispatchEvent\(new Event\('careRecordUpdated'\)\)/.test(dailyCapture),
  "a confirmed Daily Care save must refresh the existing persisted LCR projections",
);
assert(
  /deltaCompleted = \["completed", "not_applicable"\]\.includes\(execution\.delta_reconciliation \|\| ""\)/.test(dailyCapture)
    && /longitudinalProcessingCompleted = \["completed", "not_applicable"\]\.includes\(execution\.longitudinal_processing \|\| ""\)/.test(dailyCapture),
  "change intelligence must remain unavailable until Delta and longitudinal processing are complete",
);


assert(
  baselinePanel.includes('/change/baselines/${encodeURIComponent(personId)}/comparison'),
  "personal baseline monitoring must read the person-scoped persisted comparison endpoint",
);
assert(
  /filter\(\(row\) => row\.is_active === true\)/.test(baselinePanel),
  "caregiver-facing monitoring must show only current active baseline and change projections",
);
assert(
  /coverage_status === "covered"[\s\S]*?history_completeness === "complete"/.test(baselinePanel),
  "baseline completeness must require both covered observations and complete history",
);
assert(
  /There are not enough earlier notes to compare with yet[\s\S]*?does not mean nothing has changed/.test(baselinePanel),
  "missing baseline must never be presented as evidence of stability",
);
assert(
  /careRecordUpdated/.test(baselinePanel) && /removeEventListener/.test(baselinePanel),
  "baseline monitoring must refresh after saved care changes and clean up listeners",
);
assert(
  /<PersonalBaselineMonitoringPanel personId=\{personId\} \/>/.test(timeline),
  "the personal baseline overview must appear in the persisted Care history view",
);
assert(
  !/postJSON|deriveBaselineFacts|detectDeviations/.test(baselinePanel),
  "the caregiver-facing panel must not create findings or write care facts in the browser",
);
assert(
  /row\.baseline_coverage_status === "covered" && row\.current_coverage_status === "covered"/.test(baselinePanel),
  "frequency direction must be withheld unless both comparison windows have complete observation coverage",
);
assert(
  /row\.previous_count != null && row\.current_count != null/.test(baselinePanel),
  "frequency comparisons must show persisted prior and current observation counts when available",
);
assert(
  /Changes that may need another look/.test(baselinePanel) && /attention_candidate === true/.test(baselinePanel),
  "cross-domain follow-up candidates must be visible without creating browser-side decisions",
);
assert(
  /The dates show the time covered by the notes we have[\s\S]*?do not prove exactly when a change began/.test(baselinePanel),
  "the monitoring interface must not infer sudden or gradual onset from sparse comparison dates",
);
assert(
  /Sudden or severe symptoms may need prompt medical or emergency help/.test(baselinePanel),
  "the monitoring view must preserve the independent urgent-symptom safety boundary",
);

console.log("CHANGE_INTELLIGENCE_UI_CONTRACT=PASS");
console.log("Scope=persisted change/pattern/situation history + caregiver-confirmed trajectory + archived Delta history + single Daily Care reconciliation + primary LCR contract");
console.log("Scope=source contract only; browser rendering and live production API remain separate gates");

assert(/getBehaviouralIntelligence\(requestedPersonId\?\: string\)/.test(api), "behavioural findings must be fetched from the person-scoped backend endpoint");
assert(/<BehaviouralIntelligencePanel personId=\{personId\} \/>/.test(timeline), "behavioural intelligence must appear in the caregiver care-history view");
assert(/we do not know whether one caused the other/.test(behaviouralPanel), "the UI must distinguish shared circumstances from proven causes");
assert(/No report does not mean the behaviour did not happen/.test(behaviouralPanel), "missing reports must not be presented as absence");
assert(/no changes are made automatically/.test(behaviouralPanel), "review suggestions must be presented as non-executing");
assert(/contact a healthcare professional promptly/.test(behaviouralPanel), "medical safety guidance must remain visible in plain language");
assert(/careRecordUpdated/.test(behaviouralPanel) && /removeEventListener/.test(behaviouralPanel), "behavioural intelligence must refresh after saved care updates and clean up its listener");


assert(
  /personal_history_reference/.test(behaviouralPanel)
    && /may not show the person’s usual pattern/.test(behaviouralPanel),
  "the behavioural view must show category-specific history without presenting it as a stable personal baseline",
);

assert(
  /source_record_ids\?\.length \?\? item\.evidence_ids\.length/.test(behaviouralPanel)
    && /source_record_type\?\: string/.test(api),
  "the caregiver view must count evidence observations and accepted Companion assertion records without conflating their identifiers",
);


assert(
  /excluded_observations\?\.missing_event_time/.test(behaviouralPanel)
    && /We could not use them to check for repeated patterns/.test(behaviouralPanel),
  "the behavioural view must explain why untimed reports are excluded from temporal pattern detection",
);


assert(
  /excluded_observations\?\.uncertain_or_inferred/.test(behaviouralPanel)
    && /We have not treated them as confirmed reports of what happened/.test(behaviouralPanel),
  "the behavioural view must disclose source wording excluded as uncertain or inferred",
);


assert(
  /caregiver_impact: "How this affects the family"/.test(behaviouralPanel)
    && /supervision_requirement: "Need for someone nearby"/.test(behaviouralPanel)
    && /care_task_difficulty: "Difficulty with care tasks"/.test(behaviouralPanel),
  "caregiver support context must be presented in plain language rather than raw field names",
);


assert(
  /Changes in behaviour/.test(behaviouralPanel)
    && /What was happening at the time/.test(behaviouralPanel)
    && /What people tried and what happened/.test(behaviouralPanel)
    && /Health or physical changes to check/.test(behaviouralPanel)
    && /function plainLanguage/.test(behaviouralPanel)
    && /function reporterCount/.test(behaviouralPanel),
  "the caregiver view must use ordinary language for behavioural patterns, context, interventions, medical considerations and reporter counts",
);
assert(
  /Changes in behaviour/.test(behaviouralPanel)
    && /saved report/.test(behaviouralPanel)
    && /We do not know how much of the day these notes cover/.test(behaviouralPanel),
  "the caregiver-facing interface must explain saved reports and missing daily coverage in everyday language",
);


assert(
  /Confusion or seeming lost/.test(behaviouralPanel)
    && /Changes in sleep/.test(behaviouralPanel)
    && /Difficulty with washing or dressing/.test(behaviouralPanel)
    && /What happened afterwards/.test(behaviouralPanel),
  "behaviour and care-context labels must use words familiar to family caregivers",
);


assert(
  /function CideUrgentSafetyNotice/.test(situationResponse)
    && /role="alert" aria-live="assertive"/.test(situationResponse)
    && /listCideDecisions\(session\.person\.id\)/.test(situationResponse),
  "a saved Daily Care response must surface a matching immediate safety decision without waiting for the Companion",
);
assert(
  /snapshot\.source_id/.test(situationResponse)
    && /item\.evidence_ids\.some/.test(situationResponse),
  "immediate safety guidance must match the saved event or its evidence, not an unrelated decision for the same person",
);


assert(
  /We could not check this update for urgent warning signs/.test(situationResponse)
    && /Do not wait for SolenOS to finish checking/.test(situationResponse),
  "an unavailable urgent-symptom check must not be presented as a clear result",
);

assert(
  /emergency_screen_status\?: "complete" \| "incomplete"/.test(api)
    && /emergencyIncomplete = result\.emergency_screen_status === "incomplete"/.test(panel)
    && /This is not a clear result/.test(panel)
    && /contact local emergency services or seek urgent medical help/.test(panel),
  "an incomplete CIDE emergency scan must reach caregivers as a plain-English warning, never as a clear result",
);

assert(
  /SolenOS could not complete this care review\. This is not a clear result/.test(panel)
    && /Earlier saved decisions remain available/.test(panel),
  "a failed CIDE evaluation must be explained as an unavailable review while preserving earlier saved decisions",
);


assert(
  /Supporting observations/.test(panel)
    && /sourceSnapshot\.evidence_records/.test(panel)
    && /What is known so far/.test(panel),
  "care decisions must expose the linked observations and known facts behind their recommendations",
);


assert(
  /We couldn't act yet/.test(panel)
    && /caregiver_response", "unable_to_act"/.test(panel),
  "caregivers must be able to record when a recommended action could not be taken",
);


assert(
  /What happened next\?/.test(panel)
    && /outcome_observed", "improved"/.test(panel)
    && /outcome_observed", "worsened"/.test(panel)
    && /outcome_observed", "unchanged"/.test(panel)
    && /does not prove what caused the change/.test(panel),
  "CIDE must record subsequent outcomes without claiming that an action caused them",
);


assert(
  /cideIdempotencyKeysRef\.current\.get\(retryKey\)/.test(panel)
    && /cideIdempotencyKeysRef\.current\.delete\(retryKey\)/.test(panel),
  "a retry after a lost response must reuse the same outcome idempotency key",
);


assert(
  /source_scan_truncated/.test(panel)
    && /could not review every saved care record/.test(panel)
    && /Promise<CideEvaluationResult>/.test(api),
  "a partial source scan must be disclosed instead of being presented as a complete review",
);


assert(
  /Update the person's current safety status/.test(panel)
    && /safety_status_checked", "happening_now"/.test(panel)
    && /safety_status_checked", "not_happening_now"/.test(panel)
    && /safety_status_checked", "emergency_services_contacted"/.test(panel)
    && /safety_status_checked", "unknown"/.test(panel),
  "caregivers must be able to record whether a potential emergency symptom is current, has passed, emergency services were contacted, or status is unknown",
);


assert(
  /function cideSafetyStatusSummary/.test(panel)
    && /You reported that this is happening now/.test(panel)
    && /You reported that this is no longer happening/.test(panel)
    && /The person's current status has not been confirmed in SolenOS/.test(panel),
  "the latest caregiver-reported safety status must be visible without opening the decision history",
);

assert.match(changePanel, /const reportedBy = typeof item\.reported_by === "string"[\s\S]*?provenance\.reported_by_label/,
  "change evidence must derive the reporter only from explicit reporter attribution");
assert.match(changePanel, /const firstNoticedBy = typeof provenance\.observer_label === "string"/,
  "change evidence must retain observer attribution as a separate field");
assert.doesNotMatch(changePanel, /provenance\.reported_by_label[\s\S]{0,180}provenance\.observer_label/,
  "observer attribution must not be used as a fallback reporter label");
assert.match(changePanel, /First noticed by /,
  "caregivers must be able to distinguish who first noticed an observation from who later reported it");
