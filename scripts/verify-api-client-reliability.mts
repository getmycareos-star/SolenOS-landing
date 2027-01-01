import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ensureAnonymousSession, getBlob, getJSON, postFormData, postJSON, setCareIdentity, setPersonId, signInToAccount, acceptCaregiverInvitation, checkAuthState } from "../src/api/client";

const values = new Map<string, string>([
  ["solenos_anonymous_access_token", "server-issued-token"],
  ["solenos_backend_person_id", "person-server-1"],
  ["solenos_backend_caregiver_id", "caregiver-server-1"],
  ["solenos_anonymous_session_expires_at", new Date(Date.now() + 60 * 60 * 1000).toISOString()],
]);
const store = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => values.set(key, String(value)),
  removeItem: (key: string) => values.delete(key),
};
const identityEvents: string[] = [];
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: store });
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    localStorage: store,
    dispatchEvent: (event: Event) => { identityEvents.push(event.type); return true; },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  },
});
function isLearningTelemetry(input: RequestInfo | URL): boolean { return String(input).includes("/learning/usage-events"); }
function telemetryResponse(): Response { return response({ accepted: 1, duplicates: 0 }); }
function response(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => name.toLowerCase() === "content-type" ? "application/json" : null },
    text: async () => JSON.stringify(payload),
    json: async () => payload,
  } as unknown as Response;
}

const originalSetTimeout = globalThis.setTimeout;
const observedTimeouts: number[] = [];
globalThis.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
  observedTimeouts.push(Number(timeout ?? 0));
  return originalSetTimeout(handler, timeout, ...args);
}) as typeof setTimeout;

const apiClientSource = readFileSync(
  new URL("../src/api/client.ts", import.meta.url),
  "utf8",
);
assert.match(apiClientSource, /event\.key === ANONYMOUS_PERSON_KEY[\s\S]*?event\.key === ANONYMOUS_CAREGIVER_KEY[\s\S]*?dispatchEvent\(new Event\("personIdChanged"\)\)/,
  "other tabs must clear caregiver-scoped views when the active backend identity changes");
assert.match(apiClientSource, /setItem\(ANONYMOUS_EXPIRY_KEY, refreshed\.expires_at\)[\s\S]*?completeExplicitSessionBootstrap\(revocationMarkerAtStart\)[\s\S]*?setCareIdentity\(refreshed\.person_id, refreshed\.caregiver_id\)/,
  "refreshed session credentials and expiry must be persisted before notifying care-scope subscribers");
assert.match(apiClientSource, /signInToAccount[\s\S]*?removeItem\(ANONYMOUS_SESSION_REVOKED_KEY\)[\s\S]*?setItem\(ANONYMOUS_TOKEN_KEY, result\.access_token\)/,
  "a confirmed account sign-in must replace the local revocation tombstone before protected requests resume");
assert.match(apiClientSource, /setItem\(ANONYMOUS_EXPIRY_KEY, created\.expires_at\)[\s\S]*?completeExplicitSessionBootstrap\(revocationMarkerAtStart\)[\s\S]*?setCareIdentity\(created\.person\.id, created\.caregiver\.id\)/,
  "new session credentials and expiry must be persisted before notifying care-scope subscribers");
const companionSource = readFileSync(
  new URL("../src/components/workflows/AICompanion.tsx", import.meta.url),
  "utf8",
);
assert.match(companionSource, /if \(sendingRef\.current\) return[\s\S]*?if \(!submittedText \|\| loading \|\| loadingOlderMessages \|\| loadingConversationHistory\) return[\s\S]*?sendingRef\.current = true/,
  "Companion must synchronously reject a second submit before React state updates");
