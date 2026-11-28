import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const component = await readFile("src/components/mvp-workspace/CaregiverHandoverInbox.tsx", "utf8");

assert.match(component, /\/caregiver-handoffs\/\$\{encodeURIComponent\(personId\)\}\?status=accepted/,
  "the inbox must retrieve accepted, unfinished handoffs for the active care recipient");
assert.match(component, /item\.acceptance_status === "accepted" && !item\.is_completed/,
  "only accepted, unfinished responsibilities should appear in the completion queue");
assert.match(component, /\/caregiver-handoffs\/\$\{encodeURIComponent\(id\)\}\/complete/,
  "completion must be submitted to the authenticated backend handoff endpoint");
assert.match(component, /completion_evidence: completionEvidence/,
  "the completion action must carry the caregiver's explicit outcome note");
assert.match(component, /aria-label="What did you complete\?"/,
  "the completion field must have an accessible label");
assert.match(component, /Acceptance does not mean the work is finished/,
  "the UI must distinguish acceptance from completion");
console.log("Caregiver handoff completion UI contract verified.");

assert.match(component, /item\.status === "completed" && item\.from_caregiver_id === caregiverId/,
  "the original caregiver must retrieve completed transfer outcomes");
assert.match(component, /Updates on responsibilities you handed over/,
  "the sender must see the receiving caregiver's completion outcome in the handover inbox");
assert.match(component, /item\.completion_evidence/,
  "the sender's view must include the recipient's recorded completion note");
