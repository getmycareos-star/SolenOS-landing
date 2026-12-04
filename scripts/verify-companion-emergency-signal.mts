import assert from 'node:assert/strict'
import { isEmergencyCompanionResponse, shouldShowCompanionCoverage } from '../src/lib/companion-safety'

const cases = [
  {
    name: 'explicit emergency safety note',
    response: { safety_note: 'Possible emergency language detected; urgent human assessment is needed.' },
    expected: true,
  },
  {
    name: 'explicit emergency reply',
    response: { reply: 'This may be an emergency. Contact local emergency services now.' },
    expected: true,
  },
  {
    name: 'prompt medical assessment for a recent baseline change is not automatically an emergency overlay',
    response: {
      safety_note: 'A recent departure from the reported baseline with cognitive, behavioural, or mobility change triggered prompt human medical-assessment guidance; no diagnosis was made.',
      reply: 'This sounds like a recent change from the person\'s usual pattern. Please contact their doctor promptly today for assessment.',
    },
    expected: false,
  },
  {
    name: 'unsupported trend is not an emergency',
    response: {
      guard_verdict: 'blocked',
      safety_note: 'A trend claim was withheld because the retrieved record lacks two distinct dated observations.',
      reply: 'The available record is not enough to establish a trend.',
    },
    expected: false,
  },
  {
    name: 'missing measurement is not an emergency',
    response: {
      guard_verdict: 'blocked',
      safety_note: 'A requested measurement was not found in the retrieved authorized record; no value was inferred.',
      reply: 'No blood pressure reading is recorded for that date.',
    },
    expected: false,
  },
  {
    name: 'medication boundary is not an emergency',
    response: {
      guard_verdict: 'blocked',
      safety_note: 'A medication dose-change request was withheld for qualified professional confirmation.',
      reply: 'I cannot recommend changing the dose.',
    },
    expected: false,
  },
  {
    name: 'generic immediate wording is not an emergency classification',
    response: {
      safety_note: 'Immediate follow-up may be useful.',
      reply: 'Please review this with the care team.',
    },
    expected: false,
  },
  {
    name: 'empty response is not an emergency',
    response: {},
    expected: false,
  },
]

for (const testCase of cases) {
  assert.equal(
    isEmergencyCompanionResponse(testCase.response),
    testCase.expected,
    testCase.name,
  )
}

const coverageCases = [
  { name: 'emergency fast-path does not claim record retrieval', mode: 'deterministic_emergency_safety', status: 'not_retrieved_for_emergency', expected: false },
  { name: 'emergency status never displays record coverage', mode: 'deterministic_emergency_safety', status: 'partial', expected: false },
  { name: 'urgent baseline-change response can disclose actual retrieval coverage', mode: 'deterministic_urgent_care_change', status: 'available', expected: true },
  { name: 'partial retrieval remains disclosed for ordinary answers', mode: 'model_or_grounded_fallback', status: 'partial', expected: true },
  { name: 'product identity response does not claim record coverage', mode: 'deterministic_product_identity', status: 'available', expected: false },
]

for (const testCase of coverageCases) {
  assert.equal(
    shouldShowCompanionCoverage(testCase.mode, testCase.status),
    testCase.expected,
    testCase.name,
  )
}

console.log(`PASS: ${cases.length} Companion emergency-signal cases; ${coverageCases.length} coverage-disclosure cases`)