assert.match(companionSource, /finally \{[\s\S]*?sendingRef\.current = false[\s\S]*?setLoading\(false\)/,
  "Companion must release the in-flight guard after success, failure, or scope change");

async function main() {
  setPersonId("person-server-1");
  assert.deepEqual(
    identityEvents,
    ["personIdChanged"],
    "a genuine care-recipient identity change must notify identity subscribers once",
  );
  identityEvents.length = 0;
  setCareIdentity("person-server-1", "caregiver-server-2");
  assert.deepEqual(identityEvents, ["personIdChanged"],
    "a caregiver-only identity change must notify every care-scoped subscriber once");
  identityEvents.length = 0;
  setCareIdentity("person-server-1", "caregiver-server-2");
  assert.deepEqual(identityEvents, [],
    "reusing the same person and caregiver identity must not trigger another scope reset");
  setCareIdentity("person-server-1", "caregiver-server-1");
  identityEvents.length = 0;
  await ensureAnonymousSession();
  await ensureAnonymousSession();
  assert.deepEqual(
    identityEvents,
    [],
    "reusing the same authenticated person must not recursively notify identity subscribers",
  );

  const photoCaptureSource = readFileSync(
    new URL("../src/components/workflows/DailyCarePhotoCapture.tsx", import.meta.url),
    "utf8",
  );
  const attachedDocumentSource = readFileSync(
    new URL("../src/components/mvp-workspace/capture/extract-attached.ts", import.meta.url),
    "utf8",
  );
  assert.match(photoCaptureSource, /extractAttachedDocument\([\s\S]*?retryKey/);
  assert.match(attachedDocumentSource, /ingestion_key:\s*uploadRetryKey/,
    "photo idempotency must be carried into the durable upload payload");
  assert.match(attachedDocumentSource, /for \(const \[key, value\] of Object\.entries\(fields\)\) form\.append\(key, value\)/,
    "durable upload fields must be sent through the shared attachment path");
  assert.match(photoCaptureSource, /const retryKey = ingestionKey \?\? crypto\.randomUUID\(\)/);
  assert.match(photoCaptureSource, /setIngestionKey\(null\)/, "photo retry key must be cleared only when the selected source changes or the upload succeeds");
  const naturalLanguageUpdateSource = readFileSync(
    new URL("../src/components/workflows/NaturalLanguageDailyUpdate.tsx", import.meta.url),
    "utf8",
  );
  assert.match(naturalLanguageUpdateSource, /identityRetryCount < 20[\s\S]*?setTimeout\(sync, 250\)/,
    "durable writes must retry briefly when session identity has not hydrated at component mount");
  assert.match(naturalLanguageUpdateSource, /handleIdentityChange[\s\S]*?personIdChanged/,
    "durable-write sync must restart when the authenticated care-record identity changes");
  let reads = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    reads += 1;
    assert.equal(String(input), "/api/v1/events/person-server-1");
    assert.equal(init?.method ?? "GET", "GET");
    assert.ok(init?.signal instanceof AbortSignal, "read requests must have a timeout signal");
    return reads === 1 ? response({ detail: "temporary unavailable" }, 503) : response({ events: [] });
  }) as typeof fetch;
  const result = await getJSON("/events/person-server-1");
  assert.deepEqual(result, { events: [] });
  assert.equal(reads, 2, "safe GET must retry one transient 503 exactly once");

  let writes = 0;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    writes += 1;
    assert.equal(init?.method, "POST");
    assert.ok(init?.signal instanceof AbortSignal, "write requests must have a timeout signal");
    return response({ detail: "temporary unavailable" }, 503);
  }) as typeof fetch;
  await assert.rejects(postJSON("/daily/log", { note: "write once" }), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /not available right now/i,
      "caregiver-facing exception messages must use safe status-based wording");
    assert.equal((error as { detail?: unknown }).detail, "temporary unavailable",
      "raw API detail remains available only as a structured diagnostic for narrow programmatic handling");
    return true;
  });
  assert.equal(writes, 1, "mutations must never be retried automatically");

  let idempotencyHeader = "";
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (isLearningTelemetry(_input)) return telemetryResponse();
    const headers = new Headers(init?.headers);
    idempotencyHeader = headers.get("X-Request-ID") ?? "";
    return response({ id: "handoff-1" }, 201);
  }) as typeof fetch;
  await postJSON("/handoffs", { draft_id: "draft-1" }, { "X-Request-ID": "stable-handoff-request-1" });
  assert.equal(idempotencyHeader, "stable-handoff-request-1", "mutations must preserve caller-supplied idempotency keys");

  let capturedUsageEvent: Record<string, unknown> | undefined;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (isLearningTelemetry(input)) {
      const payload = JSON.parse(String(init?.body ?? "{}"));
      capturedUsageEvent = payload.events?.[0];
      return telemetryResponse();
    }
    return response({ saved: true }, 201);
  }) as typeof fetch;
  await postJSON("/daily-care/capture", { private_care_description: "must never enter product analytics" });
  assert.equal(capturedUsageEvent?.event_name, "api_write_succeeded");
  assert.equal(capturedUsageEvent?.workflow, "daily_care");
  assert.deepEqual(capturedUsageEvent?.properties, { surface: "browser_api" });
  assert.equal(JSON.stringify(capturedUsageEvent).includes("private_care_description"), false,
    "product usage telemetry must never include request bodies or care descriptions");

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (isLearningTelemetry(_input)) return telemetryResponse();
    assert.equal(init?.method, "POST");
    return response({ reply: "synthetic response" });
  }) as typeof fetch;
  await postJSON("/conversation/message", { text: "synthetic question" });
  assert.equal(observedTimeouts.at(-1), 25_000, "Companion must use a 25-second browser deadline: above its 22-second backend budget and below Netlify’s 26-second proxy limit");

  const callerController = new AbortController();
  let composedSignal: AbortSignal | undefined;
  let resolveSignalCaptured!: () => void;
  const signalCaptured = new Promise<void>((resolve) => { resolveSignalCaptured = resolve; });
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (isLearningTelemetry(_input)) return telemetryResponse();
    composedSignal = init?.signal as AbortSignal | undefined;
    resolveSignalCaptured();
    return await new Promise<Response>((_resolve, reject) => {
      composedSignal?.addEventListener(
        "abort",
        () => reject(new DOMException("The operation was aborted.", "AbortError")),
        { once: true },
      );
    });
  }) as typeof fetch;
  const pendingAssist = postJSON(
    "/assistant/assist",
    { workflow: "living_care_record", text: "read-only test" },
    {},
    { signal: callerController.signal },
  );
  await signalCaptured;
  assert.ok(composedSignal instanceof AbortSignal);
  assert.notEqual(composedSignal, callerController.signal,
    "caller cancellation must be composed with, not replace, the API deadline signal");
  assert.ok(observedTimeouts.includes(210_000),
    "supplying a component cancellation signal must not disable the 210-second Companion deadline");
  callerController.abort();
  await assert.rejects(pendingAssist, /abort/i,
    "component unmount cancellation must still abort the in-flight Companion request");
  assert.equal(composedSignal.aborted, true,
    "caller cancellation must propagate to the composed request signal");

  const recordingSetTimeout = globalThis.setTimeout;
  let deadlineSignal: AbortSignal | undefined;
  globalThis.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
    if (Number(timeout) === 210_000) {
      observedTimeouts.push(210_000);
      queueMicrotask(() => {
        if (typeof handler === "function") (handler as (...values: unknown[]) => void)(...args);
      });
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }
    return recordingSetTimeout(handler, timeout, ...args);
  }) as typeof setTimeout;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (isLearningTelemetry(_input)) return telemetryResponse();
    deadlineSignal = init?.signal as AbortSignal | undefined;
    return await new Promise<Response>((_resolve, reject) => {
      deadlineSignal?.addEventListener(
        "abort",
        () => reject(new DOMException("The operation was aborted.", "AbortError")),
        { once: true },
      );
    });
  }) as typeof fetch;
  const deadlineCaller = new AbortController();
  await assert.rejects(
    postJSON("/assistant/assist", { workflow: "living_care_record" }, {}, { signal: deadlineCaller.signal }),
    /request timed out/i,
    "the API deadline must still abort a request that also has a caller cancellation signal",
  );
  assert.equal(deadlineSignal?.aborted, true, "the internal deadline must abort the composed signal");
  assert.equal(deadlineCaller.signal.aborted, false, "an API timeout must not masquerade as caller cancellation");
  globalThis.setTimeout = recordingSetTimeout;

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (isLearningTelemetry(_input)) return telemetryResponse();
    assert.equal(init?.method, "POST");
    assert.ok(init?.body instanceof FormData);
    return response({ evidence_id: "evidence-1", persisted: true }, 201);
  }) as typeof fetch;
  await postFormData("/upload", new FormData());
  assert.ok(observedTimeouts.includes(120_000), "document upload must use its bounded file-transfer deadline");

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (isLearningTelemetry(_input)) return telemetryResponse();
    assert.equal(init?.method, "POST");
    return response({ analysis_id: "analysis-1" }, 201);
  }) as typeof fetch;
  await postJSON("/documents/evidence-1/extract", {});
  assert.ok(observedTimeouts.includes(180_000), "server-side document extraction must have a bounded OCR processing deadline");
  await postJSON("/documents/evidence-1/intelligence", {});
  assert.ok(observedTimeouts.includes(210_000), "document intelligence must have a bounded model-processing deadline");

  globalThis.fetch = (async () => ({
    ok: true,
    status: 200,
    blob: async () => new Blob(["synthetic document"]),
  }) as unknown as Response) as typeof fetch;
  await getBlob("/upload/evidence-1");
  assert.ok(observedTimeouts.filter(value => value === 120_000).length >= 2, "document downloads must use the extended file-transfer deadline");

  globalThis.setTimeout = originalSetTimeout;
  let telemetryAttempts = 0;
  let careWriteCommitted = false;
  let unhandledTelemetryFailure: unknown;
  const captureUnhandledTelemetryFailure = (reason: unknown) => {
    unhandledTelemetryFailure = reason;
  };
  process.on("unhandledRejection", captureUnhandledTelemetryFailure);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (isLearningTelemetry(input)) {
      telemetryAttempts += 1;
      throw new Error("synthetic product telemetry outage");
    }
    assert.equal(init?.method, "POST");
    careWriteCommitted = true;
    return response({ saved: true, persisted: true }, 201);
  }) as typeof fetch;
  const careWriteDuringTelemetryOutage = await postJSON(
    "/daily-care/capture",
    { note: "synthetic care write; must succeed without telemetry" },
  );
  await new Promise<void>(resolve => setImmediate(resolve));
  process.off("unhandledRejection", captureUnhandledTelemetryFailure);
  assert.deepEqual(careWriteDuringTelemetryOutage, { saved: true, persisted: true });
  assert.equal(careWriteCommitted, true, "care persistence must succeed while telemetry is unavailable");
  assert.equal(telemetryAttempts, 1, "the failed telemetry event must be attempted once and never awaited or replayed");
  assert.equal(unhandledTelemetryFailure, undefined, "telemetry rejection must be contained without an unhandled promise rejection");

  // Production Netlify browser sessions must exchange the legacy bearer for
  // an HttpOnly cookie before the first protected API read. JavaScript keeps
  // only a non-secret sentinel and identity metadata afterward.
  values.clear();
  values.set("solenos_anonymous_access_token", "legacy-readable-bearer");
  values.set("solenos_backend_person_id", "person-cookie-1");
  values.set("solenos_backend_caregiver_id", "caregiver-cookie-1");
  values.set("solenos_anonymous_session_expires_at", new Date(Date.now() + 60 * 60 * 1000).toISOString());
  (globalThis.window as unknown as { location: { protocol: string; hostname: string } }).location = {
    protocol: "https:",
    hostname: "solenosai.netlify.app",
  };
  const cookieRequests: Array<{ url: string; init?: RequestInit }> = [];
  let cookieRefreshIssued = false;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    cookieRequests.push({ url, init });
    if (url === "/api/v1/sessions/current") {
      if (!cookieRefreshIssued) return response({ detail: "No cookie session" }, 401);
      return response({
        session_id: "session-cookie-1",
        person: { id: "person-cookie-1", name: "Recipient", date_of_birth: null },
        caregiver: { id: "caregiver-cookie-1", name: "Caregiver", relationship: "Family" },
        expires_at: new Date(Date.now() + 365 * 86400000).toISOString(),
        expires_in_seconds: 365 * 86400,
        auth_mode: "http_only_cookie",
      });
    }
    if (url === "/api/v1/sessions/refresh") {
      cookieRefreshIssued = true;
      assert.equal((init?.headers as Record<string, string>)?.Authorization, "Bearer legacy-readable-bearer");
      return response({
        session_id: "session-cookie-1",
        person_id: "person-cookie-1",
        caregiver_id: "caregiver-cookie-1",
        expires_at: new Date(Date.now() + 365 * 86400000).toISOString(),
        expires_in_seconds: 365 * 86400,
        auth_mode: "http_only_cookie",
      });
    }
    if (isLearningTelemetry(input)) return telemetryResponse();
    assert.equal(url, "/api/v1/events/person-cookie-1");
    assert.equal((init?.headers as Record<string, string>)?.Authorization, "Bearer cookie-session");
    assert.equal(init?.credentials, "same-origin");
    return response({ events: [] });
  }) as typeof fetch;
  await getJSON("/events/person-cookie-1");
  assert.equal(values.get("solenos_anonymous_access_token"), undefined,
    "the legacy bearer must be removed after the backend confirms cookie issuance");
  assert.equal(values.get("solenos_http_only_session"), "1",
    "the browser may persist only a non-secret HttpOnly-session mode marker");
  assert.equal(cookieRequests.filter((item) => item.url === "/api/v1/sessions/refresh").length, 1);
  assert.equal(cookieRequests.at(-1)?.init?.credentials, "same-origin");

  // A cookie-mode browser can recover its identity after localStorage metadata
  // is cleared without receiving or persisting a bearer token.
  values.clear();
  values.set("solenos_http_only_session", "1");
  values.set("solenos_anonymous_session_expires_at", new Date(Date.now() + 60 * 60 * 1000).toISOString());
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/v1/sessions/current") {
      assert.equal((init?.headers as Record<string, string>)?.Authorization, "Bearer cookie-session");
      return response({
        session_id: "session-cookie-2",
        person: { id: "person-cookie-2", name: "Recipient", date_of_birth: null },
        caregiver: { id: "caregiver-cookie-2", name: "Caregiver", relationship: "Family" },
        expires_at: new Date(Date.now() + 365 * 86400000).toISOString(),
        expires_in_seconds: 365 * 86400,
        auth_mode: "http_only_cookie",
      });
    }
    if (isLearningTelemetry(input)) return telemetryResponse();
    assert.equal((init?.headers as Record<string, string>)?.Authorization, "Bearer cookie-session");
    return response({ events: [] });
  }) as typeof fetch;
  await ensureAnonymousSession();
  assert.equal(values.get("solenos_anonymous_access_token"), undefined);
  assert.equal(values.get("solenos_http_only_session"), "1");
  assert.equal(values.get("solenos_backend_person_id"), "person-cookie-2");
  assert.equal(values.get("solenos_backend_caregiver_id"), "caregiver-cookie-2");

  // A preview must not reuse a production HttpOnly cookie or silently create
  // a replacement care record when stale cookie-mode metadata is present.
  values.clear();
  values.set("solenos_http_only_session", "1");
  values.set("solenos_backend_person_id", "person-preview-stale");
  values.set("solenos_backend_caregiver_id", "caregiver-preview-stale");
  values.set("solenos_anonymous_session_expires_at", new Date(Date.now() + 60 * 60 * 1000).toISOString());
  (globalThis.window as unknown as { location: { protocol: string; hostname: string } }).location = {
    protocol: "https:",
    hostname: "feature-preview--solenosai.netlify.app",
  };
  let previewNetworkRequests = 0;
  globalThis.fetch = (async () => {
    previewNetworkRequests += 1;
    return response({ detail: "preview must not reuse production cookie" }, 401);
  }) as typeof fetch;
  await assert.rejects(
    ensureAnonymousSession(),
    /cannot reuse a production HttpOnly session/,
  );
  assert.equal(previewNetworkRequests, 0, "preview must not issue API requests with a production cookie sentinel");
  assert.equal(values.get("solenos_http_only_session"), undefined);
  (globalThis.window as unknown as { location: { protocol: string; hostname: string } }).location = {
    protocol: "https:",
    hostname: "solenosai.netlify.app",
  };

  // Large document uploads bypass the Netlify proxy body limit only with a
  // one-use capability minted through the first-party HttpOnly session.
  values.clear();
  values.set("solenos_http_only_session", "1");
  values.set("solenos_backend_person_id", "person-upload-1");
  values.set("solenos_backend_caregiver_id", "caregiver-upload-1");
  values.set("solenos_anonymous_session_expires_at", new Date(Date.now() + 60 * 60 * 1000).toISOString());
  const uploadRequests: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    uploadRequests.push({ url, init });
    if (url === "/api/v1/sessions/document-upload-capability") {
      assert.equal((init?.headers as Record<string, string>)?.Authorization, "Bearer cookie-session");
      assert.equal(init?.credentials, "same-origin");
      return response({
        upload_token: "one-use-document-upload-capability",
        expires_in_seconds: 120,
        purpose: "single_document_upload",
      }, 201);
    }
    if (url.endsWith("/api/v1/upload") && /^https?:\/\//.test(url)) {
      assert.equal((init?.headers as Record<string, string>)?.Authorization, "Bearer one-use-document-upload-capability");
      assert.equal(init?.credentials, "same-origin");
      return response({ evidence_id: "evidence-upload-1", persisted: true }, 201);
    }
    if (isLearningTelemetry(input)) return telemetryResponse();
    return response({ recorded: true });
  }) as typeof fetch;
  const uploadForm = new FormData();
  uploadForm.set("person_id", "person-upload-1");
  uploadForm.set("caregiver_id", "caregiver-upload-1");
  uploadForm.set("evidence_type", "document");
  uploadForm.set("file", new Blob(["private care document"], { type: "text/plain" }), "care-note.txt");
  const uploadResult = await postFormData("/upload", uploadForm) as { evidence_id: string };
  assert.equal(uploadResult.evidence_id, "evidence-upload-1");
  assert.equal(uploadRequests[0]?.url, "/api/v1/sessions/document-upload-capability");
  assert.ok(uploadRequests.some((item) => /^https?:\/\//.test(item.url) && item.url.endsWith("/api/v1/upload")));
  assert.equal(values.get("solenos_anonymous_access_token"), undefined);

  // Production account login must never fall back to localStorage bearer tokens
  // if the backend fails to issue the first-party HttpOnly cookie.
  values.clear();
  values.set("solenos_session_revoked", "1");
  const loginRequests: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    loginRequests.push(url);
    if (url === "/api/v1/accounts/login") {
      return response({
        auth_mode: "bearer",
        access_token: "must-never-be-persisted",
        person: { id: "person-login-1", name: "Login person" },
        caregiver: { id: "caregiver-login-1", name: "Login caregiver" },
      });
    }
    if (url === "/api/v1/sessions/revoke") {
      assert.equal((init?.headers as Record<string, string>)?.Authorization, "Bearer must-never-be-persisted");
      return response({ revoked: true });
    }
    return response({ recorded: true });
  }) as typeof fetch;
  await assert.rejects(
    signInToAccount("caregiver@example.com", "correct horse battery staple"),
    /secure browser session/i,
  );
  assert.equal(values.get("solenos_anonymous_access_token"), undefined);
  assert.equal(values.get("solenos_http_only_session"), undefined);
  assert.equal(values.get("solenos_session_revoked"), "1");
  assert.ok(loginRequests.includes("/api/v1/sessions/revoke"));

  values.clear();
  values.set("solenos_session_revoked", "1");
  const successfulLoginSession = {
    session_id: "session-login-cookie",
    person_id: "person-login-cookie",
    caregiver_id: "caregiver-login-cookie",
    expires_at: new Date(Date.now() + 365 * 86400000).toISOString(),
    expires_in_seconds: 365 * 86400,
    auth_mode: "http_only_cookie",
    token_type: "Bearer",
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/v1/accounts/login") return response(successfulLoginSession);
    if (url === "/api/v1/sessions/current") {
      assert.equal((init?.headers as Record<string, string>)?.Authorization, "Bearer cookie-session");
      return response({
        auth_mode: "http_only_cookie",
        session_id: successfulLoginSession.session_id,
        person: { id: successfulLoginSession.person_id },
        caregiver: { id: successfulLoginSession.caregiver_id },
      });
    }
    return response({ recorded: true });
  }) as typeof fetch;
  await signInToAccount("caregiver@example.com", "correct horse battery staple");
  assert.equal(values.get("solenos_anonymous_access_token"), undefined);
  assert.equal(values.get("solenos_http_only_session"), "1");
  assert.equal(values.get("solenos_session_revoked"), undefined);
  assert.equal(values.get("solenos_backend_person_id"), "person-login-cookie");
  assert.equal(values.get("solenos_backend_caregiver_id"), "caregiver-login-cookie");

  values.clear();
  const invitationSession = {
    session_id: "session-invite-cookie",
    person_id: "person-invite-cookie",
    caregiver_id: "caregiver-invite-cookie",
    expires_at: new Date(Date.now() + 365 * 86400000).toISOString(),
    expires_in_seconds: 365 * 86400,
    auth_mode: "http_only_cookie",
    token_type: "Bearer",
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/v1/caregiver-access/invitations/accept") return response(invitationSession);
    if (url === "/api/v1/sessions/current") {
      assert.equal((init?.headers as Record<string, string>)?.Authorization, "Bearer cookie-session");
      return response({
        auth_mode: "http_only_cookie",
        session_id: invitationSession.session_id,
        person: { id: invitationSession.person_id },
        caregiver: { id: invitationSession.caregiver_id },
      });
    }
    return response({ recorded: true });
  }) as typeof fetch;
  await acceptCaregiverInvitation({
    token: "invitation-token",
    email: "caregiver@example.com",
    password: "correct horse battery staple",
    name: "Caregiver",
  });
  assert.equal(values.get("solenos_anonymous_access_token"), undefined);
  assert.equal(values.get("solenos_http_only_session"), "1");
  assert.equal(values.get("solenos_backend_person_id"), "person-invite-cookie");
  assert.equal(values.get("solenos_backend_caregiver_id"), "caregiver-invite-cookie");

  // Cookie-mode account checks must use the server-issued HttpOnly cookie,
  // represented in JavaScript only by the non-secret sentinel. The previous
  // implementation read ANONYMOUS_TOKEN_KEY directly and always returned
  // unauthenticated after a successful secure login.
  const accountMeRequest: { value: { url: string; init?: RequestInit } | null } = { value: null };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    accountMeRequest.value = { url: String(input), init };
    return response({
      account: {
        id: "account-cookie-1",
        email: "caregiver@example.com",
        created_at: "2027-01-01T00:00:00Z",
      },
    });
  }) as typeof fetch;
  const cookieAccountState = await checkAuthState();
  assert.equal(accountMeRequest.value?.url, "/api/v1/accounts/me");
  assert.equal(
    new Headers(accountMeRequest.value?.init?.headers).get("Authorization"),
    "Bearer cookie-session",
    "account-state validation must use the cookie-session sentinel, not require a readable bearer",
  );
  assert.equal(accountMeRequest.value?.init?.credentials, "same-origin",
    "the browser must attach its HttpOnly session cookie to the same-origin account check");
  assert.equal(accountMeRequest.value?.init?.cache, "no-store",
    "account authorization state must not be served from a browser cache");
  assert.equal(cookieAccountState.authenticated, true,
    "a valid HttpOnly-cookie account session must be recognized as authenticated");
  assert.equal(cookieAccountState.sessionInfo?.account_id, "account-cookie-1");

  // An expired session must fail closed without making an account request.
  values.set("solenos_anonymous_session_expires_at", new Date(Date.now() - 1000).toISOString());
  accountMeRequest.value = null;
  const expiredCookieAccountState = await checkAuthState();
  assert.equal(expiredCookieAccountState.authenticated, false);
  assert.equal(accountMeRequest.value, null, "expired session metadata must not trigger a protected account request");

  // The deployment proxy must expose every backend root route used by apiUrl.
  const netlifyConfig = readFileSync(new URL("../netlify.toml", import.meta.url), "utf8");
  for (const route of ["/api/v1/*", "/api/situation", "/api/lcr/orientation"]) {
    assert.ok(netlifyConfig.includes(`from = "${route}"`), `missing first-party proxy for ${route}`);
  }
  const extractProxy = readFileSync(new URL("../src/app/api/extract/route.ts", import.meta.url), "utf8");
  assert.ok(extractProxy.includes('request.headers.get("cookie")'));
  assert.ok(extractProxy.includes('request.headers.get("origin")'));
  assert.ok(extractProxy.includes('request.headers.get("sec-fetch-site")'));

  console.log("API reliability checks passed, including telemetry-failure isolation: safe GET retry, no mutation replay, request idempotency, photo-upload retry identity, and Companion/document-specific deadlines.");
}
void main();
