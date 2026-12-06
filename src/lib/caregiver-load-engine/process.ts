import type { HighSignalStressPatternResult } from "../caregiver-psychological-load/types";
import type { InteractionLoadSignalResult } from "../interaction-load-signal/types";
import {
  deriveActionReduction,
} from "./action-reduction";
import { computeBurnoutRisk } from "./burnout-risk";
import {
  buildBurdenMessages,
  buildBurdenSummary,
  buildPrimaryContributors,
} from "./burden-messages";
import { detectLoadSignalFamilies } from "./detect-signals";
import { inferDependencyStage } from "./dementia-context";
import { runCaregiverLoadEngineGuarantee } from "./guarantee";
import { scoreLoadDimensions } from "./score-loads";
import type {
  CaregiverLoadEngineLayerPayload,
  CaregiverLoadEngineLoadInterpretation,
  CaregiverLoadEngineResult,
  CaregiverState,
} from "./types";

/**
 * Adaptation is triggered only by an explicit first-person caregiver report.
 * Care complexity, recipient symptoms, repetition, or missing information alone
 * are not evidence that this caregiver is overwhelmed or has low capacity.
 */
export function hasExplicitCaregiverLoadReport(rawInput: string): boolean {
  const text = rawInput.normalize("NFKC").toLowerCase();
  const explicitPhrases = [
    /\b(?:i am|i'm|i feel|i've been|i have been)\b.{0,80}\b(?:overwhelmed|exhausted|burned out|burnt out|at my limit|unable to cope|struggling to cope|sleepless|not coping)\b/i,
    /\b(?:i can't|i cannot|i can no longer)\s+(?:cope|manage|keep going|do this anymore|handle this)\b/i,
    /\b(?:i haven't slept|i have not slept|i need a break|i need help|i am running on empty|i'm running on empty)\b/i,
    /\b(?:stop asking|too many questions|this is too much|i've already said|i already told you|please stop)\b/i,
  ];
  return explicitPhrases.some((pattern) => pattern.test(text));
}

export type ProcessCaregiverLoadEngineParams = {
  rawInput: string;
  highSignalStress?: HighSignalStressPatternResult;
  interactionLoadLayer?: InteractionLoadSignalResult;
  emotionalBurnoutProbability?: number;
};

export function buildCaregiverState(params: ProcessCaregiverLoadEngineParams): CaregiverState {
  const signals = detectLoadSignalFamilies(params.rawInput);
  const scores = scoreLoadDimensions(signals);
  const dependencyStage = inferDependencyStage({
    rawInput: params.rawInput,
    dependencyLoadScore: scores.dependencyLoadScore,
  });

  const caregiverReportedOverload = hasExplicitCaregiverLoadReport(params.rawInput);
  const acuteBurnoutTriggered =
    caregiverReportedOverload && params.highSignalStress?.acuteCaregiverBurnoutRiskState === true;

  const burnout = computeBurnoutRisk({
    scores,
    burnoutLanguageSignal: signals.burnoutLanguage,
    acuteBurnoutTriggered,
    emotionalBurnoutProbability: params.emotionalBurnoutProbability,
  });

  const primaryContributors = buildPrimaryContributors(scores);
  const loadFirstMode = caregiverReportedOverload;

  const burdenStatements = buildBurdenMessages({
    scores,
    burnoutProbability: burnout.probability,
    burnoutTrend: burnout.trend,
    dependencyStage,
    primaryContributors,
  });

  const actionReduction = deriveActionReduction({
    scores,
    loadFirstMode,
    burnoutProbability: burnout.probability,
    acuteBurnoutTriggered,
    interactionLoadDetected: caregiverReportedOverload && params.interactionLoadLayer?.detected,
    sleepProtectionEngaged: caregiverReportedOverload && params.interactionLoadLayer?.sleepProtectionMode.engaged,
  });

  return {
    caregiverImpactReported: caregiverReportedOverload,
    scores,
    burnout,
    loadFirstMode,
    burdenStatements,
    primaryContributors,
    actionReduction,
    dependencyStage,
    signals,
  };
}

function toLoadInterpretation(state: CaregiverState): CaregiverLoadEngineLoadInterpretation {
  return {
    emotionalLoadScore: state.scores.emotionalLoadScore,
    sleepRisk: state.scores.sleepRiskScore / 100,
    burnoutProbability: null,
    uncertaintyIndex: state.scores.uncertaintyIndex,
    primaryContributors: [...state.primaryContributors],
    burdenSummary: buildBurdenSummary(state.burdenStatements),
    loadFirstMode: state.loadFirstMode,
  };
}

/**
 * Master product module — early pass. Heuristic load signals are descriptive only;
 * action reduction requires an explicit first-person caregiver report.
 */
export function processCaregiverLoadEngine(
  params: ProcessCaregiverLoadEngineParams,
): CaregiverLoadEngineResult {
  const state = buildCaregiverState(params);
  const loadInterpretation = toLoadInterpretation(state);
  const result: CaregiverLoadEngineResult = {
    state,
    loadInterpretation,
    guarantee: { ok: true, violations: [] },
  };
  result.guarantee = runCaregiverLoadEngineGuarantee(result);
  return result;
}

export function toCaregiverLoadEngineLayerPayload(
  result: CaregiverLoadEngineResult,
): CaregiverLoadEngineLayerPayload {
  const { state, loadInterpretation } = result;
  return {
    cognitiveLoadScore: state.scores.cognitiveLoadScore,
    emotionalLoadScore: state.scores.emotionalLoadScore,
    sleepRiskScore: state.scores.sleepRiskScore,
    uncertaintyIndex: state.scores.uncertaintyIndex,
    dependencyLoadScore: state.scores.dependencyLoadScore,
    caregiverImpactReported: state.caregiverImpactReported,
    burnoutProbability: null,
    burnoutTrend: null,
    burnoutTier: null,
    acuteBurnoutTriggered: state.burnout.acuteTriggered,
    loadFirstMode: state.loadFirstMode,
    burdenSummary: loadInterpretation.burdenSummary,
    primaryContributors: [...state.primaryContributors],
    dependencyStage: state.dependencyStage,
    maxActions: state.actionReduction.maxActions,
  };
}

export function formatCaregiverLoadEngineObservation(
  result: CaregiverLoadEngineResult,
): string {
  const s = result.state.scores;
  return `OBSERVATION: CAREGIVER_LOAD_ENGINE caregiver_reported_impact=${result.state.caregiverImpactReported} emotional_signal=${s.emotionalLoadScore} cognitive_signal=${s.cognitiveLoadScore} sleep_signal=${s.sleepRiskScore} uncertainty_signal=${s.uncertaintyIndex.toFixed(2)} dependency_signal=${s.dependencyLoadScore} loadFirst=${result.state.loadFirstMode}`;
}
