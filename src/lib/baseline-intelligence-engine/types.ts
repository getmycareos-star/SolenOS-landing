import type {
  BASELINE_DOMAINS,
  BASELINE_INTELLIGENCE_RULES,
} from "./contract-constants";

export type BaselineDomain = (typeof BASELINE_DOMAINS)[number];

export type BaselineFact = {
  domain: BaselineDomain;
  label: string;
  source_event_ids: string[];
  first_observed_at: string;
  last_observed_at: string;
  observation_count: number;
  confidence: "low" | "medium" | "high";
  /** A descriptive trajectory; unknown is the default without explicit evidence. */
  trajectory?: "stable" | "worsening" | "improving" | "unknown";
  recency_weight?: number;
  temporal_basis?: "event_time" | "ingestion_time_fallback";
  temporal_precision?: "exact" | "approximate" | "range" | "unknown";
  observation_span_days?: number;
  coverage_status?: "sparse" | "repeated" | "well_distributed" | "unknown";
};

export type BaselineDeviation = {
  domain: BaselineDomain;
  observation: string;
  deviation_type: "new" | "escalation" | "return" | "pattern_shift" | "improvement";
  compared_to_baseline: string;
  source_event_id: string;
  is_unusual_for_person: boolean;
  confidence: "low" | "medium" | "high";
  deviation_direction?: "escalation" | "improvement" | "unknown";
  /** Never infer onset speed from ingestion timestamps or sparse observations. */
  change_timing?: "sudden_reported" | "gradual_reported" | "recurring" | "intermittent" | "persistent" | "unknown";
  related_observation_count?: number;
  first_observed_at?: string;
  last_observed_at?: string;
  cross_cutting_difficulty?: boolean;
};

export type BaselineIntelligenceResult = {
  active: boolean;
  baseline_established: boolean;
  baseline_facts: BaselineFact[];
  deviations: BaselineDeviation[];
  comparison_question: string;
  rules_upheld: readonly (typeof BASELINE_INTELLIGENCE_RULES)[number][];
  defining_principle: string;
};

export type ProcessBaselineIntelligenceInput = {
  caregiver_id: string;
  care_recipient_id: string;
  events_created: import("../situation-entry/types").CanonicalCareEvent[];
  all_events: import("../situation-entry/types").CanonicalCareEvent[];
  raw_input: string;
  as_of?: string;
};
