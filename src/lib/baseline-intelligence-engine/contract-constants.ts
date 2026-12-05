/** Personal Baseline Intelligence — compare care with this person's own history. */

export const BASELINE_INTELLIGENCE_IDENTITY =
  "SolenOS helps answer: what is happening with this person, compared with what we know about them?";

export const BASELINE_INTELLIGENCE_DEFINING_PRINCIPLE =
  "The meaning of a change depends on the person's own history — not generic medical categories.";

/**
 * Seven longitudinal monitoring dimensions. Legacy dimensions remain in the
 * union so persisted and in-flight callers are not silently reclassified.
 */
export const BASELINE_DOMAINS = [
  "physical_condition",
  "cognitive_memory",
  "mood_behaviour",
  "mobility",
  "daily_function_independence",
  "treatment_health",
  "lived_experience",
  "routine",
  "communication",
  "sleep",
  "appetite",
  "medication_adherence",
  "social",
] as const;

export const BASELINE_PATTERNS: { domain: (typeof BASELINE_DOMAINS)[number]; pattern: RegExp }[] = [
  // Specific domains first. A single event may legitimately contribute to
  // more than one dimension; the engine must not stop at its first match.
  { domain: "cognitive_memory", pattern: /\\b(memory|remember|remembering|forget(?:ful|s|ting)?|confus(?:ed|ion)?|disorient(?:ed|ation)?|recognition|recogniz(?:e|ed|ing)|orientation|word.?finding|comprehension|repeated question)\\b/i },
  { domain: "mood_behaviour", pattern: /\\b(mood|anxious|anxiety|agitat(?:ed|ion)?|restless(?:ness)?|irritab(?:le|ility)|sad(?:ness)?|withdraw(?:n|al)|behavio[u]?r|hallucination|wandering|distress|crying|paranoi[a]|emotional)\\b/i },
  { domain: "mobility", pattern: /\\b(walk(?:ing|s|ed)?|mobility|balance|unsteady|fall(?:s|en)?|fell|gait|transfer(?:s|red)?|wheelchair|stairs|standing|stand(?:s|ing)?|moving around)\\b/i },
  { domain: "daily_function_independence", pattern: /\\b(bath(?:e|ing)|dress(?:ing)?|toilet(?:ing)?|hygiene|personal care|meal preparation|cooking|daily activit(?:y|ies)|independent|independence|needed help|needs assistance|requires assistance|unable to)\\b/i },
  { domain: "treatment_health", pattern: /\\b(medication|medicine|prescription|dose|treatment|therapy|diagnos(?:is|ed)|hospital|procedure|side effect|test result|clinical review)\\b/i },
  { domain: "physical_condition", pattern: /\\b(pain|ache|discomfort|appetite|eat(?:ing|s)?|meal|sleep|nap|insomnia|fatigue|energy|breath(?:ing)?|cough|fever|dizz(?:y|iness)|nausea|hydration|weight|symptom|physical condition)\\b/i },
  { domain: "lived_experience", pattern: /\\b(routine|morning|evening|habit|schedule|visit(?:or|s)?|friend|family|lonely|social|alone|isolated|activit(?:y|ies)|hobb(?:y|ies)|interest|participat(?:e|ion)|environment|home|preference|enjoy(?:s|ed|ing)?|community)\\b/i },
  // Backward-compatible, narrower legacy classifications.
  { domain: "routine", pattern: /\\b(routine|morning|evening|daily|habit|schedule)\\b/i },
  { domain: "communication", pattern: /\\b(ask(?:ing|s)?|repeat(?:ing|s)?|question|talk|conversation|word|name)\\b/i },
  { domain: "sleep", pattern: /\\b(sleep|nap|night|insomnia|restless|awake|tired|exhausted)\\b/i },
  { domain: "appetite", pattern: /\\b(appetite|eat(?:ing|s)?|meal|breakfast|lunch|dinner|hungry|skipped meal)\\b/i },
  { domain: "medication_adherence", pattern: /\\b(medication|med|pill|dose|prescription|adherence)\\b/i },
  { domain: "social", pattern: /\\b(visit|visitor|family|friend|lonely|withdrawn|social|alone|isolated)\\b/i },
];

export const BASELINE_INTELLIGENCE_RULES = [
  "compare_against_person_history",
  "use_event_time_not_ingestion_time_when_known",
  "one_event_may_cover_multiple_domains",
  "never_treat_missing_observation_as_stability",
  "never_generic_diagnosis",
  "never_infer_causation_from_co_occurrence",
  "surface_deviation_not_category",
  "preserve_uncertainty_and_conflicting_reports",
  "evidence_linked_to_events",
] as const;

export const BASELINE_PROHIBITED = [
  "generic dementia education",
  "symptom encyclopedia responses",
  "medical diagnosis from baseline deviation",
  "category-based advice without person history",
  "claiming stability from silence or missing observations",
  "claiming sudden or gradual onset without explicit temporal evidence",
] as const;

/** Minimum distinct, eligible observations before a baseline fact is listed. */
export const BASELINE_MIN_OBSERVATIONS = 2;
