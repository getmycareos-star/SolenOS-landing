import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const document = await readFile("src/components/workflows/CareHandoffDocument.tsx", "utf8");
const sharing = await readFile("src/components/workflows/CareHandoffSharing.tsx", "utf8");

for (const phrase of [
  "Family Care Summary",
  "Professional Care Summary",
  "Prepared for",
  "Care recipient",
  "Recipient type",
  "dateTimeLabel",
  "Period covered",
  "Prepared on",
  "What this handoff covers",
  "Reports differ. Check the original entries",
  "DRAFT OVERVIEW · PLEASE REVIEW",
  "plain_language_summary",
  "Based on:",
  "Where this information came from",
  "Some information could not be included or checked",
  "Missing information must not be taken to mean",
  "window.print()",
  "Review handoff",
  "family-handoff-review",
  "professional-handoff-review",
  "Approved to share",
  "This handoff has been shared",
  "Preparing this document does not send it",
]) assert.ok(document.includes(phrase), `care handoff document is missing: ${phrase}`);

assert.match(sharing, /<CareHandoffDocument[\s\S]*?audience=\{audience\}/,
  "both audiences must use the same professional document presentation");
assert.match(sharing, /recipientNames=\{audience === "family"/,
  "family recipient names must be reflected in the document");
assert.match(sharing, /Review individual care details/,
  "the detailed family review must stay collapsed until requested");
assert.match(sharing, /plain_language_summary\?\.overview/,
  "the received family handoff must show the source-linked plain-English overview");
assert.match(sharing, /selectedSourceRefs/,
  "the outgoing overview must respect the caregiver's selected sharing scope");
assert.match(document, /details[\s\S]*?Where this information came from/,
  "source details must be available without crowding the main document");
assert.match(document, /caregiverSafeGeneratedText|caregiverSafeAssistantText|caregiverReadableCaptureText/,
  "displayed source wording must pass through caregiver-safe language filters");
assert.doesNotMatch(document, /source_ref\}|source_id\}|person_id|caregiver_id|epistemic_status:/,
  "internal identifiers and field names must not be displayed as document copy");
assert.match(document, /family report is not a healthcare professional's finding/i,
  "family reports must remain distinct from professional findings");
assert.match(document, /Nothing has been sent|not yet confirmed|recipient not yet confirmed/i,
  "the document must not imply that generation sends the handoff");
assert.match(document, /dependency_reassessment_status/, "the document must consume backend dependency reassessment state");
assert.match(document, /source_freshness/, "the document must consume backend source freshness state");
assert.match(document, /Check this handoff before sharing/, "stale or reassessment-required source state must be explained in caregiver language");
assert.match(document, /lifecycleLabel = dependencyReviewRequired \|\| sourceFreshnessNeedsReview/, "a stale or reassessment-required draft must not be presented as simply ready for review");
assert.match(sharing, /sourceFreshness\?\.status !== "current".*draft\.dependency_reassessment_status === "review_required"/s, "the share action must remain blocked when source freshness is not current or dependency reassessment is required");
assert.match(sharing, /acknowledged\?: boolean; acknowledged_at\?: string \| null/,
  "outbox recipient data must include the persisted receipt acknowledgement");
assert.match(sharing, /Confirmed receipt/,
  "the sending caregiver must see whether each recipient confirmed receipt");
assert.match(sharing, /Accepted access · receipt not yet confirmed/,
  "accepting access must remain distinct from acknowledging receipt");
console.log("Care handoff document presentation contract verified.");
