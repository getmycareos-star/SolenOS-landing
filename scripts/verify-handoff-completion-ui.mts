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
