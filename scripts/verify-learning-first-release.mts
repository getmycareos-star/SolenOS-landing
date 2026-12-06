import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const prompt = readFileSync(new URL("../src/components/mvp-workspace/UnderstandingFeedbackPrompt.tsx", import.meta.url), "utf8");
const panel = readFileSync(new URL("../src/components/mvp-workspace/LivingCareRecordPanel.tsx", import.meta.url), "utf8");
const releaseGate = readFileSync(new URL("../.github/workflows/netlify-production-deploy.yml", import.meta.url), "utf8");

assert.ok(panel.includes("UnderstandingFeedbackPrompt"), "the LCR panel must expose post-response feedback");
assert.ok(prompt.includes("/api/v1/consent?person_id="), "feedback must read the authenticated caregiver's saved consent");
assert.ok(prompt.includes("consent.verified"), "feedback requires verified privacy acknowledgement");
assert.ok(prompt.includes("data_improvement_consent === true"), "feedback requires explicit improvement opt-in");
assert.ok(prompt.includes('postJSON("/learning/feedback"'), "feedback must use the governed learning endpoint");
assert.ok(prompt.includes('workflow: "companion"'), "feedback must retain its workflow classification");
assert.ok(prompt.includes('category: helped ? "positive" : category'), "feedback must distinguish helpful and corrective responses");
assert.ok(prompt.includes("detail: helped ?"), "feedback must send only the bounded caregiver-selected feedback detail");
assert.ok(prompt.includes("Authorization: `Bearer ${session.access_token}`"), "consent verification must use the server-issued session");
assert.ok(prompt.includes("Privacy settings"), "caregivers without opt-in must be directed to privacy settings");
assert.ok(!prompt.includes("raw_input_excerpt:"), "feedback must not attach raw care input");
assert.ok(!prompt.includes("situation_id:"), "feedback must not attach situation identifiers");
assert.ok(!prompt.includes("care_key:"), "feedback must not attach care-record keys");
assert.ok(!prompt.includes("URLSearchParams"), "feedback must not serialize sensitive detail into query parameters");
assert.ok(releaseGate.includes('spec.paths?.["/api/v1/learning/feedback"]?.post'), "release gate must verify the governed learning feedback contract");

console.log("Learning feedback uses the authenticated, consent-gated backend contract.");
