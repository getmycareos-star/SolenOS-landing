import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const reporter = await readFile("src/lib/runtime-error-reporting.ts", "utf8");
const listeners = await readFile("src/components/runtime-error-listeners.tsx", "utf8");
const boundary = await readFile("src/components/error-boundary.tsx", "utf8");
const globalError = await readFile("src/app/global-error.tsx", "utf8");
const layout = await readFile("src/app/layout.tsx", "utf8");

assert.match(reporter, /getAnonymousAccessToken/);
assert.match(reporter, /fetch\("\/api\/v1\/client-errors"/);
assert.match(reporter, /keepalive:\s*true/);
assert.match(reporter, /credentials:\s*"same-origin"/);
assert.match(reporter, /routeBucket\(window\.location\.pathname\)/);
assert.match(reporter, /error_kind:\s*input\.errorKind/);
assert.match(reporter, /client_event_id:\s*createEventId\(\)/);
assert.doesNotMatch(reporter, /error\.message|errorInfo\.componentStack|window\.location\.href|location\.search|Authorization.*localStorage/i,
  "browser telemetry must not serialize exception text, stacks, query strings, or credentials from storage");

for (const forbidden of ["person_id", "caregiver_id", "conversation", "request_body", "response_body", "care_record"]) {
  assert.equal(reporter.includes(forbidden), false, `browser reporter must not contain ${forbidden}`);
}

assert.match(listeners, /addEventListener\("error"/);
assert.match(listeners, /addEventListener\("unhandledrejection"/);
assert.match(listeners, /removeEventListener\("error"/);
assert.match(listeners, /removeEventListener\("unhandledrejection"/);
assert.match(boundary, /reportClientRuntimeError/);
assert.match(globalError, /reportClientRuntimeError/);
assert.match(layout, /RuntimeErrorListeners/);

console.log("PASS: authenticated browser crash reporting sends bounded metadata only.");
console.log("PASS: React, global rendering, window errors and unhandled rejections are covered.");
