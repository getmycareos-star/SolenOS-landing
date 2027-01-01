import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";

const frontend = process.env.FRONTEND_URL ?? "http://127.0.0.1:3000";
const backend = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";
const requireLiveQwen = process.env.SOLENOS_REQUIRE_LIVE_QWEN === "1";
const browser = await chromium.launch({ headless: true, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const password = "CI-critical-journey-passphrase-2026!";
const results = [];
let dailyScenarioEventIdsByReport = {};
let dailyScenarioEvidenceIdsByReport = {};
const scenarioReports = [
  "Mum woke several times overnight and seemed more unsettled this morning.",
  "Mum barely touched her lunch today. She drank some water, though.",
  "I think the doctor changed Mum's medication yesterday, but I can't remember the new dose.",
  "Mum was calmer this evening. She ate a little more at dinner and is now resting.",
];

async function request(path, { token, method = "GET", body, form, extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders, ...(token ? { authorization: `Bearer ${token}` } : {}) };
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(new URL(path, backend), {
    method,
    headers,
    body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const raw = await response.text();
  let payload = null;
  try { payload = raw ? JSON.parse(raw) : null; } catch { payload = raw; }
  return { status: response.status, payload, response };
}

async function newSession(label) {
  const created = await request("/api/v1/sessions/anonymous", {
    method: "POST",
    body: { name: `E2E ${label}`, caregiver_name: "Browser integration caregiver" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.payload));
  return created.payload;
}

function auth(session) {
  return {
    token: session.access_token,
    personId: session.person.id,
    caregiverId: session.caregiver.id,
    headers: { authorization: `Bearer ${session.access_token}` },
  };
}

async function createBrowserPage(
  session,
  path,
  viewport = { width: 390, height: 844 },
  options = {},
) {
  const context = await browser.newContext({ viewport, ...(Array.isArray(options.permissions) ? { permissions: options.permissions } : {}) });
  await context.addInitScript((identity) => {
    // window.name survives same-tab navigation but is not browser storage.
    // Do not store authentication identity in sessionStorage: device cleanup intentionally clears it,
    // and a later navigation must never reseed a revoked credential.
    // Playwright creates an initial about:blank document before navigation.
    // Do not consume the one-time marker there: seed on the real app origin.
    if (location.origin === "null" || location.protocol === "about:") return;
    if (!sessionStorage.getItem("solenos-e2e-task-context-seeded")) {
      if (identity.taskContext && typeof identity.taskContext === "object") {
        sessionStorage.setItem("solenos_task_adaptive_context", JSON.stringify(identity.taskContext));
      }
      sessionStorage.setItem("solenos-e2e-task-context-seeded", "1");
    }
    if (window.name === "solenos-e2e-identity-seeded") return;
    window.name = "solenos-e2e-identity-seeded";
    // Content-free request tracing distinguishes a blocked session bootstrap
    // from a request that reached the backend during browser acceptance.
    if (!window.__solenosE2ETraceInstalled) {
      window.__solenosE2ETraceInstalled = true;
      window.__solenosE2EFetchTrace = [];
      const originalFetch = window.fetch.bind(window);
      window.fetch = async (input, init = {}) => {
        const raw = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const url = new URL(raw, location.origin);
        const entry = { method: (init.method || (input instanceof Request ? input.method : "GET")).toUpperCase(), path: url.pathname, startedAt: Date.now(), status: null, error: null };
        window.__solenosE2EFetchTrace.push(entry);
        try {
          const response = await originalFetch(input, init);
          entry.status = response.status;
          entry.finishedAt = Date.now();
          return response;
        } catch (error) {
          entry.error = String(error?.message || error).slice(0, 180);
          entry.finishedAt = Date.now();
          throw error;
        }
      };
    }
    localStorage.setItem("solenos_anonymous_access_token", identity.token);
    localStorage.setItem("solenos_backend_person_id", identity.personId);
    localStorage.setItem("solenos_backend_caregiver_id", identity.caregiverId);
    localStorage.setItem("solenos_anonymous_session_expires_at", identity.expiresAt);
    if (identity.failCompanionPointerWrites) {
      window.__solenosCompanionPointerWriteFailures = 0;
      const originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (String(key).startsWith("solenos_companion_session:")) {
          window.__solenosCompanionPointerWriteFailures += 1;
          throw new DOMException("Simulated browser storage quota failure", "QuotaExceededError");
        }
        return originalSetItem.call(this, key, value);
      };
    }
  }, {
    token: session.access_token,
    personId: session.person.id,
    caregiverId: session.caregiver.id,
    expiresAt: session.expires_at,
    failCompanionPointerWrites: options.failCompanionPointerWrites === true,
    taskContext: options.taskContext ?? null,
  });
  const page = await context.newPage();
  const observed = [];
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  page.on("pageerror", (error) => pageErrors.push(error.stack || error.message));
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("requestfailed", (request) => failedRequests.push({
    method: request.method(),
    url: new URL(request.url()).pathname,
    error: request.failure()?.errorText || "request failed",
  }));
  page.on("response", (response) => { const url = new URL(response.url()); if (url.pathname.startsWith("/api/")) observed.push({ path: url.pathname, status: response.status() }); });
  await page.route("**/api/**", async (route) => {
    try {
      // route.fetch() runs outside Chromium and otherwise bypasses
      // browserContext.setOffline(true). Preserve the browser's offline
      // semantics so offline-queue acceptance tests exercise a real failed
      // browser request rather than a successful Node-side proxy request.
      const browserOnline = await page.evaluate(() => navigator.onLine).catch(() => true);
      if (!browserOnline) {
        await route.abort("internetdisconnected");
        return;
      }
      const source = new URL(route.request().url());
      const target = new URL(source.pathname + source.search, backend);
      const headers = { ...route.request().headers() };
      delete headers.origin;
      let response;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          response = await route.fetch({ url: target.toString(), headers, timeout: 210000 });
          break;
        } catch (error) {
          const message = String(error?.message || error);
          const transientConnectionFailure = /ECONNRESET|ECONNREFUSED|socket hang up/i.test(message);
          if (!transientConnectionFailure || attempt === 2) throw error;
          await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
        }
      }
      if (!response) throw new Error("Backend proxy did not return a response after transient retries");
      // Materialize the upstream body before fulfilling. Passing the APIResponse
      // object through can race with browser navigation/teardown and produce
      // "Fetch response has been disposed" even when the backend answered.
      const responseBody = await response.body();
      const responseHeaders = { ...response.headers() };
      delete responseHeaders["content-encoding"];
      delete responseHeaders["content-length"];
      delete responseHeaders["transfer-encoding"];
      await route.fulfill({
        status: response.status(),
        headers: responseHeaders,
        body: responseBody,
      });
    } catch (error) {
      // Closing a test context may cancel API requests before Playwright reports
      // page.isClosed(). Ignore only that explicit target-closed teardown error.
      const message = String(error?.message || error);
      const targetClosedDuringTeardown = /Target page, context or browser has been closed|TargetClosedError/.test(message);
      // Playwright may invalidate the upstream Fetch response when Chromium
      // aborts an in-flight request during navigation/context teardown. In that
      // case route.fulfill cannot complete, even if request.failure() has not
      // been populated yet. There is no response left to deliver to the browser.
      const responseDisposedDuringAbort = /response (?:has been )?disposed/i.test(message);
      if (
        page.isClosed() ||
        context.pages().length === 0 ||
        targetClosedDuringTeardown ||
        responseDisposedDuringAbort
      ) return;
      throw error;
    }
  });
  await page.goto(new URL(path, frontend).toString(), { waitUntil: "domcontentloaded" });
  return { context, page, observed, pageErrors, consoleErrors, failedRequests };
}

async function browserPageConsumes(page, pathname, observed) {
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  return observed.filter((item) => item.path.includes(pathname));
}

async function verifyMobile(page) {
  await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  assert.ok(
    dimensions.document <= dimensions.viewport + 2,
    `mobile horizontal overflow: ${JSON.stringify(dimensions)}`,
  );
  if ((page.viewportSize()?.width ?? 0) <= 900) {
    const bottomClearance = await page.evaluate(() => {
      const main = document.getElementById("solenos-main-content");
      const nav = document.querySelector(".solenos-mobile-bottom-nav");
      return {
        navHeight: nav?.getBoundingClientRect().height ?? 0,
        mainPaddingBottom: main ? Number.parseFloat(getComputedStyle(main).paddingBottom) : 0,
      };
    });
    assert.ok(bottomClearance.navHeight > 0, "mobile destinations remain visible");
    assert.ok(bottomClearance.mainPaddingBottom >= bottomClearance.navHeight - 1,
      `mobile content must have enough bottom clearance to scroll above the fixed destination bar: ${JSON.stringify(bottomClearance)}`);
  }
}

async function record(name, work) {
  await work();
  results.push(name);
  process.stdout.write(`PASS ${name}\n`);
}

await record("00b seven feature introductions lead to their real primary workflows on mobile", async () => {
  const session = await newSession("phase five feature orientation");
  const consent = await request("/api/v1/consent", {
    method: "POST",
    token: session.access_token,
    body: {
      person_id: session.person.id,
      caregiver_id: session.caregiver.id,
      medical_disclaimer_acknowledged: true,
      privacy_model_acknowledged: true,
      multi_caregiver_acknowledged: true,
      no_advertising_acknowledged: true,
      data_improvement_consent: false,
      accepted_terms_version: "2026-10",
    },
  });
  assert.equal(consent.status, 200, JSON.stringify(consent.payload));

  const journeys = [
    { path: "/workspace/documents", heading: "Documents", action: "Add a document", target: "documents-upload-actions", control: ".documents-upload-action" },
    { path: "/workspace/appointments", heading: "Appointments", action: "Prepare for an appointment", target: "appointment-workspace", control: ".appointment-primary[aria-expanded=true]" },
    { path: "/workspace/handoffs", heading: "Handoffs", action: "Prepare a care summary", target: "prepare-handoff-heading", control: "form button[type=button]" },
    { path: "/workspace/open-loops", heading: "Things that still need attention", action: "Review open matters", target: "followups-needs-attention", control: "#followups-needs-attention h2" },
    { path: "/workspace/reminders", heading: "Reminders", action: "Add a reminder", target: "care-reminder-form", control: "#care-reminder-form button[type=submit]" },
    { path: "/workspace/companion", heading: "Care Assistant", action: "Ask a question", target: "companion-message-input", control: "#companion-message-input" },
    { path: "/workspace/settings", heading: "Settings", action: "Change a preference", target: "settings-panel", control: "#settings-panel [role=tab]" },
  ];

  for (const journey of journeys) {
    const { context, page, pageErrors } = await createBrowserPage(
      session,
      journey.path,
      { width: 360, height: 780 },
    );
    try {
      await page.getByRole("heading", { name: journey.heading, exact: true })
        .first().waitFor({ state: "visible", timeout: 30_000 });
      const contextualHelp = page.locator("details.feature-introduction-help");
      await contextualHelp.waitFor({ state: "visible", timeout: 15_000 });
      const helpSummary = contextualHelp.locator("summary");
      await helpSummary.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => {
        const details = document.querySelector("details.feature-introduction-help");
        return details instanceof HTMLDetailsElement && details.open
          && Boolean(details.querySelector(".contextual-help-content")?.textContent?.trim());
      }, null, { timeout: 5_000 });
      const action = page.getByRole("link", { name: journey.action, exact: true });
      await action.waitFor({ state: "visible", timeout: 15_000 });
      assert.equal(await action.getAttribute("href"), "#" + journey.target,
        journey.path + " primary action must point to its declared workflow");
      const destination = page.locator("#" + journey.target);
      await destination.waitFor({ state: "visible", timeout: 30_000 });
      await page.locator(journey.control).first().waitFor({ state: "visible", timeout: 30_000 });
      await page.evaluate(() => {
        document.documentElement.dataset.solenosTheme = "dark";
        document.documentElement.style.setProperty("--solenos-text-scale", "1.25");
      });
      await verifyMobile(page);
      await action.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction((id) => {
        const element = document.getElementById(id);
        if (!element || window.location.hash !== "#" + id) return false;
        const bounds = element.getBoundingClientRect();
        return bounds.bottom > 0 && bounds.top < window.innerHeight && document.activeElement === element;
      }, journey.target, { timeout: 10_000 });
      await verifyMobile(page);
      assert.deepEqual(pageErrors, [], journey.path + " must not produce browser runtime errors");
    } finally {
      await context.close();
    }
  }

  const failedOpenLoops = await createBrowserPage(
    session,
    "/workspace/open-loops",
    { width: 390, height: 844 },
  );
  try {
    await failedOpenLoops.page.route("**/api/v1/open-loops**", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Controlled Phase 5 unavailable-state test" }),
      }),
    );
    await failedOpenLoops.page.route("**/api/v1/care-continuity/situation-understanding**", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Controlled Phase 5 assessment unavailable-state test" }),
      }),
    );
    await failedOpenLoops.page.reload({ waitUntil: "domcontentloaded" });
    await failedOpenLoops.page.getByRole("heading", { name: "Saved care information is unavailable", exact: true })
      .waitFor({ state: "visible", timeout: 30_000 });
    const action = failedOpenLoops.page.getByRole("link", { name: "Review open matters", exact: true });
    await action.click();
    await failedOpenLoops.page.waitForFunction(() => {
      const target = document.getElementById("followups-needs-attention");
      return window.location.hash === "#followups-needs-attention"
        && Boolean(target)
        && target.getBoundingClientRect().bottom > 0;
    }, null, { timeout: 10_000 });
  } finally {
    await failedOpenLoops.context.close();
  }
});

// Exercise concurrent real PostgreSQL-backed reads at the same time a caregiver
// dashboard can fan out to its independent panels. This catches connection-pool
// exhaustion that single-route smoke tests cannot reveal.
await record("00 concurrent caregiver dashboard reads respect access permissions", async () => {
  const session = await newSession("concurrent dashboard reads");
  const personId = session.person.id;
  // These dashboard endpoints are consent-gated by design. Establish the
  // required person-specific consent before measuring concurrent read load;
  // otherwise the test measures authorization denials rather than pool health.
  const consent = await request("/api/v1/consent", {
    method: "POST",
    token: session.access_token,
    body: {
      person_id: personId,
      caregiver_id: session.caregiver.id,
      medical_disclaimer_acknowledged: true,
      privacy_model_acknowledged: true,
      multi_caregiver_acknowledged: true,
      no_advertising_acknowledged: true,
      data_improvement_consent: false,
      accepted_terms_version: "2026-10",
    },
  });
  assert.equal(consent.status, 200, JSON.stringify(consent.payload));
  assert.equal(consent.payload.verified, true);
  const paths = [
    "/api/v1/care-profile",
    "/api/v1/notifications/unread-count",
    "/api/v1/open-loops",
    "/api/v1/handoffs/inbox",
    "/api/v1/handoffs/outbox",
    "/api/v1/handoffs/directory/recipients",
    "/api/v1/caregiver-access/responsibility-transfers",
    "/api/v1/caregiver-access/primary-transfers",
    "/api/v1/caregiver-communications",
    `/api/v1/caregiver-activities/${encodeURIComponent(personId)}?limit=30`,
    `/api/v1/multi-caregiver-summary/${encodeURIComponent(personId)}?person_id=${encodeURIComponent(personId)}`,
  ];
  const responses = await Promise.all(
    Array.from({ length: 16 }, (_, index) =>
      request(paths[index % paths.length], { token: session.access_token }),
    ),
  );
  const failures = responses
    .map((response, index) => ({ path: paths[index % paths.length], status: response.status }))
    .filter((response) => {
      if (response.status === 200) return false;
      // Handoff inbox and recipient-directory reads require the explicit
      // manage_handoffs permission. A new anonymous caregiver has not granted
      // that access yet, so 403 is the correct privacy outcome, not a pool failure.
      return !(
        response.status === 403 &&
        ["/api/v1/handoffs/inbox", "/api/v1/handoffs/directory/recipients"].includes(response.path)
      );
    });
  assert.deepEqual(failures, [], "concurrent reads must succeed or return the expected consent-protected denial");
});

// 0a. First-time entry stays direct; action-specific consent still protects feedback writes.
const firstUseSessionResponse = await request("/api/v1/sessions/anonymous", {
  method: "POST",
  body: { caregiver_name: "First-use caregiver" },
});
assert.equal(firstUseSessionResponse.status, 201, JSON.stringify(firstUseSessionResponse.payload));
const firstUseSession = firstUseSessionResponse.payload;
await record("00a first-use orientation, optional recipient details and action-specific consent", async () => {
  const { context, page, pageErrors } = await createBrowserPage(
    firstUseSession,
    "/workspace",
    { width: 390, height: 844 },
  );
  await page.getByRole("heading", { name: "Today", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await page.getByText("Welcome to SolenOS", { exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await page.getByText("Early access · We're testing SolenOS", { exact: true })
    .waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("heading", { name: "Who is this care record for?" })
    .waitFor({ state: "visible", timeout: 10_000 });
  await verifyMobile(page);
  for (const label of ["Add a care update", "Upload a document", "Ask the Care Assistant a question"]) {
    assert.equal(await page.getByRole("button", { name: new RegExp(label) }).isVisible(), true,
      `first-use screen must expose ${label}`);
  }
  assert.equal(await page.locator("#first-use-recipient-name").getAttribute("required"), null,
    "recipient name must not be mandatory");
  assert.equal(await page.locator("#first-use-relationship").getAttribute("required"), null,
    "relationship must remain optional");

  // Feedback is available but cannot be submitted until its separate,
  // explicit improvement opt-in is recorded.
  await page.getByRole("button", { name: "Share feedback", exact: true }).click();
  await page.getByLabel("Something isn't working").check();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByRole("alert")
    .filter({ hasText: "Turn on optional improvement feedback in Privacy settings before sending feedback." })
    .waitFor({ state: "visible", timeout: 10_000 });
  assert.equal(await page.getByText("Thank you — we have recorded your feedback for our team.").count(), 0,
    "feedback must not show success without consent");

  await page.getByRole("button", { name: "Continue to Today", exact: true }).click();
  await page.getByText("Welcome to SolenOS", { exact: true })
    .waitFor({ state: "hidden", timeout: 10_000 });
  const persistedProfile = await request("/api/v1/care-profile", { token: firstUseSession.access_token });
  assert.equal(persistedProfile.status, 200, JSON.stringify(persistedProfile.payload));
  assert.ok(persistedProfile.payload.first_use_orientation_completed_at,
    "Continue to Today must persist first-use completion on the caregiver identity");
  assert.equal(persistedProfile.payload.name, "Care recipient",
    "skipping recipient details must not create a fabricated recipient name");

  const consentStatus = await request(
    `/api/v1/consent?person_id=${encodeURIComponent(firstUseSession.person.id)}`,
    { token: firstUseSession.access_token },
  );
  assert.equal(consentStatus.status, 200, JSON.stringify(consentStatus.payload));
  assert.equal(consentStatus.payload.verified, false,
    "opening Today must not silently record required consent");
  assert.equal(consentStatus.payload.required, true);
  assert.equal(consentStatus.payload.profile?.data_improvement_consent, false);

  const directFeedback = await request("/api/v1/feedback", {
    token: firstUseSession.access_token,
    method: "POST",
    body: {
      person_id: firstUseSession.person.id,
      caregiver_id: firstUseSession.caregiver.id,
      category: "help_improve",
      detail: "direct API consent-boundary test",
    },
  });
  assert.equal(directFeedback.status, 403,
    "direct API feedback writes must enforce consent even when the browser UI is bypassed");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByText("Welcome back", { exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  assert.equal(await page.getByText("Welcome to SolenOS", { exact: true }).count(), 0,
    "returning visit must not repeat the full first-use orientation");

  // Direct route navigation remains available; protected writes are enforced
  // by their own server-side consent checks rather than a blanket route gate.
  await page.goto(new URL("/workspace/daily-care", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Add an update", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await verifyMobile(page);
  await page.goto(new URL("/workspace/documents", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Documents", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await verifyMobile(page);
  await page.goto(new URL("/workspace/companion", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Care Assistant", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await verifyMobile(page);
  assert.deepEqual(pageErrors, [], `first-use orientation and direct workspace destinations must not throw browser errors: ${JSON.stringify(pageErrors)}`);
  await context.close();

  // A separate first-time caregiver chooses to save the optional recipient
  // details. Verify the server-persisted profile, then verify a fresh render
  // restores the completed orientation and the saved recipient name.
  const detailsSessionResponse = await request("/api/v1/sessions/anonymous", {
    method: "POST",
    body: { caregiver_name: "Optional-details caregiver" },
  });
  assert.equal(detailsSessionResponse.status, 201, JSON.stringify(detailsSessionResponse.payload));
  const detailsSession = detailsSessionResponse.payload;
  const detailsBrowser = await createBrowserPage(
    detailsSession,
    "/workspace",
    { width: 390, height: 844 },
  );
  await detailsBrowser.page.getByRole("heading", { name: "Today", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await detailsBrowser.page.locator("#first-use-recipient-name").fill("Margaret Example");
  await detailsBrowser.page.locator("#first-use-relationship").fill("Daughter");
  await detailsBrowser.page.getByRole("button", { name: "Continue to Today", exact: true }).click();
  await detailsBrowser.page.getByText("Welcome back", { exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  const savedOptionalProfile = await request("/api/v1/care-profile", {
    token: detailsSession.access_token,
  });
  assert.equal(savedOptionalProfile.status, 200, JSON.stringify(savedOptionalProfile.payload));
  assert.equal(savedOptionalProfile.payload.name, "Margaret Example",
    "optional recipient name must be saved to the caregiver's persisted care profile");
  assert.equal(savedOptionalProfile.payload.relationship, "Daughter",
    "optional caregiver relationship must be saved to the caregiver's persisted care profile");
  await detailsBrowser.page.reload({ waitUntil: "domcontentloaded" });
  await detailsBrowser.page.getByRole("heading", { name: "Care for Margaret Example", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  assert.deepEqual(detailsBrowser.pageErrors, [],
    "saving optional first-use details and restoring the returning-caregiver view must not throw browser errors");
  await detailsBrowser.context.close();
});
// Run the Companion schema preflight after the onboarding-specific browser acceptance,
// so an unrelated API schema failure cannot prevent the first-use journey from executing.
const openApiResponse = await fetch(new URL("/openapi.json", backend));
assert.equal(openApiResponse.status, 200, "the isolated backend must expose its active API contract");
const openApi = await openApiResponse.json();
assert.ok(
  openApi.components?.schemas?.QwenAssistRequest?.properties?.source_event_id,
  "Companion assist requests must accept a source-event anchor for LCR-grounded interpretation",
);
const sourceEventIdSchema = openApi.components.schemas.QwenAssistRequest.properties.source_event_id;
const sourceEventIdStringSchema = sourceEventIdSchema.maxLength !== undefined
  ? sourceEventIdSchema
  : sourceEventIdSchema.anyOf?.find((schema) => schema.type === "string");
assert.equal(
  sourceEventIdStringSchema?.maxLength,
  128,
  "source-event anchors must use the same bounded identifier contract as persisted care events",
);

// 0b. A linked account can restore its server-bound care record after browser storage is cleared.
const restoreSession = await newSession("account restore after storage clear");
const restoreEmail = `restore-${randomUUID()}@example.test`;
const restorePassword = "CI-account-restore-passphrase-2026!";
const restoreConsent = await request("/api/v1/consent", {
  token: restoreSession.access_token,
  method: "POST",
  body: {
    person_id: restoreSession.person.id,
    caregiver_id: restoreSession.caregiver.id,
    medical_disclaimer_acknowledged: true,
    privacy_model_acknowledged: true,
    multi_caregiver_acknowledged: true,
    no_advertising_acknowledged: true,
    data_improvement_consent: false,
    accepted_terms_version: "2026-10",
  },
});
assert.equal(restoreConsent.status, 200, JSON.stringify(restoreConsent.payload));
const restoreProfile = await request("/api/v1/care-profile", {
  token: restoreSession.access_token,
  method: "PUT",
  body: {
    name: "Recovered care recipient",
    relationship: "Daughter",
    condition: null,
  },
});
assert.equal(restoreProfile.status, 200, JSON.stringify(restoreProfile.payload));
const restoreCompletion = await request("/api/v1/care-profile/orientation-complete", {
  token: restoreSession.access_token,
  method: "POST",
  body: {},
});
assert.equal(restoreCompletion.status, 200, JSON.stringify(restoreCompletion.payload));
const accountCreated = await request("/api/v1/accounts", {
  token: restoreSession.access_token,
  method: "POST",
  body: { email: restoreEmail, password: restorePassword },
});
assert.equal(accountCreated.status, 201, JSON.stringify(accountCreated.payload));
await record("00b existing account restores the saved care record after browser storage is cleared", async () => {
  const { context, page, pageErrors } = await createBrowserPage(
    restoreSession,
    "/start",
    { width: 390, height: 844 },
  );
  await page.evaluate(() => window.localStorage.clear());
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByText("Already have a SolenOS account? Sign in", { exact: true }).click();
  await page.locator("#existing-account-email").fill(restoreEmail);
  await page.locator("#existing-account-password").fill(restorePassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/workspace", { timeout: 20_000 });
  await page.getByText("Welcome back", { exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await page.locator(".care-context-bar")
    .getByText("Care for Recovered care recipient", { exact: true })
    .waitFor({ state: "visible", timeout: 10_000 });
  assert.deepEqual(pageErrors, [], `account restoration must not throw browser errors: ${JSON.stringify(pageErrors)}`);
  await context.close();
});

// 0. First-time caregiver: focused welcome, first capture, durable save, then returning record.
const firstVisitSession = await newSession("first visit capture");
const firstVisitConsent = await request("/api/v1/consent", {
  token: firstVisitSession.access_token,
  method: "POST",
  body: {
    person_id: firstVisitSession.person.id,
    caregiver_id: firstVisitSession.caregiver.id,
    medical_disclaimer_acknowledged: true,
    privacy_model_acknowledged: true,
    multi_caregiver_acknowledged: true,
    no_advertising_acknowledged: true,
    data_improvement_consent: true,
    accepted_terms_version: "2026-10",
  },
});
assert.equal(firstVisitConsent.status, 200, JSON.stringify(firstVisitConsent.payload));
assert.equal(firstVisitConsent.payload.verified, true);
assert.equal(firstVisitConsent.payload.profile?.data_improvement_consent, true);
await record("00 first-time and returning caregivers share Today and the same LCR projection", async () => {
  const { context, page, pageErrors } = await createBrowserPage(
    firstVisitSession,
    "/workspace",
    { width: 390, height: 844 },
  );
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.getByRole("heading", { name: "Today", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await page.getByRole("heading", { name: "Current care picture", exact: true }).first()
    .waitFor({ state: "visible", timeout: 15_000 });
  await page.getByText("Your Care Record starts here", { exact: true })
    .waitFor({ state: "visible", timeout: 15_000 });
  assert.equal(
    await page.locator(".solenos-first-visit-mode").count(),
    0,
    "first-time caregivers must not be routed into a separate capture-only presentation",
  );
  const firstContributionLink = page.locator("#solenos-main-content")
    .getByRole("link", { name: "Add an update", exact: true }).first();
  assert.equal(
    await firstContributionLink.isVisible(),
    true,
    "the shared empty state must provide a direct first contribution path",
  );
  assert.equal(
    await page.getByRole("link", { name: "Upload a medical document", exact: true }).isVisible(),
    true,
    "the shared empty state must expose the existing document workflow",
  );

  const firstNote = "Mum has been forgetting whether she has eaten breakfast.";
  await firstContributionLink.click();
  await page.getByRole("heading", { name: "Add an update", exact: true })
    .waitFor({ state: "visible", timeout: 15_000 });
  await page.getByRole("button", { name: /Describe an update/ }).click();
  await page.getByRole("textbox", { name: "Your update", exact: true }).fill(firstNote);
  const saveResponsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/v1/daily-care/entries" &&
    response.request().method() === "POST",
    { timeout: 30_000 },
  );
  await page.getByRole("button", { name: "Save update", exact: true }).click();
  const saveResponse = await saveResponsePromise;
  const receipt = await saveResponse.json().catch(() => null);
  assert.equal(saveResponse.status(), 200, JSON.stringify(receipt));
  assert.equal(receipt?.success, true, "Daily Care must confirm the saved capture");
  assert.equal(typeof receipt?.id, "string", "the save receipt must identify the persisted care event");
  assert.ok(receipt?.id, "the saved care event ID must not be empty");
  assert.ok(Array.isArray(receipt?.evidence_ids) && receipt.evidence_ids.length > 0,
    "the saved care event must retain its linked evidence");
  await page.getByText("Your original update was saved to your Care Record.", { exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });

  const eventHistory = await request(
    `/api/v1/events/${encodeURIComponent(firstVisitSession.person.id)}`,
    { token: firstVisitSession.access_token },
  );
  assert.equal(eventHistory.status, 200, JSON.stringify(eventHistory.payload));
  assert.ok(
    eventHistory.payload.some((item) => item.id === receipt.id && Array.isArray(item.evidence_ids) && item.evidence_ids.some((id) => receipt.evidence_ids.includes(id))),
    "the original first update must be retrievable from the authenticated event history",
  );
  const currentCare = await request("/api/v1/care-continuity/current-care", {
    token: firstVisitSession.access_token,
  });
  assert.equal(currentCare.status, 200, JSON.stringify(currentCare.payload));
  assert.ok(
    currentCare.payload.items.some((item) => item.id === receipt.id && item.evidence_ids?.some((id) => receipt.evidence_ids.includes(id))),
    "the same persisted event and evidence must appear in the authoritative LCR projection",
  );

  await page.goto(new URL("/workspace", frontend).toString());
  await page.getByRole("heading", { name: "Today", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await page.getByRole("heading", { name: "Current care picture", exact: true }).first()
    .waitFor({ state: "visible", timeout: 15_000 });
  await page.getByText(firstNote, { exact: true }).first()
    .waitFor({ state: "visible", timeout: 15_000 });
  assert.equal(
    await page.getByText("Your Care Record starts here", { exact: true }).count(),
    0,
    "a returning caregiver must see the populated state of the same Today architecture",
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Today", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await page.getByRole("heading", { name: "Current care picture", exact: true }).first()
    .waitFor({ state: "visible", timeout: 15_000 });
  await page.getByText(firstNote, { exact: true }).first()
    .waitFor({ state: "visible", timeout: 15_000 });

  await page.goto(new URL("/workspace?prompt=first%20question&prompt=second%20question", frontend).toString());
  await page.getByRole("heading", { name: "Today", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await page.getByRole("heading", { name: "Current care picture", exact: true }).first()
    .waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForFunction(() => !new URLSearchParams(window.location.search).has("prompt"));
  assert.equal(await page.locator(".today-companion-entry").count(), 0,
    "repeated Companion prompt parameters must not open an ambiguous question workspace");

  await page.goto(new URL(`/workspace?prompt=${encodeURIComponent("What has changed in the care record?")}`, frontend).toString());
  await page.getByRole("heading", { name: "Today", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await page.getByRole("heading", { name: "Current care picture", exact: true }).first()
    .waitFor({ state: "visible", timeout: 15_000 });
  const companionEntry = page.locator(".today-companion-entry");
  await companionEntry.waitFor({ state: "visible", timeout: 15_000 });
  assert.equal(
    await page.locator("#companion-message-input").inputValue(),
    "What has changed in the care record?",
    "a valid Companion prompt must be prefilled without being sent automatically",
  );
  await page.waitForFunction(() => !new URLSearchParams(window.location.search).has("prompt"));
  const careRemainsFirst = await page.evaluate(() => {
    const careHeading = Array.from(document.querySelectorAll("h1, h2, h3, h4"))
      .find((element) => element.textContent?.trim() === "Current care picture");
    const companion = document.querySelector(".today-companion-entry");
    return Boolean(careHeading && companion &&
      (careHeading.compareDocumentPosition(companion) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  assert.equal(careRemainsFirst, true, "a valid Companion prompt must not displace the current care picture");
  await page.goBack({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Today", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await page.getByRole("heading", { name: "Current care picture", exact: true }).first()
    .waitFor({ state: "visible", timeout: 15_000 });
  await verifyMobile(page);
  assert.deepEqual(pageErrors, [], `first-time and returning caregiver Today journeys must not throw browser errors: ${JSON.stringify(pageErrors)}`);
  await context.close();
});

await record("00a Home never presents a failed LCR retrieval as an empty record", async () => {
  const { context, page, pageErrors } = await createBrowserPage(
    firstVisitSession,
    "/workspace",
    { width: 390, height: 844 },
  );
  await page.route("**/api/v1/care-continuity/current-care*", (route) => route.fulfill({
    status: 503,
    contentType: "application/json",
    body: JSON.stringify({ detail: "Temporary current-care retrieval failure for acceptance testing." }),
  }));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByText("We couldn’t load your care information. Please try again.", { exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  assert.equal(
    await page.getByText("Your Care Record starts here", { exact: true }).count(),
    0,
    "a failed current-care read must never be rendered as a confirmed empty Care Record",
  );
  assert.deepEqual(pageErrors, [], `Today retrieval failure must remain recoverable without browser errors: ${JSON.stringify(pageErrors)}`);
  await context.close();
});

await record("01 first caregiver session", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.route("**/api/**", async (route) => {
    const source = new URL(route.request().url());
    const target = new URL(source.pathname + source.search, backend);
    const headers = { ...route.request().headers() };
    delete headers.origin;
    try {
      const response = await route.fetch({ url: target.toString(), headers, timeout: 210000 });
      if (page.isClosed()) return;
      await route.fulfill({ response });
    } catch (error) {
      if (page.isClosed()) return;
      throw error;
    }
  });
  await page.goto(new URL("/start", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: "Start Adding Care Information", exact: true }).click();
  await page.getByRole("heading", { name: "Today", exact: true }).waitFor({ timeout: 25_000 });
  await page.getByRole("link", { name: "Add an update", exact: true }).first().click();
  await page.getByRole("heading", { name: "Add an update", exact: true }).waitFor({ timeout: 15_000 });
  await page.waitForFunction(() => Boolean(
    localStorage.getItem("solenos_anonymous_access_token") &&
    localStorage.getItem("solenos_backend_person_id") &&
    localStorage.getItem("solenos_backend_caregiver_id")
  ), { timeout: 25_000 });
  const identity = await page.evaluate(() => ({
    token: localStorage.getItem("solenos_anonymous_access_token"),
    personId: localStorage.getItem("solenos_backend_person_id"),
    caregiverId: localStorage.getItem("solenos_backend_caregiver_id"),
  }));
  const person = await request(`/api/v1/persons/${encodeURIComponent(identity.personId)}`, { token: identity.token });
  assert.equal(person.status, 200, JSON.stringify(person.payload));
  assert.equal(person.payload.id, identity.personId);
  assert.ok(identity.caregiverId);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction((expected) =>
    localStorage.getItem("solenos_backend_person_id") === expected.personId &&
    localStorage.getItem("solenos_backend_caregiver_id") === expected.caregiverId &&
    Boolean(localStorage.getItem("solenos_anonymous_access_token")),
    { personId: identity.personId, caregiverId: identity.caregiverId },
    { timeout: 15_000 },
  );
  await verifyMobile(page);
  await context.close();
});

// Shared persisted session for the remaining independently scoped journey checks.
// This matrix exercises the returning-caregiver workspace, so establish consent
// and one durable care entry before opening Daily Care. The first-visit journey
// above independently verifies the empty-record experience.
let session = await newSession("critical journey matrix");
const shareSession = session;
const identity = auth(session);
const shareAppointment = await request("/api/v1/appointments", {
  token: identity.token,
  method: "POST",
  body: {
    person_id: identity.personId,
    title: "Primary care follow-up",
    scheduled_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    provider: "Primary care clinician",
    healthcare_org: "E2E clinic",
    preparation_notes: "Review the caregiver's recorded follow-up.",
    status: "scheduled",
    created_by_caregiver_id: identity.caregiverId,
  },
});
assert.ok([200, 201].includes(shareAppointment.status), JSON.stringify(shareAppointment.payload));
assert.ok(shareAppointment.payload?.id, "appointment export acceptance needs a persisted appointment fixture");
const matrixConsent = await request("/api/v1/consent", {
  token: identity.token,
  method: "POST",
  body: {
    person_id: identity.personId,
    caregiver_id: identity.caregiverId,
    medical_disclaimer_acknowledged: true,
    privacy_model_acknowledged: true,
    multi_caregiver_acknowledged: true,
    no_advertising_acknowledged: true,
    data_improvement_consent: true,
    accepted_terms_version: "2026-10",
  },
});
assert.equal(matrixConsent.status, 200, JSON.stringify(matrixConsent.payload));
assert.equal(matrixConsent.payload.verified, true);
const matrixSeed = await request("/api/v1/daily-care/entries", {
  token: identity.token,
  method: "POST",
  body: {
    person_id: identity.personId,
    caregiver_id: identity.caregiverId,
    capture_idempotency_key: randomUUID(),
    capture_kind: "natural_language_update",
    notes: "Mum slept poorly last night and seemed more unsettled this morning.",
  },
});
assert.equal(matrixSeed.status, 200, JSON.stringify(matrixSeed.payload));
assert.equal(matrixSeed.payload.success, true, JSON.stringify(matrixSeed.payload));
assert.ok(matrixSeed.payload.id, "the returning-caregiver journey requires one persisted care entry");
const unique = (prefix) => `${prefix}-${randomUUID()}`;

await record("01aa Person's Voice persistence, provenance, correction, conflict and withdrawal", async () => {
  const originalText = "I prefer tea before breakfast.";
  const original = await request("/api/v1/care-continuity/assertions", {
    token: identity.token,
    method: "POST",
    body: {
      subject_type: "person",
      subject_id: identity.personId,
      field: "persons_voice.personal_preferences",
      assertion_kind: "current_state",
      epistemic_state: "reported",
      asserted_value: originalText,
      source_label: "Person’s Voice",
      source_text: originalText,
      source_context: {
        kind: "persons_voice",
        category: "personal_preferences",
        source_kind: "direct_expression",
        contributor_label: "Daughter",
      },
      event_time_text: null,
    },
  });
  assert.equal(original.status, 201, JSON.stringify(original.payload));
  assert.equal(original.payload.assertion_status, "reported");
  assert.equal(original.payload.epistemic_state, "reported");
  assert.equal(original.payload.event_time_text, null, "an unknown event date must remain unknown");
  assert.equal(original.payload.observed_at, null, "a direct expression must not receive a fabricated observation timestamp");

  const conflictingText = "I prefer coffee before breakfast.";
  const conflicting = await request("/api/v1/care-continuity/assertions", {
    token: identity.token,
    method: "POST",
    body: {
      subject_type: "person",
      subject_id: identity.personId,
      field: "persons_voice.personal_preferences",
      assertion_kind: "current_state",
      epistemic_state: "reported",
      asserted_value: conflictingText,
      source_label: "Person’s Voice",
      source_text: conflictingText,
      source_context: {
        kind: "persons_voice",
        category: "personal_preferences",
        source_kind: "third_party_report",
        contributor_label: "Son",
      },
      event_time_text: null,
    },
  });
  assert.equal(conflicting.status, 201, JSON.stringify(conflicting.payload));

  const beforeCorrection = await request("/api/v1/care-continuity/assertions/" + identity.personId + "?limit=100", {
    token: identity.token,
  });
  assert.equal(beforeCorrection.status, 200, JSON.stringify(beforeCorrection.payload));
  assert.ok(beforeCorrection.payload.some((row) => row.id === original.payload.id && row.source_context?.kind === "persons_voice"));
  assert.ok(beforeCorrection.payload.some((row) => row.id === conflicting.payload.id),
    "a conflicting third-party report must coexist rather than silently overwrite the direct expression");

  const correctedText = "I prefer tea after breakfast.";
  const correction = await request(
    `/api/v1/care-continuity/person-voice/${encodeURIComponent(original.payload.id)}/corrections`,
    {
      token: identity.token,
      method: "POST",
      body: {
        asserted_value: correctedText,
        category: "personal_preferences",
        source_kind: "direct_expression",
        contributor_label: "Daughter",
        communication_method: null,
        support_used: null,
        event_time_text: null,
        correction_reason: "The earlier preference wording was inaccurate.",
        expected_assertion_status: original.payload.assertion_status,
        expected_asserted_value: originalText,
      },
    },
  );
  assert.equal(correction.status, 201, JSON.stringify(correction.payload));

  const afterCorrection = await request("/api/v1/care-continuity/assertions/" + identity.personId + "?limit=100", {
    token: identity.token,
  });
  assert.equal(afterCorrection.status, 200, JSON.stringify(afterCorrection.payload));
  const superseded = afterCorrection.payload.find((row) => row.id === original.payload.id);
  const replacement = afterCorrection.payload.find((row) => row.id === correction.payload.replacement_assertion.id);
  const stillConflicting = afterCorrection.payload.find((row) => row.id === conflicting.payload.id);
  assert.equal(superseded?.assertion_status, "superseded", "the prior wording must remain in history as superseded");
  assert.equal(replacement?.asserted_value, correctedText);
  assert.equal(replacement?.assertion_status, "reported");
  assert.equal(stillConflicting?.assertion_status, "reported", "correction of one report must not erase a separate report");
  assert.equal(superseded?.latest_revision?.revision_number, 2, "the initial creation and subsequent superseding correction must both remain in the append-only revision history");

  const foreignSession = await newSession("person-voice cross-record correction isolation");
  const foreign = auth(foreignSession);
  const crossRecordCorrection = await request(
    `/api/v1/care-continuity/person-voice/${encodeURIComponent(correction.payload.replacement_assertion.id)}/corrections`,
    {
      token: foreign.token,
      method: "POST",
      body: {
        asserted_value: "Cross-record correction attempt",
        category: "personal_preferences",
        source_kind: "direct_expression",
        contributor_label: "Daughter",
        communication_method: null,
        support_used: null,
        event_time_text: null,
        correction_reason: "Attempted correction from another care record.",
        expected_assertion_status: "reported",
        expected_asserted_value: correctedText,
      },
    },
  );
  assert.equal(crossRecordCorrection.status, 404, JSON.stringify(crossRecordCorrection.payload));

  const withdrawn = await request("/api/v1/care-continuity/assertions/" + correction.payload.replacement_assertion.id + "/status", {
    token: identity.token,
    method: "PATCH",
    body: {
      assertion_status: "withdrawn",
      expected_assertion_status: "reported",
      reason: "The person later asked us to remove this entry.",
    },
  });
  assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.payload));
  assert.equal(withdrawn.payload.assertion_status, "withdrawn");

  const afterWithdrawal = await request("/api/v1/care-continuity/assertions/" + identity.personId + "?limit=100", {
    token: identity.token,
  });
  assert.equal(afterWithdrawal.status, 200, JSON.stringify(afterWithdrawal.payload));
  assert.equal(afterWithdrawal.payload.find((row) => row.id === correction.payload.replacement_assertion.id)?.assertion_status, "withdrawn");
});

await record("01a dementia profile review window and observation persistence are person-scoped", async () => {
  const foreignSession = await newSession("dementia observation isolation");
  const foreign = auth(foreignSession);
  const profileField = "dementia_profile.wandering_getting_lost";
  const conflictingProfileValue = `Conflicting-scope attempt ${randomUUID()}`;
  const conflictingProfileWrite = await request("/api/v1/care-continuity/assertions", {
    token: identity.token,
    method: "POST",
    body: {
      subject_type: "person",
      subject_id: identity.personId,
      field: profileField,
      assertion_kind: "current_state",
      epistemic_state: "reported",
      asserted_value: conflictingProfileValue,
      source_label: "Caregiver-provided care profile",
      source_text: conflictingProfileValue,
      review_after_days: 90,
      // A conflicting client identity is rejected; it cannot override the bearer session.
      person_id: foreign.personId,
    },
  });
  assert.equal(conflictingProfileWrite.status, 403, JSON.stringify(conflictingProfileWrite.payload));
  assert.match(JSON.stringify(conflictingProfileWrite.payload), /Conflicting care-record scope/);

  const profileValue = `Caregiver report ${randomUUID()}`;
  const profileWrite = await request("/api/v1/care-continuity/assertions", {
    token: identity.token,
    method: "POST",
    body: {
      subject_type: "person",
      subject_id: identity.personId,
      field: profileField,
      assertion_kind: "current_state",
      epistemic_state: "reported",
      asserted_value: profileValue,
      source_label: "Caregiver-provided care profile",
      source_text: profileValue,
      review_after_days: 90,
      is_baseline: true,
      replace_baseline: true,
      person_id: identity.personId,
    },
  });
  assert.equal(profileWrite.status, 201, JSON.stringify(profileWrite.payload));
  assert.equal(profileWrite.payload.person_id, identity.personId);
  assert.equal(profileWrite.payload.review_after_days, 90);
  const profileAccepted = await request(
    `/api/v1/care-continuity/assertions/${profileWrite.payload.id}/status`,
    {
      token: identity.token,
      method: "PATCH",
      body: {
        assertion_status: "accepted",
        expected_assertion_status: profileWrite.payload.assertion_status || "reported",
        expected_asserted_value: profileWrite.payload.asserted_value || "",
        expected_review_after_days: profileWrite.payload.review_after_days ?? 90,
        review_after_days: 90,
      },
    },
  );
  assert.equal(profileAccepted.status, 200, JSON.stringify(profileAccepted.payload));

  const profileRead = await request(`/api/v1/care-continuity/assertions/${identity.personId}?limit=100`, {
    token: identity.token,
  });
  assert.equal(profileRead.status, 200, JSON.stringify(profileRead.payload));
  const acceptedProfile = profileRead.payload.find((row) => row.id === profileWrite.payload.id);
  assert.ok(acceptedProfile, "the caregiver-selected review window and profile value must persist");
  assert.equal(acceptedProfile.assertion_status, "accepted");
  assert.equal(acceptedProfile.is_baseline, true, "a caregiver-reviewed profile detail must become the individual starting point");
  assert.ok(!profileRead.payload.some((row) => row.asserted_value === conflictingProfileValue),
    "a conflicting client identity must not create a care assertion");

  const occurredAt = new Date(Date.now() - 60_000).toISOString();
  const conflictingDescription = `Conflicting-scope observation attempt ${randomUUID()}`;
  const conflictingObservationWrite = await request("/api/v1/care-continuity/caregiver-observations", {
    token: identity.token,
    method: "POST",
    body: {
      observation_category: "dementia.wandering",
      description: conflictingDescription,
      observation_type: "direct",
      epistemic_status: "observed",
      observed_at: occurredAt,
      // A conflicting client identity must be rejected, not used for authorization.
      person_id: foreign.personId,
    },
  });
  assert.equal(conflictingObservationWrite.status, 403, JSON.stringify(conflictingObservationWrite.payload));
  assert.match(JSON.stringify(conflictingObservationWrite.payload), /Conflicting care-record scope/);

  const description = `Observed dementia-care event ${randomUUID()}`;
  const observationWrite = await request("/api/v1/care-continuity/caregiver-observations", {
    token: identity.token,
    method: "POST",
    body: {
      observation_category: "dementia.wandering",
      description,
      observation_type: "direct",
      epistemic_status: "observed",
      observed_at: occurredAt,
      person_id: identity.personId,
    },
  });
  assert.equal(observationWrite.status, 201, JSON.stringify(observationWrite.payload));
  assert.equal(observationWrite.payload.person_id, identity.personId);
  assert.equal(observationWrite.payload.reported_by_caregiver_id, identity.caregiverId);
  assert.ok(observationWrite.payload.recorded_at, "server receipt time must be recorded");
  assert.ok(observationWrite.payload.observed_at, "event time must be preserved separately");
  assert.equal(observationWrite.payload.observation_type, "DIRECT");

  const observationRead = await request("/api/v1/care-continuity/caregiver-observations?limit=100", {
    token: identity.token,
  });
  assert.equal(observationRead.status, 200, JSON.stringify(observationRead.payload));
  assert.ok(observationRead.payload.some((row) =>
    row.id === observationWrite.payload.id && row.description === description
  ), "the original observation must be retrievable");
  assert.ok(!observationRead.payload.some((row) => row.description === conflictingDescription),
    "a conflicting client identity must not create an observation");

  const currentCare = await request("/api/v1/care-continuity/current-care", {
    token: identity.token,
  });
  assert.equal(currentCare.status, 200, JSON.stringify(currentCare.payload));
  assert.ok(currentCare.payload.items.some((item) =>
    item.id === observationWrite.payload.id && item.source_collection === "caregiver_observations"
  ), "the saved dementia observation must appear in the existing Living Care Record projection");

  const foreignRead = await request("/api/v1/care-continuity/caregiver-observations?limit=100", {
    token: foreign.token,
  });
  assert.equal(foreignRead.status, 200, JSON.stringify(foreignRead.payload));
  assert.ok(!foreignRead.payload.some((row) => row.id === observationWrite.payload.id),
    "another care record must not retrieve this observation");
  const foreignCorrection = await request(
    `/api/v1/care-continuity/caregiver-observations/${encodeURIComponent(observationWrite.payload.id)}`,
    {
      token: foreign.token,
      method: "PATCH",
      body: { description: "Unauthorized cross-person correction attempt." },
    },
  );
  assert.equal(foreignCorrection.status, 404,
    "another care record must not update or discover this observation");

  const { context, page, observed, pageErrors } = await createBrowserPage(session, "/workspace/care-continuity");
  await page.getByRole("heading", { name: "Your Care Record" }).first().waitFor({ timeout: 20_000 });
  const dementiaDisclosure = page.locator("details.lcr-history-details").filter({
    has: page.getByText("Dementia care profile and observations", { exact: true }),
  });
  const dementiaSummary = dementiaDisclosure.locator(":scope > summary");
  await dementiaSummary.waitFor({ state: "visible", timeout: 10_000 });
  await dementiaSummary.scrollIntoViewIfNeeded();
  await dementiaSummary.click();
  await page.waitForFunction(() => {
    const summary = [...document.querySelectorAll("details.lcr-history-details > summary")]
      .find((item) => item.textContent?.trim() === "Dementia care profile and observations");
    return summary?.parentElement instanceof HTMLDetailsElement && summary.parentElement.open;
  }, undefined, { timeout: 10_000 });
  await page.evaluate(() => {
    window.__personIdChangeEventsAfterStableLoad = 0;
    window.addEventListener("personIdChanged", () => {
      window.__personIdChangeEventsAfterStableLoad += 1;
    });
  });
  await page.getByText("Safety and supervision", { exact: true }).click();
  const wanderingStatus = page.getByLabel("Wandering or getting lost status");
  await wanderingStatus.selectOption("unknown");
  await page.getByLabel("Wandering or getting lost review interval").selectOption("90");
  const wanderingField = wanderingStatus.locator("xpath=ancestor::div[contains(@class,'grid') and contains(@class,'gap-2')][1]");
  await wanderingField.getByRole("button", { name: "Save" }).click();
  await page.getByText("Reviewed and saved: Wandering or getting lost.", { exact: true }).waitFor({ timeout: 20_000 });
  const profileAfterUpdate = await request(`/api/v1/care-continuity/assertions/${identity.personId}?limit=100`, { token: identity.token });
  assert.equal(profileAfterUpdate.status, 200);
  const supersededProfile = profileAfterUpdate.payload.find((row) => row.id === profileWrite.payload.id);
  const latestProfile = profileAfterUpdate.payload.find((row) => row.field === profileField && row.id !== profileWrite.payload.id);
  assert.equal(supersededProfile?.assertion_status, "superseded", "the earlier starting point must remain in history as superseded");
  assert.equal(latestProfile?.assertion_status, "accepted");
  assert.equal(latestProfile?.is_baseline, false, "an unknown update must not create a replacement baseline");

  await page.getByText("Safety concerns and follow-up", { exact: true }).first().click();
  const safetyConcernSummary = `UI safety concern ${randomUUID()}`;
  await page.getByLabel("What happened or what felt unsafe?").selectOption("supervision_or_left_alone");
  await page.getByLabel("Describe what happened").fill(safetyConcernSummary);
  await page.locator("#safety-incident-reporter-kind").selectOption("family_member");
  await page.getByLabel("Reporter name or description (optional)").fill("Aunt Mary");
  await page.getByRole("button", { name: "Save safety concern" }).click();
  const safetyIncidentCard = page.locator("article").filter({ hasText: safetyConcernSummary });
  await safetyIncidentCard.waitFor({ state: "visible", timeout: 20_000 });
  await safetyIncidentCard.getByText(/Reported by: Aunt Mary · Added by: You/).waitFor({ timeout: 15_000 });
  await safetyIncidentCard.getByRole("button", { name: "Add supervision review" }).click();
  await page.getByLabel("Supervision needed").selectOption("continuous_presence");
  await page.getByLabel("Was someone available?").selectOption("gap");
  await page.getByLabel("What happened when left alone?").selectOption("unsafe_situation_reported");
  await safetyIncidentCard.getByRole("button", { name: "Save supervision review" }).click();
  await safetyIncidentCard.getByText(/Latest supervision report:.*continuous presence.*gap.*unsafe situation reported/).waitFor({ timeout: 20_000 });
  await safetyIncidentCard.getByRole("button", { name: "Correct this report" }).click();
  await page.getByLabel("Was someone available?").selectOption("confirmed");
  await page.getByLabel("What happened when left alone?").selectOption("no_concern_reported");
  await safetyIncidentCard.getByRole("button", { name: "Save supervision review" }).click();
  await safetyIncidentCard.getByText(/Latest supervision report:.*continuous presence.*confirmed.*no concern reported/).waitFor({ timeout: 20_000 });
  await safetyIncidentCard.getByRole("button", { name: "Add follow-up" }).click();
  await page.getByLabel("What needs to happen?").fill("Confirm the agreed overnight check-in plan with the family.");
  await safetyIncidentCard.getByRole("button", { name: "Assign follow-up" }).click();
  await safetyIncidentCard.getByText(/awaiting acceptance/).waitFor({ timeout: 20_000 });
  await safetyIncidentCard.getByRole("button", { name: "Accept follow-up" }).click();
  await safetyIncidentCard.getByRole("button", { name: "Start" }).click();
  await safetyIncidentCard.getByPlaceholder("What happened? Add a note to complete or block this step.").fill("The overnight check-in arrangement was confirmed.");
  await safetyIncidentCard.getByRole("button", { name: "Complete" }).click();
  await safetyIncidentCard.getByText(/completed/).waitFor({ timeout: 20_000 });

  const hazardSummary = `UI home hazard ${randomUUID()}`;
  await page.getByLabel("What happened or what felt unsafe?").selectOption("environmental_hazard");
  await page.getByLabel("Describe what happened").fill(hazardSummary);
  await page.getByRole("button", { name: "Save safety concern" }).click();
  const hazardIncidentCard = page.locator("article").filter({ hasText: hazardSummary });
  await hazardIncidentCard.waitFor({ state: "visible", timeout: 20_000 });
  await hazardIncidentCard.getByRole("button", { name: "Record hazard update" }).click();
  await page.getByLabel("Change or action").fill("The loose rug was removed; a follow-up check is still needed.");
  await page.getByLabel("Progress").selectOption("reported_complete");
  await hazardIncidentCard.getByRole("button", { name: "Save hazard update" }).click();
  await hazardIncidentCard.getByText(/Hazard mitigation: reported complete/).waitFor({ timeout: 20_000 });
  await expect(hazardIncidentCard.getByRole("button", { name: "Resolve" })).toHaveCount(0);

  await page.getByText("Personal care and preferences", { exact: true }).click();
  const hydrationStatus = page.getByLabel("Usual fluid intake and help with drinking status");
  await hydrationStatus.waitFor({ state: "visible", timeout: 10_000 });
  assert.equal(await hydrationStatus.locator('option[value="conflicting"]').isDisabled(), true,
    "conflicting information must remain visible but cannot be promoted directly into the baseline");
  assert.equal(await hydrationStatus.locator('option[value="missing"]').isDisabled(), true,
    "missing information is a derived record state, not a caregiver-created fact");

  const identityEventsDuringSamePersonSave = await page.evaluate(
    () => window.__personIdChangeEventsAfterStableLoad ?? 0,
  );
  assert.equal(
    identityEventsDuringSamePersonSave,
    0,
    "reusing the active care-record session during a save must not emit a false person-change event",
  );
  await page.getByRole("heading", { name: "Notes about memory and daily life" }).waitFor({ timeout: 15_000 });
  await page.getByLabel("What was this about?").selectOption("wandering");
  const uiDescription = `UI dementia observation ${randomUUID()}`;
  await page.getByLabel("What happened?").fill(uiDescription);
  await page.getByLabel("Who saw or heard this?").selectOption("direct");
  const observationSection = page.locator('section[aria-label="Notes about memory and daily life"]');
  await observationSection.locator('input[type="datetime-local"]').fill("2026-11-23T10:15");
  const uiWrite = page.waitForResponse((response) =>
    response.url().includes("/care-continuity/caregiver-observations") &&
    response.request().method() === "POST" && response.status() === 201,
  { timeout: 20_000 });
  await page.getByRole("button", { name: "Save note" }).click();
  const uiWriteResponse = await uiWrite;
  const originalObservation = await uiWriteResponse.json();
  assert.ok(originalObservation.observed_at, "the browser-created observation must preserve its event time");
  const observationCard = observationSection.locator("li").filter({ hasText: uiDescription }).last();
  await observationCard.getByRole("button", { name: "Edit note", exact: true }).waitFor({
    state: "visible",
    timeout: 15_000,
  });
  await observationCard.getByRole("button", { name: "Edit note", exact: true }).click();
  assert.equal(
    await observationCard.getByLabel("Topic").inputValue(),
    "wandering",
    "editing a saved observation must remove its stored dementia category prefix",
  );
  const correctedUiDescription = uiDescription + " — corrected after review";
  await observationCard.getByLabel("What happened?").fill(correctedUiDescription);
  const observationCorrection = page.waitForResponse((response) =>
    response.url().includes("/care-continuity/caregiver-observations/") &&
    response.request().method() === "PATCH" && response.status() === 200,
    { timeout: 20_000 },
  );
  await observationCard.getByRole("button", { name: "Save correction", exact: true }).click();
  const observationCorrectionResponse = await observationCorrection;
  const correctionPayload = observationCorrectionResponse.request().postDataJSON();
  assert.equal(
    correctionPayload.observation_category,
    "dementia.wandering",
    "editing must not duplicate the dementia category prefix",
  );
  const correctedEventTime = Date.parse(correctionPayload.observed_at);
  const originalEventTime = Date.parse(originalObservation.observed_at);
  assert.ok(Number.isFinite(correctedEventTime) && Number.isFinite(originalEventTime),
    "both saved event times must remain valid timestamps");
  assert.equal(
    correctedEventTime,
    originalEventTime,
    "editing without changing the event time must preserve the exact instant even if UTC formatting is normalized",
  );
  await page.getByText(correctedUiDescription, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15_000 });
  const observationHistory = await request(
    "/api/v1/care-continuity/observation-revisions?limit=100",
    { token: identity.token },
  );
  assert.equal(observationHistory.status, 200, JSON.stringify(observationHistory.payload));
  const savedCorrectionRevision = observationHistory.payload.find((item) =>
    item.observation_id === originalObservation.id && item.revision_number === 2,
  );
  assert.ok(savedCorrectionRevision, "the correction must create a second persisted PostgreSQL observation revision");
  assert.equal(
    savedCorrectionRevision.previous_payload.description,
    uiDescription,
    "the original observation wording must remain in revision history",
  );
  assert.equal(
    savedCorrectionRevision.current_payload.description,
    correctedUiDescription,
    "the corrected observation wording must be stored in the new revision",
  );
  const correctedProjectionResponse = await request(
    "/api/v1/care-continuity/current-care?limit_per_source=12",
    { token: identity.token },
  );
  assert.equal(correctedProjectionResponse.status, 200, JSON.stringify(correctedProjectionResponse.payload));
  const correctedProjectionItem = correctedProjectionResponse.payload.items.find((item) =>
    item.id === originalObservation.id && item.source_collection === "caregiver_observations",
  );
  assert.ok(correctedProjectionItem, "the corrected observation must remain in the authoritative Living Care Record projection");
  assert.equal(
    correctedProjectionItem.description,
    correctedUiDescription,
    "the current-care projection must return the latest corrected wording, not the superseded text",
  );

  await page.goto(new URL("/workspace", frontend).toString());
  await page.getByRole("heading", { name: "Today", exact: true }).waitFor({ timeout: 20_000 });
  await page.getByRole("heading", { name: "Current care picture", exact: true }).first()
    .waitFor({ state: "visible", timeout: 15_000 });
  const careInformationLink = page.getByRole("link", { name: "View all care information", exact: true });
  await careInformationLink.waitFor({ state: "visible", timeout: 10_000 });
  await careInformationLink.click();
  await page.waitForURL("**/workspace/care-continuity", { timeout: 15_000 });
  await page.getByRole("heading", { name: "Your Care Record" }).first().waitFor({ timeout: 20_000 });
  await dementiaSummary.waitFor({ state: "visible", timeout: 10_000 });
  await dementiaSummary.click();
  await page.waitForFunction(() => {
    const summary = [...document.querySelectorAll("details.lcr-history-details > summary")]
      .find((item) => item.textContent?.trim() === "Dementia care profile and observations");
    return summary?.parentElement instanceof HTMLDetailsElement && summary.parentElement.open;
  }, undefined, { timeout: 10_000 });
  await page.getByText(correctedUiDescription, { exact: true }).first()
    .waitFor({ state: "visible", timeout: 15_000 });
  assert.deepEqual(pageErrors, [], `dementia observation UI must not throw: ${JSON.stringify(pageErrors)}`);
  assert.ok(observed.some((item) => item.path.includes("/care-continuity/caregiver-observations") && item.status === 201),
    "the browser must save the observation through the authenticated API proxy");
  await verifyMobile(page);
  await context.close();
});

await record("01b mobile navigation leads to Care information and Follow-ups", async () => {
  const { context, page, pageErrors, consoleErrors, failedRequests } = await createBrowserPage(
    session,
    "/workspace/daily-care",
    { width: 390, height: 844 },
  );
  await page.getByRole("heading", { name: "Add an update", exact: true }).waitFor({ timeout: 20_000 });
  const mobileNav = page.locator(".solenos-mobile-bottom-nav");
  await mobileNav.waitFor({ state: "visible", timeout: 10_000 });
  for (const label of ["Today", "Add an update", "Care information", "Care Assistant", "More"]) {
    await mobileNav.getByText(label, { exact: true }).waitFor({ state: "visible", timeout: 5_000 });
  }
  await mobileNav.getByRole("link", { name: "Care information", exact: true }).click();
  await page.waitForURL("**/workspace/care-continuity", { timeout: 15_000 });
  await page.getByRole("heading", { name: "What do we know?", exact: true }).waitFor({ timeout: 15_000 });
  const needsAttentionLink = page.getByRole("link", { name: "Follow-ups", exact: true });
  await needsAttentionLink.waitFor({ state: "visible", timeout: 10_000 });
  assert.equal(await needsAttentionLink.getAttribute("aria-describedby"), "care-information-follow-ups-description",
    "Care information links must expose their descriptions separately from their concise accessible names");
  await needsAttentionLink.click();
  await page.waitForURL("**/workspace/open-loops", { timeout: 15_000 });
  await page.locator(".followups-page h1").getByText("Things that still need attention", { exact: true })
    .waitFor({ state: "visible", timeout: 15_000 });
  assert.equal(await mobileNav.getByRole("link", { name: "Care information", exact: true }).getAttribute("aria-current"), "location",
    "mobile navigation announces Care information as the current location on Follow-ups");
  assert.deepEqual(pageErrors, [], `mobile navigation must not throw: ${JSON.stringify(pageErrors)}`);
  assert.deepEqual(consoleErrors, [], `mobile navigation must not log console errors: ${JSON.stringify(consoleErrors)}`);
  assert.deepEqual(failedRequests, [], `mobile navigation must not fail requests: ${JSON.stringify(failedRequests)}`);
  await verifyMobile(page);
  await context.close();
});

await record("01b-desktop collapsed sidebar reveals Care information children in one action", async () => {
  const { context, page, pageErrors } = await createBrowserPage(session, "/workspace/care-continuity", { width: 1440, height: 900 });
  await page.getByRole("heading", { name: "What do we know?", exact: true }).waitFor({ timeout: 20_000 });
  await page.getByRole("button", { name: "Collapse Care information sections", exact: true }).waitFor({ state: "visible", timeout: 5_000 });
  await page.getByRole("button", { name: "Collapse navigation", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".solenos-chat-app")?.classList.contains("is-sidebar-collapsed") === true);
  assert.equal(await page.locator("#solenos-care-information-subnav").isVisible(), false,
    "the compact sidebar must not let nested Care information labels overflow its narrow rail");
  await page.getByRole("button", { name: "Collapse Care information sections", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".solenos-chat-app")?.classList.contains("is-sidebar-collapsed") === false);
  await page.locator("#solenos-care-information-subnav").getByRole("link", { name: "Documents", exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  assert.deepEqual(pageErrors, [], "expanding the collapsed Care information navigation must not produce browser errors");
  await context.close();
});

await record("01b-mobile saved desktop collapse preference does not block drawer navigation", async () => {
  const { context, page, pageErrors } = await createBrowserPage(session, "/workspace/care-continuity", { width: 390, height: 844 });
  await page.evaluate(() => window.localStorage.setItem("solenos_sidebar_collapsed", "1"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "What do we know?", exact: true }).waitFor({ timeout: 20_000 });
  await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  const submenu = page.locator("#solenos-care-information-subnav");
  await submenu.getByRole("link", { name: "Documents", exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: "Collapse Care information sections", exact: true }).waitFor({ state: "visible", timeout: 5_000 });
  await page.getByRole("button", { name: "Collapse Care information sections", exact: true }).click();
  await submenu.waitFor({ state: "hidden", timeout: 5_000 });
  assert.equal(await page.evaluate(() => window.localStorage.getItem("solenos_sidebar_collapsed")), "1",
    "mobile disclosure must not overwrite the saved desktop sidebar preference");
  assert.equal(await page.locator(".solenos-chat-app").evaluate((element) => element.classList.contains("is-sidebar-collapsed")), true);
  assert.deepEqual(pageErrors, [], "mobile drawer must remain usable with a saved collapsed desktop sidebar");
  await context.close();
});

await record("01c workspace links, browser back, More menu and account form validation", async () => {
  const { context, page, observed } = await createBrowserPage(
    shareSession,
    "/workspace",
    { width: 390, height: 844 },
  );
  await page.getByRole("heading", { name: "Today", exact: true }).waitFor({ timeout: 20_000 });

  const inlineFirstUpdate = page.locator(".lcr-today-empty-state__actions a[href='/workspace/daily-care']");
  if (await inlineFirstUpdate.count()) {
    assert.equal(
      await page.locator(".solenos-mobile-add-update").isVisible(),
      false,
      "the floating mobile update action must not cover the inline first-update action on Today",
    );
  }

  const homeHeading = page.locator(".solenos-chat-main .solenos-workspace-page-heading h1").first();
  const defaultHeadingSize = await homeHeading.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
  const displayTrigger = page.getByRole("button", { name: "Display and accessibility settings", exact: true });
  await displayTrigger.click();
  await page.getByRole("radio", { name: "Large", exact: true }).check();
  await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--solenos-text-scale") === "1.25");
  const largeHeadingSize = await homeHeading.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
  assert.ok(largeHeadingSize >= defaultHeadingSize * 1.24,
    `Large text preference must scale caregiver workspace typography: ${JSON.stringify({ defaultHeadingSize, largeHeadingSize })}`);
  await verifyMobile(page);
  await page.getByRole("radio", { name: "Default", exact: true }).check();
  await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--solenos-text-scale") === "1");
  await displayTrigger.click();

  const moreTrigger = page.getByRole("button", { name: "More care record actions", exact: true });
  await moreTrigger.click();
  const menu = page.getByRole("menu", { name: "Care record actions", exact: true });
  await menu.waitFor({ state: "visible", timeout: 5_000 });
  const menuBounds = await menu.boundingBox();
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  assert.ok(menuBounds, "More menu must have a visible position");
  assert.ok(menuBounds.x >= 0 && menuBounds.y >= 0 &&
    menuBounds.x + menuBounds.width <= viewport.width &&
    menuBounds.y + menuBounds.height <= viewport.height,
    `More menu must remain inside the mobile viewport: ${JSON.stringify({ menuBounds, viewport })}`);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "menuitem",
    "opening More menu must move keyboard focus into the menu");
  await page.keyboard.press("Escape");
  assert.equal(await moreTrigger.getAttribute("aria-expanded"), "false",
    "Escape must close the More menu");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    "More care record actions", "closing More menu must restore focus to its trigger");

  const openMoreMenu = async () => {
    await moreTrigger.click();
    const opened = page.getByRole("menu", { name: "Care record actions", exact: true });
    await opened.waitFor({ state: "visible", timeout: 5_000 });
    return opened;
  };

  let actionMenu = await openMoreMenu();
  await actionMenu.getByRole("menuitem", { name: "Pin", exact: true }).click();
  assert.equal(await page.evaluate(() => localStorage.getItem("solenos_workspace_pinned")), "1",
    "Pin must persist on this device");
  actionMenu = await openMoreMenu();
  await actionMenu.getByRole("menuitem", { name: "Unpin", exact: true }).click();
  assert.equal(await page.evaluate(() => localStorage.getItem("solenos_workspace_pinned")), "0",
    "Unpin must clear the saved device preference");

  actionMenu = await openMoreMenu();
  page.once("dialog", (dialog) => { void dialog.accept(); });
  await actionMenu.getByRole("menuitem", { name: "Archive", exact: true }).click();
  await page.getByRole("heading", { name: "Workspace archived", exact: true }).waitFor({ timeout: 10_000 });
  actionMenu = await openMoreMenu();
  await actionMenu.getByRole("menuitem", { name: "Restore", exact: true }).click();
  await page.getByRole("heading", { name: "Today", exact: true }).waitFor({ timeout: 10_000 });

  actionMenu = await openMoreMenu();
  await actionMenu.getByRole("menuitem", { name: "View record details", exact: true }).click();
  const detailsDialog = page.getByRole("dialog");
  await detailsDialog.getByRole("heading", { name: "Care record details", exact: true }).waitFor({ timeout: 10_000 });
  await detailsDialog.getByRole("button", { name: "Close care record details", exact: true }).click();
  await detailsDialog.waitFor({ state: "detached", timeout: 10_000 });

  actionMenu = await openMoreMenu();
  await actionMenu.getByRole("menuitem", { name: "Edit record", exact: true }).click();
  await page.waitForURL("**/workspace/daily-care", { timeout: 15_000 });
  await page.goBack({ waitUntil: "domcontentloaded" });
  await page.waitForURL("**/workspace", { timeout: 15_000 });

  actionMenu = await openMoreMenu();
  await actionMenu.getByRole("menuitem", { name: "Share care summary", exact: true }).click();
  const shareEntryDialog = page.getByRole("dialog");
  await shareEntryDialog.getByRole("heading", { name: "Prepare a care briefing", exact: true }).waitFor({ timeout: 10_000 });
  await shareEntryDialog.getByRole("button", { name: "Close care briefing", exact: true }).click();

  actionMenu = await openMoreMenu();
  await actionMenu.getByRole("menuitem", { name: "Download / Export", exact: true }).click();
  const exportDialog = page.getByRole("dialog");
  await exportDialog.getByRole("heading", { name: "Prepare a care briefing", exact: true }).waitFor({ timeout: 10_000 });
  const exportAudience = exportDialog.locator("select").nth(0);
  const exportPurpose = exportDialog.locator("select").nth(1);
  await exportAudience.selectOption("professional");
  await exportPurpose.selectOption("professional_appointment");
  await exportDialog.locator("select").nth(2).locator(`option[value="${shareAppointment.payload.id}"]`).waitFor({ state: "attached", timeout: 10_000 });
  await exportDialog.locator("select").nth(2).selectOption(shareAppointment.payload.id);
  await exportDialog.locator("select").nth(3).selectOption("30");
  const appointmentPrepareButton = exportDialog.getByRole("button", { name: "Prepare summary to share", exact: true });
  const appointmentPrepareState = await page.evaluate(() => ({
    selects: Array.from(document.querySelectorAll("[role=dialog] select")).map(select => ({ value: select.value, disabled: select.disabled, options: Array.from(select.options).map(option => option.value) })),
    buttons: Array.from(document.querySelectorAll("[role=dialog] button")).map(button => ({ text: button.textContent?.trim(), disabled: button.disabled })),
  }));
  assert.equal(await appointmentPrepareButton.isEnabled(), true, "appointment briefing preparation must be enabled after choosing a saved appointment: " + JSON.stringify(appointmentPrepareState));
  assert.equal(appointmentPrepareState.selects[0]?.value, "professional", "the briefing audience must be set to professional");
  assert.equal(appointmentPrepareState.selects[1]?.value, "professional_appointment", "the briefing purpose must be set to appointment");
  assert.equal(appointmentPrepareState.selects[2]?.value, shareAppointment.payload.id, "the selected appointment must be bound to the draft");
  assert.equal(appointmentPrepareState.selects[3]?.value, "30", "the selected history window must be retained");
  // Match the API client 210s request budget plus a 30s browser-observation margin.
  // A shorter Playwright wait reports a false failure while the backend is still
  // retrieving and validating the authoritative LCR snapshot.
  const appointmentBriefingResponse = page.waitForResponse(response =>
    response.url().includes("/api/v1/handoff-drafts/prepare") && response.request().method() === "POST",
    { timeout: 240_000 });
  await appointmentPrepareButton.click();
  let appointmentBriefing;
  try {
    appointmentBriefing = await appointmentBriefingResponse;
  } catch (error) {
    const diagnostic = await page.evaluate(() => ({
      buttonDisabled: document.querySelector('button')?.disabled ?? null,
      prepareButton: Array.from(document.querySelectorAll("button"))
        .find(button => button.textContent?.includes("Prepare summary to share"))?.outerHTML ?? null,
      visibleAlerts: Array.from(document.querySelectorAll('[role="alert"], [role="status"]'))
        .filter(element => element.getClientRects().length > 0)
        .map(element => element.textContent?.trim()).filter(Boolean),
      sessionTokenPresent: Boolean(localStorage.getItem("solenos_anonymous_access_token")),
      sessionExpiry: localStorage.getItem("solenos_anonymous_session_expires_at"),
      fetchTrace: window.__solenosE2EFetchTrace ?? [],
      sessionBootstrapMeasures: performance.getEntriesByName("solenos.session.bootstrap")
        .map(entry => ({ duration: entry.duration, startTime: entry.startTime })),
    }));
    throw new Error(String(error?.message || error) + " Appointment briefing request diagnostics: " + JSON.stringify(diagnostic));
  }
  assert.equal(appointmentBriefing.status(), 200, "professional appointment briefing must be prepared by the backend");
  const appointmentDraft = await appointmentBriefing.json();
  assert.equal(appointmentDraft.source_of_truth, "living_care_record",
    "Qwen briefing must declare the Living Care Record as its source of truth");
  assert.ok(appointmentDraft.source_snapshot_id && appointmentDraft.source_snapshot_sha256,
    "the appointment briefing must be bound to a versioned LCR source snapshot");
  console.log("APPOINTMENT_BRIEFING_SOURCE_FRESHNESS", JSON.stringify({
    status: appointmentDraft.source_freshness?.status ?? null,
    staleSourceCount: appointmentDraft.source_freshness?.stale_source_count ?? null,
    unknownSourceCount: appointmentDraft.source_freshness?.unknown_source_count ?? null,
    reason: appointmentDraft.source_freshness?.reason ?? null,
  }));
  assert.equal(appointmentDraft.source_freshness?.status, "current",
    "a newly prepared appointment briefing must return its verified source freshness");
  assert.equal(appointmentDraft.appointment_id, shareAppointment.payload.id,
    "appointment briefing must be bound to the selected persisted appointment");
  assert.equal(appointmentDraft.selected_appointment.title, "Primary care follow-up");
  const appointmentSourceRefs = appointmentDraft.source_references.filter(item => item.source_table === "appointments");
  assert.deepEqual(appointmentSourceRefs.map(item => item.source_id), [shareAppointment.payload.id],
    "the appointment briefing must retrieve only the selected appointment, not unrelated visits");
  assert.ok(["generated", "source_only_fallback"].includes(appointmentDraft.generation_status),
    "appointment briefing must use Qwen or a clearly labelled exact-source fallback");
  if (requireLiveQwen) {
    assert.equal(appointmentDraft.generation_status, "generated", JSON.stringify(appointmentDraft));
    assert.equal(appointmentDraft.generation?.provider, "ollama", JSON.stringify(appointmentDraft.generation));
    assert.match(String(appointmentDraft.generation?.model || ""), /qwen/i, JSON.stringify(appointmentDraft.generation));
  }
  if (appointmentDraft.generation_status === "source_only_fallback") {
    assert.ok(appointmentDraft.generation.sections.every(item => item.summary === item.supporting_quote),
      "source-only fallback must not paraphrase or invent care facts");
  }
  assert.equal(appointmentDraft.validation_status, "exact_quote_reference_validation_passed",
    "each generated summary item must include an exact quote from its LCR source");
  await exportDialog.getByRole("heading", { name: "Professional briefing", exact: true }).waitFor({ timeout: 10_000 });
  await exportDialog.getByText(/Allergy information could not be checked from a connected source/).waitFor({ timeout: 10_000 });
  await exportDialog.getByText(/No medication record does not mean none are being taken/).waitFor({ timeout: 10_000 });
  assert.equal(appointmentDraft.source_statuses.allergies.status, "unavailable",
    "missing allergy integration must be explicit and must not be interpreted as no allergies");
  assert.equal(await exportDialog.getByRole("checkbox", {
    name: /I checked each detail against the saved note or document, including its date and what is still unclear\\. I understand that SolenOS does not independently verify every summary statement/,
  }).count(), 0, "professional briefings remain private review/export and must not expose the family-sharing approval control");
  console.log("APPOINTMENT_BRIEFING_SOURCE_AUDIT", JSON.stringify({
    generation_status: appointmentDraft.generation?.status,
    daily_care_status: appointmentDraft.source_statuses?.daily_care,
    daily_care_sources: appointmentDraft.source_references
      .filter((source) => source.source_type === "daily_care_observation")
      .map((source) => ({ source_table: source.source_table, source_id: source.source_id, text_preview: source.text?.slice(0, 180) })),
    generated_source_refs: appointmentDraft.generation?.sections?.map((section) => ({
      source_ref: section.source_ref,
      summary: section.summary,
      supporting_quote: section.supporting_quote,
    })),
  }));
  const appointmentClaimReview = exportDialog.getByRole("checkbox", { name: /I checked “.*” against its saved source wording, dates and what is still unclear/ });
  const appointmentClaimReviewCount = await appointmentClaimReview.count();
  // Professional appointment exports intentionally exclude caregiver-profile
  // claims. The UI's caregiver-visible projection is the review boundary; do not
  // demand a checkbox for a source that must not be shown to the professional.
  const appointmentExportSections = appointmentDraft.generation.sections.filter(
    item => !String(item.source_ref || "").startsWith("caregiver_profiles:"),
  );
  const expectedAppointmentClaimReviewCount = new Set(
    appointmentExportSections.map(item => item.source_ref),
  ).size;
  assert.equal(
    appointmentClaimReviewCount,
    expectedAppointmentClaimReviewCount,
    `professional appointment export must require a separate review for every caregiver-visible source claim: ${JSON.stringify({
      actualReviewControls: appointmentClaimReviewCount,
      expectedSourceClaims: expectedAppointmentClaimReviewCount,
      sourceRefs: appointmentExportSections.map(item => item.source_ref),
    })}`,
  );
  for (let index = 0; index < await appointmentClaimReview.count(); index += 1) {
    await appointmentClaimReview.nth(index).check();
  }
  await exportDialog.getByRole("checkbox", { name: /I understand this is a draft prepared with help from SolenOS/ }).check();
  const summaryDownloadPromise = page.waitForEvent("download");
  await exportDialog.getByRole("button", { name: "Download summary (.txt)", exact: true }).click();
  const summaryDownload = await summaryDownloadPromise;
  assert.match(summaryDownload.suggestedFilename(), /^solenos-care-briefing-\d{4}-\d{2}-\d{2}\.txt$/,
    "the professional appointment briefing export must have a dated filename");
  const summaryPath = await summaryDownload.path();
  const summaryText = await readFile(summaryPath, "utf8");
  assert.match(summaryText, /Based on: your Care Record/,
    "the exported briefing must identify the LCR as its source");
  assert.match(summaryText, /Words from your saved note or document:/,
    "the exported briefing must preserve supporting LCR wording");
  assert.match(summaryText, /Mum slept poorly last night and seemed more unsettled this morning/,
    "structured care notes must export as the original caregiver observation");
  assert.doesNotMatch(summaryText, /capture_idempotency_key|capture_request_fingerprint|critical_care_journey_share_seed|test-fingerprint/,
    "exported briefings must not expose capture identifiers or internal source metadata");
  assert.doesNotMatch(summaryText, /Browser integration caregiver|FAMILY — ACTIVE — UNKNOWN/,
    "professional appointment briefings must not present caregiver profile records as care history");
  assert.ok(summaryText.length > 100, "the downloaded professional briefing must contain reviewed care information");
  await exportDialog.getByRole("button", { name: "Close care briefing", exact: true }).click();

  actionMenu = await openMoreMenu();
  await actionMenu.getByRole("menuitem", { name: "Download / Export", exact: true }).click();
  const professionalDialog = page.getByRole("dialog");
  await professionalDialog.getByRole("heading", { name: "Prepare a care briefing", exact: true }).waitFor({ timeout: 10_000 });
  await professionalDialog.locator("select").nth(0).selectOption("professional");
  await professionalDialog.locator("select").nth(1).selectOption("period_summary");
  await professionalDialog.locator("select").nth(2).selectOption("30");
  const professionalBriefingResponse = page.waitForResponse(response =>
    response.url().includes("/api/v1/handoff-drafts/prepare") && response.request().method() === "POST",
    { timeout: 240_000 });
  await professionalDialog.getByRole("button", { name: "Prepare summary to share", exact: true }).click();
  const professionalBriefing = await professionalBriefingResponse;
  assert.equal(professionalBriefing.status(), 200, "professional care briefing must be prepared by the backend");
  const professionalDraft = await professionalBriefing.json();
  assert.equal(professionalDraft.audience, "professional");
  assert.equal(professionalDraft.purpose, "period_summary");
  assert.equal(professionalDraft.source_of_truth, "living_care_record");
  assert.ok(["generated", "source_only_fallback"].includes(professionalDraft.generation_status));
  if (requireLiveQwen) {
    assert.equal(professionalDraft.generation_status, "generated", JSON.stringify(professionalDraft));
    assert.equal(professionalDraft.generation?.provider, "ollama", JSON.stringify(professionalDraft.generation));
    assert.match(String(professionalDraft.generation?.model || ""), /qwen/i, JSON.stringify(professionalDraft.generation));
  }
  assert.equal(professionalDraft.appointment_id, null,
    "a general professional briefing must not be silently bound to an appointment");
  await professionalDialog.getByRole("heading", { name: "Professional briefing", exact: true }).waitFor({ timeout: 10_000 });
  await professionalDialog.getByRole("button", { name: "Close care briefing", exact: true }).click();

  actionMenu = await openMoreMenu();
  await actionMenu.getByRole("menuitem", { name: "Share care summary", exact: true }).click();
  const familyDialog = page.getByRole("dialog");
  await familyDialog.getByRole("heading", { name: "Prepare a care briefing", exact: true }).waitFor({ timeout: 10_000 });
  await familyDialog.locator("select").nth(0).selectOption("family");
  await familyDialog.locator("select").nth(1).selectOption("period_summary");
  await familyDialog.locator("select").nth(2).selectOption("30");
  const familyBriefingResponse = page.waitForResponse(response =>
    response.url().includes("/api/v1/handoff-drafts/prepare") && response.request().method() === "POST",
    { timeout: 240_000 });
  await familyDialog.getByRole("button", { name: "Prepare summary to share", exact: true }).click();
  const familyBriefing = await familyBriefingResponse;
  assert.equal(familyBriefing.status(), 200, "family care briefing must be prepared by the backend");
  const familyDraft = await familyBriefing.json();
  assert.equal(familyDraft.source_of_truth, "living_care_record");
  assert.ok(["current", "stale", "unknown"].includes(familyDraft.source_freshness?.status),
    "a family briefing must return an explicit source-freshness result; uncertain or changed sources must not be treated as current");
  assert.ok(["generated", "source_only_fallback"].includes(familyDraft.generation_status),
    "family briefing must use Qwen or a clearly labelled exact-source fallback");
  if (requireLiveQwen) {
    assert.equal(familyDraft.generation_status, "generated", JSON.stringify(familyDraft));
    assert.equal(familyDraft.generation?.provider, "ollama", JSON.stringify(familyDraft.generation));
    assert.match(String(familyDraft.generation?.model || ""), /qwen/i, JSON.stringify(familyDraft.generation));
  }
  if (familyDraft.generation_status === "source_only_fallback") {
    assert.ok(familyDraft.generation.sections.every(item => item.summary === item.supporting_quote),
      "source-only family fallback must preserve saved wording without paraphrase");
  }
  await familyDialog.getByRole("heading", { name: "Review and share with family", exact: true }).waitFor({ timeout: 10_000 });
  await familyDialog.getByText(/Allergy information could not be checked from a connected source/).waitFor({ timeout: 10_000 });
  assert.equal(familyDraft.retrieval_complete, false,
    "the family summary must disclose that its selected source scope is incomplete while allergy data is unavailable");
  const incompleteSourceAcknowledgement = familyDialog.getByRole("checkbox", {
    name: /I have reviewed these limitations\. I understand this summary may be incomplete, and missing information must not be treated as a negative finding/,
  });
  await incompleteSourceAcknowledgement.waitFor({ timeout: 10_000 });
  assert.equal(await incompleteSourceAcknowledgement.isChecked(), false,
    "the caregiver must actively acknowledge incomplete source coverage; it must never be pre-checked");
  const expectedFamilyFreshnessLabel = familyDraft.source_freshness.status === "current"
    ? /Last check: Up to date/i
    : familyDraft.source_freshness.status === "stale"
      ? /Last check: May be out of date/i
      : /Last check: Not checked/i;
  await familyDialog.getByText(expectedFamilyFreshnessLabel).waitFor({ timeout: 15_000 });
  if (familyDraft.source_freshness.status !== "current") {
    await familyDialog.getByRole("alert").filter({ hasText: /Prepare a new draft before sharing/ }).waitFor({ timeout: 10_000 });
  } else {
    assert.equal(
      await familyDialog.getByRole("alert").filter({ hasText: /Prepare a new draft before sharing/ }).count(),
      0,
      "a current draft must not show the out-of-date warning",
    );
  }
  assert.ok((await familyDialog.locator("#companion-handoff-share-text").inputValue()).length > 100,
    "family briefing must contain actual LCR-derived content");
  assert.equal(await familyDialog.getByRole("checkbox", {
    name: /I checked each detail against the saved note or document, including its date and what is still unclear\. I understand that SolenOS does not independently verify every summary statement/,
  }).count(), 1, "family sharing must require explicit review of the source-linked statements");
  const familyClaimReviewCount = await familyDialog.getByRole("checkbox", {
    name: /I checked this summary item against the saved wording, dates and what is known or still uncertain/,
  }).count();
  assert.equal(familyClaimReviewCount, new Set(familyDraft.generation.sections.map(item => item.source_ref)).size,
    "every distinct LCR source claim must have its own review acknowledgement before sharing");
  if (familyClaimReviewCount >= 2) {
    const familySourceReviews = familyDialog.getByRole("checkbox", {
      name: /I checked this summary item against the saved wording, dates and what is known or still uncertain/,
    });
    await familySourceReviews.first().check();
    const removeSectionButtons = familyDialog.getByRole("button", { name: "Remove section from this draft", exact: true });
    await removeSectionButtons.last().click();
    await page.waitForFunction(() => {
      const checks = Array.from(document.querySelectorAll('[role="dialog"] input[type="checkbox"]'))
        .filter(input => input.parentElement?.textContent?.includes("I checked this summary item against the saved wording"));
      return checks.length > 0 && checks.every(input => !input.checked);
    }, undefined, { timeout: 5_000 });
    assert.equal(await familySourceReviews.count(), familyClaimReviewCount - 1,
      "removing a briefing item must remove it from the current review set");
  }
  if (familyDraft.source_freshness?.status !== "stale") {
    await incompleteSourceAcknowledgement.check();
    await familyDialog.locator("#companion-handoff-caregiver-note").fill(
      "Test-only note to verify that a new saved revision requires a fresh limitations review."
    );
    await familyDialog.getByRole("button", { name: "Save draft changes", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Your changes were saved. They have not been approved or shared." }).waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => {
      const checkbox = Array.from(document.querySelectorAll('[role="dialog"] input[type="checkbox"]'))
        .find(input => input.parentElement?.textContent?.includes("I have reviewed these limitations"));
      return Boolean(checkbox && !checkbox.checked);
    }, undefined, { timeout: 10_000 });
    assert.equal(await incompleteSourceAcknowledgement.isChecked(), false,
      "saving a new draft revision must invalidate the prior incomplete-source acknowledgement");
  }
  await familyDialog.getByRole("button", { name: "Close care briefing", exact: true }).click();

  await page.evaluate(() => {
    const installEvent = new Event("beforeinstallprompt", { cancelable: true });
    Object.defineProperty(window, "__solenosInstallPromptCalled", { configurable: true, value: false, writable: true });
    Object.defineProperties(installEvent, {
      prompt: { value: async () => { window.__solenosInstallPromptCalled = true; } },
      userChoice: { value: Promise.resolve({ outcome: "accepted", platform: "web" }) },
    });
    window.dispatchEvent(installEvent);
  });
  await page.waitForTimeout(100);
  actionMenu = await openMoreMenu();
  await actionMenu.getByRole("menuitem", { name: "Add to Home", exact: true }).click();
  assert.equal(await page.evaluate(() => window.__solenosInstallPromptCalled), true,
    "Add to Home must invoke the browser install prompt when one is available");
  await page.waitForTimeout(100);

  const fallbackDialogPromise = page.waitForEvent("dialog");
  actionMenu = await openMoreMenu();
  const fallbackClick = actionMenu.getByRole("menuitem", { name: "Add to Home", exact: true }).click();
  const fallbackDialog = await fallbackDialogPromise;
  assert.match(fallbackDialog.message(), /iPhone or iPad|Android|Desktop/,
    "Add to Home must explain the manual steps when the browser has no install prompt");
  await fallbackDialog.accept();
  await fallbackClick;

  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Skip to main content",
    "keyboard users reach the skip link before the repeated workspace navigation");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "solenos-main-content",
    "the skip link moves keyboard focus to the main workspace content");

  const navToggle = page.getByRole("button", { name: "Open navigation", exact: true });
  await navToggle.click();
  await page.waitForFunction(() => {
    const host = document.querySelector(".solenos-chat-sidebar-host");
    const rect = host?.getBoundingClientRect();
    return host?.classList.contains("is-sidebar-open") === true &&
      Boolean(rect && rect.left >= -1 && rect.right > 0);
  }, undefined, { timeout: 5_000 });
  const navigation = page.locator("#solenos-navigation");
  const links = await navigation.getByRole("link").evaluateAll((items) =>
    items.map((item) => item.getAttribute("href")).filter(Boolean),
  );
  const expectedRoutes = [
    "/workspace",
    "/workspace/daily-care",
    "/workspace/companion",
    "/workspace/care-continuity",
    "/workspace/notifications",
    "/workspace/more",
  ];
  for (const route of expectedRoutes) {
    assert.ok(links.includes(route), `primary navigation is missing ${route}`);
  }

  const careInformationExpand = navigation.getByRole("button", { name: "Expand Care information sections", exact: true });
  await careInformationExpand.click();
  const careInformationLinks = navigation.locator("#solenos-care-information-subnav");
  await careInformationLinks.getByRole("link", { name: "Documents", exact: true }).waitFor({ state: "visible", timeout: 5_000 });
  for (const label of ["What do we know?", "Care history", "Documents", "Appointments", "Follow-ups", "Reminders", "Handoffs"]) {
    await careInformationLinks.getByRole("link", { name: label, exact: true }).waitFor({ state: "visible", timeout: 5_000 });
  }

  await careInformationLinks.getByRole("link", { name: "Documents", exact: true }).click();
  await page.waitForURL("**/workspace/documents", { timeout: 15_000 });
  await page.getByRole("heading", { name: "Documents", exact: true }).waitFor({ timeout: 15_000 });
  const documentsBreadcrumbs = await page.getByRole("navigation", { name: "Breadcrumb", exact: true }).innerText();
  assert.match(documentsBreadcrumbs, /Care information[\s\S]*Documents/,
    "Documents exposes its Care information parent in the breadcrumb trail");
  const careInformationParent = navigation.locator('a[href="/workspace/care-continuity"]');
  assert.ok((await careInformationParent.getAttribute("class"))?.includes("is-active"),
    "Care information stays selected while a nested care destination is open");
  assert.equal(await careInformationParent.getAttribute("aria-current"), "location",
    "the parent navigation item is announced as the current location, not the current page");

  await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".solenos-chat-sidebar-host")?.classList.contains("is-sidebar-open"));
  await navigation.getByRole("link", { name: "Care information", exact: true }).click();
  await page.waitForURL("**/workspace/care-continuity", { timeout: 15_000 });
  await page.getByRole("heading", { name: "What do we know?", exact: true }).waitFor({ timeout: 15_000 });
  assert.equal(await page.getByRole("navigation", { name: "Breadcrumb", exact: true }).count(), 0,
    "the Care Record root must not display a breadcrumb that points back to itself");
  await page.getByRole("link", { name: "What has changed?", exact: true }).click();
  await page.waitForURL("**/workspace/care-continuity/changes", { timeout: 15_000 });
  assert.ok((await navigation.locator('a[href="/workspace/care-continuity"]').getAttribute("class"))?.includes("is-active"),
    "Care information remains active on the Changes view");
  await page.getByRole("link", { name: "What are we unsure about?", exact: true }).click();
  await page.waitForURL("**/workspace/care-continuity/clarification", { timeout: 15_000 });
  assert.ok((await navigation.getByRole("link", { name: "Care information", exact: true }).getAttribute("class"))?.includes("is-active"),
    "Care information remains active on the Clarification view");

  await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  await page.waitForFunction(() => {
    const host = document.querySelector(".solenos-chat-sidebar-host");
    const rect = host?.getBoundingClientRect();
    return host?.classList.contains("is-sidebar-open") === true &&
      Boolean(rect && rect.left >= -1 && rect.right > 0);
  }, undefined, { timeout: 5_000 });
  await navigation.locator("#solenos-care-information-subnav")
    .getByRole("link", { name: "Documents", exact: true })
    .waitFor({ state: "visible", timeout: 5_000 });
  const moreNavigationLink = navigation.locator('a[href="/workspace/more"]');
  const moreNavigationState = await moreNavigationLink.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      display: style.display,
      visibility: style.visibility,
      width: rect.width,
      height: rect.height,
      x: rect.x,
    };
  });
  assert.ok(
    moreNavigationState.display !== "none" &&
      moreNavigationState.visibility !== "hidden" &&
      moreNavigationState.width > 0 &&
      moreNavigationState.height > 0 &&
      moreNavigationState.x >= -1 &&
      moreNavigationState.x < (page.viewportSize()?.width ?? 0),
    `More navigation link must be visibly rendered after opening navigation: ${JSON.stringify(moreNavigationState)}`,
  );
  await moreNavigationLink.click();
  await page.waitForURL("**/workspace/more", { timeout: 15_000 });
  const moreBreadcrumbs = await page.getByRole("navigation", { name: "Breadcrumb", exact: true }).innerText();
  assert.match(moreBreadcrumbs, /Today[\s\S]*More/, "More exposes its Today parent in the breadcrumb trail");
  const moreTools = page.getByRole("navigation", { name: "App and account settings", exact: true });
  await moreTools.waitFor({ state: "visible", timeout: 10_000 });
  await moreTools.getByRole("link", { name: "Settings", exact: true }).waitFor({ state: "visible", timeout: 5_000 });
  assert.equal(await moreTools.getByRole("link", { name: "Settings", exact: true }).getAttribute("href"), "/workspace/settings");
  assert.equal(await page.getByRole("heading", { name: "Ask SolenOS", exact: true }).count(), 0,
    "More must not contain the Companion workspace");
  assert.equal(await page.getByRole("heading", { name: "Documents", exact: true }).count(), 0,
    "More must not contain document management");
  const moreSidebarLink = navigation.locator('a[href="/workspace/more"]');
  assert.equal(await moreSidebarLink.getAttribute("aria-label"), "More");
  assert.equal(await moreSidebarLink.getAttribute("aria-current"), "page",
    "More stays selected while application settings are open");
  await page.goBack({ waitUntil: "domcontentloaded" });
  await page.waitForURL("**/workspace/documents", { timeout: 15_000 });
  assert.equal(await careInformationParent.getAttribute("aria-current"), "page",
    "browser back restores the Care information navigation context");

  await page.goto(new URL("/workspace/record?source=legacy&tag=first&tag=second", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.pathname === "/workspace/care-continuity" &&
    url.searchParams.get("source") === "legacy" &&
    url.searchParams.getAll("tag").join(",") === "first,second", { timeout: 15_000 });
  await page.goto(new URL("/settings?section=privacy", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.pathname === "/workspace/settings" &&
    url.searchParams.get("section") === "privacy", { timeout: 15_000 });

  for (const viewport of [
    { width: 390, height: 844, label: "small mobile" },
    { width: 768, height: 1024, label: "tablet" },
    { width: 1440, height: 900, label: "desktop" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const layout = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      main: document.querySelector("main")?.getBoundingClientRect().width ?? 0,
      hasMainLandmark: Boolean(document.querySelector("main")),
    }));
    assert.ok(layout.hasMainLandmark, `${viewport.label} must retain the main content landmark`);
    assert.ok(layout.document <= layout.viewport + 1 && layout.body <= layout.viewport + 1,
      `${viewport.label} must not introduce horizontal page overflow: ${JSON.stringify(layout)}`);
    assert.ok(layout.main <= layout.viewport + 1,
      `${viewport.label} main content must fit its viewport: ${JSON.stringify(layout)}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  const filteredHistoryReturn = "/workspace/timeline?filter=documents&q=discharge";
  await page.goto(new URL(`/workspace/documents?returnTo=${encodeURIComponent(filteredHistoryReturn)}`, frontend).toString(), { waitUntil: "domcontentloaded" });
  const returnToHistory = page.getByRole("link", { name: "Back to Care history", exact: true });
  await returnToHistory.waitFor({ state: "visible", timeout: 10_000 });
  assert.equal(await returnToHistory.getAttribute("href"), filteredHistoryReturn,
    "Documents preserves the exact filtered Care history return destination");
  await returnToHistory.click();
  await page.waitForURL((url) => url.pathname === "/workspace/timeline" &&
    url.searchParams.get("filter") === "documents" &&
    url.searchParams.get("q") === "discharge", { timeout: 15_000 });
  await page.waitForFunction(
    () => document.querySelector("#timeline-search")?.value === "discharge",
    undefined,
    { timeout: 5_000 },
  );
  assert.equal(await page.locator("#timeline-search").inputValue(), "discharge",
    "Care history restores the search term when returning from a source document");
  assert.equal(await page.getByRole("button", { name: "Documents", exact: true }).getAttribute("aria-pressed"), "true",
    "Care history restores the selected document filter");

  await page.goto(new URL("/workspace/documents?returnTo=https%3A%2F%2Fexample.com", frontend).toString(), { waitUntil: "domcontentloaded" });
  assert.equal(await page.getByRole("link", { name: "Back to Care history", exact: true }).count(), 0,
    "Documents must reject an external return destination");
  await verifyMobile(page);

  await page.goto(new URL("/workspace/settings", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Settings", exact: true }).waitFor({ timeout: 15_000 });
  const appearanceTab = page.getByRole("tab", { name: /Appearance/ });
  await appearanceTab.click();
  await page.locator("#settings-appearance").waitFor({ state: "visible", timeout: 10_000 });
  await page.locator("#settings-appearance").getByText("Where are these choices saved?", { exact: true }).click();
  assert.match(await page.locator("#settings-appearance").innerText(), /saved in this device/i,
    "Appearance must explain that theme and font preferences are device-local");
  await page.getByRole("link", { name: "Go to Display controls", exact: true }).click();
  const settingsDisplayTrigger = page.getByRole("button", { name: "Display and accessibility settings", exact: true });
  await settingsDisplayTrigger.click();
  await page.locator("#solenos-display-panel").waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("heading", { name: "Display & accessibility", exact: true }).waitFor();
  await page.getByRole("button", { name: "Close display settings", exact: true }).click();
  const personalTab = page.getByRole("tab", { name: /Personal/ });
  await personalTab.focus();
  await personalTab.press("ArrowRight");
  const notificationsTab = page.getByRole("tab", { name: /Notifications/ });
  assert.equal(await notificationsTab.getAttribute("aria-selected"), "true",
    "ArrowRight must move Settings focus and selection to Notifications");
  await notificationsTab.press("ArrowRight");
  const accessTab = page.getByRole("tab", { name: /Access/ });
  assert.equal(await accessTab.getAttribute("aria-selected"), "true",
    "ArrowRight must move Settings focus and selection to Access");
  await page.locator("#settings-account").waitFor({ state: "visible", timeout: 45_000 });
  const accountSection = page.locator("#settings-account");
  // Details disclosure state may be preserved by browser history or restored
  // from the prior workspace route. Open it idempotently instead of toggling
  // blindly and accidentally hiding the account controls.
  await accountSection.evaluate((element) => {
    if (element instanceof HTMLDetailsElement && !element.open) element.open = true;
  });
  try {
    await accountSection.getByRole("button", { name: "Create account", exact: true }).waitFor({ timeout: 15_000 });
  } catch (error) {
    const state = await page.evaluate(() => {
      const section = document.querySelector("#settings-account");
      return {
        accountSectionOpen: section instanceof HTMLDetailsElement ? section.open : null,
        accountSectionText: section?.textContent?.trim().slice(0, 1200) ?? null,
        accountControls: Array.from(section?.querySelectorAll("button") ?? []).map((button) => ({
          text: button.textContent?.trim() ?? "",
          disabled: button.disabled,
          visible: Boolean(button.getClientRects().length),
        })),
        localStorageKeys: Object.keys(localStorage).filter((key) => /session|care|person|caregiver|token|expires|revoke/i.test(key)),
      };
    });
    throw new Error(`Account controls did not reach the expected anonymous-session state: ${JSON.stringify(state)}; ${String(error)}`);
  }
  await accountSection.getByRole("button", { name: "Create account", exact: true }).click();
  try {
    await accountSection.locator("#account-email").waitFor({ state: "visible", timeout: 5_000 });
  } catch (error) {
    const diagnostic = await accountSection.evaluate((section) => ({
      open: section instanceof HTMLDetailsElement ? section.open : null,
      text: section.textContent?.trim().slice(0, 1600) ?? "",
      forms: Array.from(section.querySelectorAll("form")).map((form) => ({
        visible: Boolean(form.getClientRects().length),
        text: form.textContent?.trim().slice(0, 500) ?? "",
        emailCount: form.querySelectorAll("#account-email").length,
      })),
      emailInputs: Array.from(section.querySelectorAll("#account-email")).map((input) => ({
        visible: Boolean(input.getClientRects().length),
        disabled: input instanceof HTMLInputElement ? input.disabled : null,
        parent: input.parentElement?.outerHTML.slice(0, 700) ?? null,
      })),
      buttons: Array.from(section.querySelectorAll("button")).map((button) => ({
        text: button.textContent?.trim() ?? "",
        disabled: button.disabled,
        visible: Boolean(button.getClientRects().length),
      })),
    }));
    console.error("ACCOUNT_CREATE_FORM_DIAGNOSTIC", JSON.stringify(diagnostic));
    throw error;
  }
  const email = page.locator("#account-email");
  const password = page.locator("#account-password");
  const accountForm = email.locator("xpath=ancestor::form");
  const accountPosts = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/accounts") {
      accountPosts.push(request.url());
    }
  });
  await email.fill("not-an-email");
  await password.fill("short");
  assert.equal(await email.evaluate((element) => element.validity.typeMismatch), true,
    "account form must reject an invalid email address");
  assert.equal(await password.evaluate((element) => element.validity.tooShort), true,
    "account form must reject passwords shorter than 12 characters");
  assert.equal(await accountForm.evaluate((form) => form.checkValidity()), false,
    "invalid account details must not pass browser form validation");
  await accountForm.getByRole("button", { name: "Create account", exact: true }).click();
  assert.equal(accountPosts.length, 0, "invalid account details must not be submitted to the backend");
  const accountEmail = `caregiver-${randomUUID()}@example.test`;
  const accountPassword = "SolenOS-account-passphrase-2026!";
  const recoveredPassword = "SolenOS-recovered-passphrase-2026!";
  await email.fill(accountEmail);
  await password.fill(accountPassword);
  assert.equal(await accountForm.evaluate((form) => form.checkValidity()), true,
    "a correctly formatted email and 12+ character password must pass browser validation");
  await accountSection.getByText(/SolenOS does not verify email addresses or send password-reset emails/).waitFor();
  await accountForm.getByRole("button", { name: "Create account", exact: true }).click();
  await accountSection.getByText("Account created and linked to your Care Record.", { exact: true }).waitFor({ timeout: 20_000 });
  const initialRecoveryCode = (await accountSection.locator("code").first().textContent())?.trim() || "";
  assert.ok(initialRecoveryCode.length >= 32, "account creation must issue a one-time recovery code");
  await accountSection.getByRole("button", { name: "I have saved the code", exact: true }).click();

  const tokenBeforeSignout = await page.evaluate(() => localStorage.getItem("solenos_anonymous_access_token"));
  assert.ok(tokenBeforeSignout, "the active account must have a server-issued bearer token before sign-out");
  await accountSection.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.waitForFunction(() => sessionStorage.getItem("solenos_account_signed_out_notice") === "1", { timeout: 15_000 });
  await accountSection.evaluate((element) => {
    if (element instanceof HTMLDetailsElement && !element.open) element.open = true;
  });
  await accountSection.getByText(/Signed out securely\. Your Care Record is still saved/).waitFor({ timeout: 10_000 });
  const tokenAfterSignout = await page.evaluate(() => localStorage.getItem("solenos_anonymous_access_token"));
  assert.notEqual(tokenAfterSignout, tokenBeforeSignout, "the signed-out bearer token must be cleared or replaced, never retained");
  const revokedTokenResponse = await fetch(new URL("/api/v1/care-profile", backend), {
    headers: { authorization: `Bearer ${tokenBeforeSignout}` },
  });
  assert.ok([401, 403].includes(revokedTokenResponse.status), "the previously issued bearer token must no longer access the care profile");
  await accountSection.getByRole("button", { name: "Sign in to an existing account", exact: true }).click();
  const authEmail = accountSection.locator("#account-email");
  const authForm = authEmail.locator("xpath=ancestor::form");
  await authEmail.fill(accountEmail);
  await authForm.locator("#account-password").fill(accountPassword);
  await authForm.getByRole("button", { name: "Sign in", exact: true }).click();
  await accountSection.getByText("Signed in. Your existing Care Record is available.", { exact: true }).waitFor({ timeout: 20_000 });

  const tokenBeforeSecondSignout = await page.evaluate(() => localStorage.getItem("solenos_anonymous_access_token"));
  assert.ok(tokenBeforeSecondSignout, "the reauthenticated account must have a server-issued bearer token before sign-out");
  await page.evaluate(() => sessionStorage.removeItem("solenos_account_signed_out_notice"));
  await accountSection.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.waitForFunction(() => sessionStorage.getItem("solenos_account_signed_out_notice") === "1", { timeout: 15_000 });
  await accountSection.evaluate((element) => {
    if (element instanceof HTMLDetailsElement && !element.open) element.open = true;
  });
  await accountSection.getByText(/Signed out securely\. Your Care Record is still saved/).waitFor({ timeout: 10_000 });
  const tokenAfterSecondSignout = await page.evaluate(() => localStorage.getItem("solenos_anonymous_access_token"));
  assert.notEqual(tokenAfterSecondSignout, tokenBeforeSecondSignout, "the reauthenticated bearer token must be cleared or replaced after sign-out");
  const revokedReauthenticatedTokenResponse = await fetch(new URL("/api/v1/care-profile", backend), {
    headers: { authorization: `Bearer ${tokenBeforeSecondSignout}` },
  });
  assert.ok([401, 403].includes(revokedReauthenticatedTokenResponse.status), "the reauthenticated bearer token must no longer access the care profile");
  const securitySection = page.locator("#settings-security");
  await securitySection.evaluate((element) => {
    if (element instanceof HTMLDetailsElement && !element.open) element.open = true;
  });
  await page.locator("#identity-recovery-email").fill(accountEmail);
  await page.locator("#identity-recovery-code").fill(initialRecoveryCode);
  await page.locator("#identity-recovery-password").fill(recoveredPassword);
  await securitySection.getByRole("button", { name: "Restore account access", exact: true }).click();
  assert.equal(await page.locator("#settings-panel").getAttribute("aria-label"), "Access",
    "the Access category must remain selected while account recovery changes the identity");
  assert.equal(await securitySection.isVisible(), true,
    "the recovery controls must remain visible after identity changes");
  await securitySection.getByText("Your account is ready. You are signed in on this device.", { exact: true }).waitFor({ timeout: 20_000 });
  const replacementRecoveryCode = (await securitySection.locator("code").first().textContent())?.trim() || "";
  assert.ok(replacementRecoveryCode.length >= 32, "fresh-browser recovery must issue a replacement one-time recovery code");
  const recoveredIdentity = await page.evaluate(() => ({
    token: localStorage.getItem("solenos_anonymous_access_token"),
    personId: localStorage.getItem("solenos_backend_person_id"),
    caregiverId: localStorage.getItem("solenos_backend_caregiver_id"),
    expiresAt: localStorage.getItem("solenos_anonymous_session_expires_at"),
  }));
  assert.ok(recoveredIdentity.token, "account recovery must leave a current anonymous-session token");
  assert.ok(recoveredIdentity.expiresAt, "account recovery must preserve the current session expiry");
  // Recovery rotates the bearer. Keep the Node-side fixture in sync with the
  // browser's newly issued credential before subsequent API and browser tests.
  identity.token = recoveredIdentity.token;
  identity.headers.authorization = `Bearer ${recoveredIdentity.token}`;
  session.access_token = recoveredIdentity.token;
  session.expires_at = recoveredIdentity.expiresAt;
  assert.equal(recoveredIdentity.personId, shareSession.person.id,
    "recovery must restore the original Care Record rather than create a new one");
  assert.equal(recoveredIdentity.caregiverId, shareSession.caregiver.id,
    "recovery must restore the original caregiver identity");

  await page.reload({ waitUntil: "domcontentloaded" });
  try {
    await page.getByRole("heading", { name: "Settings", exact: true }).waitFor({ timeout: 45_000 });
  } catch (error) {
    const diagnostic = await page.evaluate(() => ({
      href: window.location.href,
      title: document.title,
      body: document.body.innerText.slice(0, 1800),
      tokenPresent: Boolean(localStorage.getItem("solenos_anonymous_access_token")),
      personIdPresent: Boolean(localStorage.getItem("solenos_backend_person_id")),
      caregiverIdPresent: Boolean(localStorage.getItem("solenos_backend_caregiver_id")),
      sessionRevoked: localStorage.getItem("solenos_anonymous_session_revoked") !== null,
    }));
    console.error("SETTINGS_AFTER_RECOVERY_RELOAD_DIAGNOSTIC", JSON.stringify(diagnostic));
    throw error;
  }
  await page.getByRole("tab", { name: /Access/ }).click();
  await page.locator("#settings-account").waitFor({ state: "visible", timeout: 45_000 });
  const secondAccountLogin = await request("/api/v1/accounts/login", {
    method: "POST",
    body: { email: accountEmail, password: recoveredPassword },
  });
  assert.equal(secondAccountLogin.status, 200, JSON.stringify(secondAccountLogin.payload));
  await accountSection.getByRole("button", { name: "Delete account", exact: true }).waitFor({ timeout: 20_000 });
  await accountSection.getByRole("button", { name: "Delete account", exact: true }).click();
  const deleteAccountForm = accountSection.locator("form");
  await deleteAccountForm.locator("#account-password").fill(recoveredPassword);
  await deleteAccountForm.getByRole("button", { name: "Delete account", exact: true }).click();
  await accountSection.getByText("Account deleted. Your Care Record and care history were not deleted.", { exact: true }).waitFor({ timeout: 20_000 });
  const revokedAccountSession = await request(
    `/api/v1/persons/${encodeURIComponent(shareSession.person.id)}`,
    { token: secondAccountLogin.payload.access_token },
  );
  assert.equal(revokedAccountSession.status, 401,
    "deleting the account must revoke other account-linked sessions without deleting the Care Record");
  const deletedLogin = await request("/api/v1/accounts/login", {
    method: "POST",
    body: { email: accountEmail, password: recoveredPassword },
  });
  assert.ok([401, 404].includes(deletedLogin.status),
    "deleted account credentials must no longer authenticate");

  const retainedCareRecord = await request(
    `/api/v1/persons/${encodeURIComponent(shareSession.person.id)}`,
    { token: recoveredIdentity.token },
  );
  assert.equal(retainedCareRecord.status, 200,
    "deleting the account must retain this device's anonymous Care Record session");

  const deletedAccount = await request("/api/v1/accounts/me", {
    token: recoveredIdentity.token,
  });
  assert.equal(deletedAccount.status, 200);
  assert.equal(deletedAccount.payload?.account, null,
    "the retained anonymous session must no longer expose a deleted account");
  await context.close();

  // Test local workspace deletion with a disposable identity, never the shared
  // caregiver fixture used by the remaining acceptance journeys.
  const disposableSession = await newSession("more-menu local deletion");
  const disposableIdentity = auth(disposableSession);
  const disposableSeed = await request("/api/v1/daily/log", {
    token: disposableIdentity.token,
    method: "POST",
    body: {
      person_id: disposableIdentity.personId,
      caregiver_id: disposableIdentity.caregiverId,
      capture_idempotency_key: unique("disposable-local-delete"),
      observation: "Synthetic test fixture: one care update exists before local workspace deletion.",
      source: "critical_care_journey_e2e",
    },
  });
  assert.ok([200, 201].includes(disposableSeed.status), JSON.stringify(disposableSeed.payload));
  const disposable = await createBrowserPage(
    disposableSession,
    "/workspace",
    { width: 390, height: 844 },
  );
  await disposable.page.getByRole("heading", { name: "Today", exact: true }).waitFor({ timeout: 20_000 });
  const identityBeforeDeletion = await disposable.page.evaluate(() => ({
    token: localStorage.getItem("solenos_anonymous_access_token"),
    personId: localStorage.getItem("solenos_backend_person_id"),
    caregiverId: localStorage.getItem("solenos_backend_caregiver_id"),
  }));
  assert.deepEqual(identityBeforeDeletion, {
    token: disposableIdentity.token,
    personId: disposableIdentity.personId,
    caregiverId: disposableIdentity.caregiverId,
  }, "the disposable browser must start with its own identity before deletion");
  await disposable.page.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const open = indexedDB.open("solenos-durable-write-queue", 1);
      open.onupgradeneeded = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains("writes")) db.createObjectStore("writes", { keyPath: "id" });
        if (!db.objectStoreNames.contains("keys")) db.createObjectStore("keys", { keyPath: "id" });
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const transaction = database.transaction(["writes", "keys"], "readwrite");
    transaction.objectStore("writes").put({ id: "synthetic-unsent-care-update" });
    transaction.objectStore("keys").put({ id: "device-encryption-key" });
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();
  });
  const deletionRequests = [];
  disposable.page.on("request", (request) => {
    if (request.url().includes("/api/v1/") && request.method() === "DELETE") {
      deletionRequests.push(request.url());
    }
  });
  const deleteMenu = await disposable.page.getByRole("button", {
    name: "More care record actions", exact: true,
  }).click().then(() => disposable.page.getByRole("menu", { name: "Care record actions", exact: true }));
  await deleteMenu.waitFor({ state: "visible", timeout: 5_000 });
  const deleteDialogPromise = disposable.page.waitForEvent("dialog");
  const deleteClick = deleteMenu.getByRole("menuitem", { name: "Clear this device", exact: true }).click();
  const deleteDialog = await deleteDialogPromise;
  assert.match(deleteDialog.message(), /unsent updates stored only in this browser/i,
    "device cleanup must tell caregivers that unsent local updates will be removed");
  assert.match(deleteDialog.message(), /An update already being sent may still reach SolenOS/i,
    "device cleanup must disclose that an in-flight request may still reach the server");
  assert.match(deleteDialog.message(), /does not delete care information already saved in SolenOS/i,
    "workspace deletion must distinguish local browser data from saved care information");
  await deleteDialog.accept();
  await deleteClick;
  await disposable.page.waitForURL("**/start", { timeout: 15_000 });
  const clearedLocalData = await disposable.page.evaluate(async () => ({
    token: window.localStorage.getItem("solenos_anonymous_access_token"),
    personId: window.localStorage.getItem("solenos_backend_person_id"),
    caregiverId: window.localStorage.getItem("solenos_backend_caregiver_id"),
    expiresAt: window.localStorage.getItem("solenos_anonymous_session_expires_at"),
    legacyPersonId: window.localStorage.getItem("solenos_person_id"),
    deletionMarker: window.localStorage.getItem("solenos_anonymous_session_revoked"),
    sessionStorageCount: window.sessionStorage.length,
    indexedDatabaseNames: (await window.indexedDB.databases()).map((database) => database.name),
  }));
  assert.deepEqual({
    token: clearedLocalData.token,
    personId: clearedLocalData.personId,
    caregiverId: clearedLocalData.caregiverId,
    expiresAt: clearedLocalData.expiresAt,
    legacyPersonId: clearedLocalData.legacyPersonId,
  }, {
    token: null,
    personId: null,
    caregiverId: null,
    expiresAt: null,
    legacyPersonId: null,
  }, "workspace deletion must clear current and legacy browser identity data without recreating a session on /start");
  assert.ok(clearedLocalData.deletionMarker, "workspace deletion must retain the local marker that blocks silent record recreation");
  assert.equal(clearedLocalData.sessionStorageCount, 0, "workspace deletion must clear temporary browser-session state");
  assert.ok(!clearedLocalData.indexedDatabaseNames.includes("solenos-durable-write-queue"),
    "workspace deletion must remove encrypted offline submissions and their device key from IndexedDB");
  assert.equal(deletionRequests.length, 0,
    "workspace deletion must not call an endpoint that deletes saved care information");
  const revokedSession = await request(
    `/api/v1/persons/${encodeURIComponent(disposableIdentity.personId)}`,
    { token: disposableIdentity.token },
  );
  assert.equal(revokedSession.status, 401,
    "the anonymous browser session must be revoked after local workspace deletion");
  await disposable.context.close();
});

await record("01d secondary routes and reminder actions persist through reload", async () => {
  const assignableMembers = await request("/api/v1/caregiver-access/assignable-members", { token: identity.token });
  assert.equal(assignableMembers.status, 200, JSON.stringify(assignableMembers.payload));
  assert.ok(
    assignableMembers.payload.some((member) =>
      member.caregiver_id === identity.caregiverId && member.can_complete_assigned_reminders === true
    ),
    "the primary caregiver must remain eligible to own a reminder when no second caregiver is assigned",
  );
  const { context, page } = await createBrowserPage(
    session,
    "/workspace/reminders",
    { width: 390, height: 844 },
  );

  for (const [route, expectedPath, expectedHash] of [
    ["/workspace/community", "/workspace", ""],
    ["/workspace/continuity", "/workspace/care-continuity", ""],
    ["/workspace/record", "/workspace/care-continuity", ""],
    ["/settings", "/workspace/settings", ""],
    ["/workspace/notifications", "/workspace/notifications", ""],
  ]) {
    await page.goto(new URL(route, frontend).toString(), { waitUntil: "domcontentloaded" });
    await page.waitForURL((url) =>
      url.pathname === expectedPath && url.hash === expectedHash,
      { timeout: 15_000 },
    );
  }
  await page.locator("#solenos-notifications-title").waitFor({ state: "visible", timeout: 15_000 });
  await page.goto(new URL("/workspace/settings", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Settings", exact: true }).waitFor({ timeout: 15_000 });
  await page.getByRole("tab", { name: /Access/ }).click();
  await page.locator("#settings-account").waitFor({ state: "visible", timeout: 45_000 });
  assert.equal(await page.locator("#settings-profile").count(), 0, "inactive Settings panels must stay unmounted");
  await page.getByRole("tab", { name: /Personal/ }).click();
  await page.locator("#settings-profile").waitFor({ state: "visible", timeout: 15_000 });
  await verifyMobile(page);

  await page.goto(new URL("/workspace/reminders", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Reminders", exact: true }).waitFor({ timeout: 15_000 });
  await verifyMobile(page);

  const form = page.locator("form.care-reminder-form");
  await form.locator("select").waitFor({ state: "visible", timeout: 15_000 });
  assert.equal(await form.locator("select").inputValue(), identity.caregiverId,
    "the authenticated caregiver must be selected as the default reminder owner");
  await page.waitForFunction(
    (caregiverId) => document.querySelector("form.care-reminder-form select")?.value === caregiverId,
    identity.caregiverId,
    { timeout: 15_000 },
  );
  const titleInput = form.getByLabel("What needs following up?");
  const dueInput = form.getByLabel("Due date and time");
  const noteInput = form.getByLabel("Context (optional)");
  const saveButton = form.getByRole("button", { name: "Save reminder", exact: true });
  assert.equal(await titleInput.inputValue(), "");
  assert.equal(await saveButton.isDisabled(), true,
    "an empty reminder must not be submitted");

  const firstTitle = unique("Browser reminder — appointment follow-up");
  await titleInput.fill(firstTitle);
  await noteInput.fill("Check the clinic's appointment confirmation.");
  assert.ok(await dueInput.inputValue(),
    "the reminder form must provide a valid default due date");
  await saveButton.click();
  await page.getByRole("status").filter({ hasText: "Reminder saved." }).waitFor({ timeout: 15_000 });
  let firstItem = page.locator(".care-reminder-item").filter({ hasText: firstTitle });
  await firstItem.waitFor({ timeout: 15_000 });

  const persistedAfterCreate = await request(
    `/api/v1/reminders/${encodeURIComponent(identity.personId)}`,
    { token: identity.token },
  );
  assert.equal(persistedAfterCreate.status, 200, JSON.stringify(persistedAfterCreate.payload));
  let firstSaved = persistedAfterCreate.payload.find((item) => item.title === firstTitle);
  assert.ok(firstSaved, "the reminder must be saved by the backend");
  assert.equal(firstSaved.status, "open");
  assert.equal(firstSaved.note, "Check the clinic's appointment confirmation.");
  assert.equal(firstSaved.snooze_count, 0);

  await firstItem.getByRole("button", { name: "Snooze 1 hour", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Reminder moved one hour later." }).waitFor({ timeout: 15_000 });
  const persistedAfterSnooze = await request(
    `/api/v1/reminders/${encodeURIComponent(identity.personId)}`,
    { token: identity.token },
  );
  assert.equal(persistedAfterSnooze.status, 200, JSON.stringify(persistedAfterSnooze.payload));
  firstSaved = persistedAfterSnooze.payload.find((item) => item.id === firstSaved.id);
  assert.equal(firstSaved.status, "open", "snoozing must not complete a reminder");
  assert.equal(firstSaved.snooze_count, 1, "snooze count must be persisted");
  assert.ok(firstSaved.snoozed_at, "snooze time must be persisted");
  assert.equal(firstSaved.lifecycle_history.at(-1)?.action, "care.reminder.snoozed");
  assert.equal(firstSaved.lifecycle_history.at(-1)?.actor_caregiver_id, identity.caregiverId);

  firstItem = page.locator(".care-reminder-item").filter({ hasText: firstTitle });
  await firstItem.getByText("Reminder history", { exact: true }).click();
  await firstItem.getByText(/Snoozed by/).waitFor({ timeout: 10_000 });
  await firstItem.getByRole("button", { name: "Mark complete", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Reminder marked complete." }).waitFor({ timeout: 15_000 });
  await page.getByLabel("Show").selectOption("completed");
  firstItem = page.locator(".care-reminder-item").filter({ hasText: firstTitle });
  await firstItem.waitFor({ timeout: 15_000 });
  const completed = await request(
    `/api/v1/reminders/${encodeURIComponent(identity.personId)}?status=completed`,
    { token: identity.token },
  );
  assert.equal(completed.status, 200, JSON.stringify(completed.payload));
  const completedReminder = completed.payload.find((item) => item.id === firstSaved.id);
  assert.equal(completedReminder?.status, "completed");
  assert.ok(completedReminder?.lifecycle_history.some((event) => event.action === "care.reminder.completed"));

  await page.getByLabel("Show").selectOption("open");
  const secondTitle = unique("Browser reminder — cancel test");
  await titleInput.fill(secondTitle);
  await noteInput.fill("This reminder will be cancelled in the test.");
  await saveButton.click();
  await page.getByRole("status").filter({ hasText: "Reminder saved." }).waitFor({ timeout: 15_000 });
  const secondItem = page.locator(".care-reminder-item").filter({ hasText: secondTitle });
  await secondItem.waitFor({ timeout: 15_000 });
  await secondItem.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Reminder cancelled." }).waitFor({ timeout: 15_000 });
  await page.getByLabel("Show").selectOption("cancelled");
  await page.locator(".care-reminder-item").filter({ hasText: secondTitle }).waitFor({ timeout: 15_000 });
  const cancelled = await request(
    `/api/v1/reminders/${encodeURIComponent(identity.personId)}?status=cancelled`,
    { token: identity.token },
  );
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.payload));
  assert.ok(cancelled.payload.some((item) => item.title === secondTitle && item.status === "cancelled"));

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Reminders", exact: true }).waitFor({ timeout: 15_000 });
  await page.getByLabel("Show").selectOption("cancelled");
  await page.locator(".care-reminder-item").filter({ hasText: secondTitle }).waitFor({ timeout: 15_000 });
  const backToCareInformation = page.getByRole("link", { name: "Back to Care information", exact: true });
  assert.equal(await backToCareInformation.getAttribute("href"), "/workspace/care-continuity");
  await backToCareInformation.click();
  await page.waitForURL("**/workspace/care-continuity", { timeout: 15_000 });
  await context.close();
});

await record("Settings categories stay focused and only mount the selected section", async () => {
  const { context, page, pageErrors } = await createBrowserPage(session, "/workspace/settings", { width: 390, height: 844 });
  await page.getByRole("heading", { name: "Settings", exact: true }).waitFor({ timeout: 15_000 });
  const tabs = page.getByRole("tab");
  assert.equal(await tabs.count(), 4, "Settings must present four concise categories");
  await page.getByRole("tab", { name: /^Personal/ }).waitFor();
  await page.locator("#settings-profile").waitFor({ state: "visible", timeout: 45_000 });
  assert.equal(await page.locator("#settings-profile").isVisible(), true);
  assert.equal(await page.locator("#settings-caregivers").count(), 0,
    "caregiver access controls must not mount while the Personal category is selected");
  await page.getByRole("tab", { name: /^Access/ }).click();
  await page.locator("#settings-caregivers").waitFor({ state: "visible", timeout: 45_000 });
  await page.getByRole("tab", { name: /^Notifications/ }).click();
  await page.locator("#settings-notifications").waitFor({ state: "visible", timeout: 10_000 });
  assert.equal(await page.getByRole("link", { name: "Open notifications", exact: true }).getAttribute("href"), "/workspace/notifications");
  await page.getByRole("tab", { name: /^Privacy/ }).click();
  await page.locator("#settings-privacy").waitFor({ state: "visible", timeout: 10_000 });
  assert.deepEqual(pageErrors, [], "switching Settings categories must not throw browser errors");
  await verifyMobile(page);
  await context.close();
});

await record("01e notification preferences, refresh and read receipt work in the browser", async () => {
  const { context, page, pageErrors } = await createBrowserPage(session, "/workspace/notifications", { width: 390, height: 844 });
  await page.locator("#solenos-notifications-title").waitFor({ timeout: 15_000 });
  await page.getByText("Loading your notification settings…", { exact: true }).waitFor({ state: "hidden", timeout: 15_000 });
  await page.getByText("Loading notifications…", { exact: true }).waitFor({ state: "hidden", timeout: 15_000 });
  const quietHoursToggle = page.locator(".mobile-toggle input[type='checkbox']").nth(0);
  const remindersToggle = page.locator(".mobile-toggle input[type='checkbox']").nth(1);
  // The native checkbox fills the visual switch hit area while remaining transparent.
  await remindersToggle.waitFor({ state: "visible", timeout: 15_000 });
  let persisted = await request("/api/v1/notifications/preferences", { token: identity.token });
  assert.equal(persisted.status, 200, JSON.stringify(persisted.payload));
  const initialPreferences = persisted.payload;
  const waitForPreference = async (key, expectedValue) => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const latest = await request("/api/v1/notifications/preferences", { token: identity.token });
      assert.equal(latest.status, 200, JSON.stringify(latest.payload));
      if (latest.payload[key] === expectedValue) return latest;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`Notification preference ${key} did not persist as ${expectedValue}`);
  };
  const waitForToggleEnabled = async (index) => {
    await page.waitForFunction((controlIndex) => {
      const control = document.querySelectorAll(".mobile-toggle input[type='checkbox']")[controlIndex];
      return control instanceof HTMLInputElement && !control.disabled;
    }, index, { timeout: 10_000 });
  };
  if (await quietHoursToggle.isEnabled()) {
    await page.getByLabel("Starts").fill("21:00");
    await page.getByLabel("Ends").fill("08:00");
    await page.getByLabel("Quiet-hours time zone").fill("UTC");
    await page.getByRole("button", { name: "Save quiet-hours settings", exact: true }).click();
    await page.getByText("Notification settings saved.", { exact: true }).waitFor({ timeout: 10_000 });
    await waitForToggleEnabled(0);
    persisted = await request("/api/v1/notifications/preferences", { token: identity.token });
    assert.equal(persisted.status, 200, JSON.stringify(persisted.payload));
    assert.equal(persisted.payload.quiet_hours_start, "21:00");
    assert.equal(persisted.payload.quiet_hours_end, "08:00");
    assert.equal(persisted.payload.timezone_name, "UTC");
    // Saving the schedule temporarily disables both controls while the
    // preference request is in flight. Wait for the UI to re-enable the
    // native checkbox before exercising its persisted state transition.
    await page.waitForFunction(() => {
      const control = document.querySelectorAll(".mobile-toggle input[type='checkbox']")[0];
      return control instanceof HTMLInputElement && !control.disabled;
    }, null, { timeout: 10_000 });
    await quietHoursToggle.click();
    persisted = await waitForPreference("quiet_hours_enabled", !initialPreferences.quiet_hours_enabled);
    await waitForToggleEnabled(0);
    assert.equal(persisted.payload.quiet_hours_enabled, !initialPreferences.quiet_hours_enabled,
      "quiet-hours toggle must persist its selected state");
    assert.equal(await quietHoursToggle.isChecked(), !initialPreferences.quiet_hours_enabled,
      "quiet-hours checkbox must reflect its persisted state");
    await page.waitForFunction(() => {
      const control = document.querySelectorAll(".mobile-toggle input[type='checkbox']")[0];
      return control instanceof HTMLInputElement && !control.disabled;
    }, null, { timeout: 10_000 });
    await quietHoursToggle.click();
    persisted = await waitForPreference("quiet_hours_enabled", initialPreferences.quiet_hours_enabled);
    await waitForToggleEnabled(0);
    assert.equal(await quietHoursToggle.isChecked(), initialPreferences.quiet_hours_enabled,
      "quiet-hours checkbox must restore its original persisted state");
    await page.getByRole("button", { name: "Save quiet-hours settings", exact: true }).click();
    await page.getByText("Notification settings saved.", { exact: true }).waitFor({ timeout: 10_000 });
    await waitForToggleEnabled(0);
    persisted = await waitForPreference("quiet_hours_enabled", initialPreferences.quiet_hours_enabled);
    assert.equal(persisted.payload.quiet_hours_enabled, initialPreferences.quiet_hours_enabled,
      "saving quiet-hours settings must preserve the selected state");
  } else {
    await page.getByText(/Quiet-hours times aren't available from the server right now/).waitFor({ timeout: 10_000 });
    assert.equal(await quietHoursToggle.isDisabled(), true,
      "quiet-hours controls must remain disabled when the server has not supplied a valid schedule");
  }
  if (!(await remindersToggle.isChecked())) await remindersToggle.click();
  persisted = await waitForPreference("reminders_enabled", true);
  await waitForToggleEnabled(1);
  assert.equal(persisted.payload.reminders_enabled, true, "enabling care reminders must persist");
  assert.equal(await remindersToggle.isChecked(), true, "care reminders checkbox must reflect its persisted state");

  const title = unique("Browser notification — due reminder");
  const createdReminder = await request("/api/v1/reminders", { token: identity.token, method: "POST", body: {
    person_id: identity.personId, title, note: "Verify the in-app notification workflow.",
    due_at: new Date(Date.now() - 60_000).toISOString(), assigned_to_caregiver_id: identity.caregiverId,
  } });
  assert.equal(createdReminder.status, 201, JSON.stringify(createdReminder.payload));
  let matchingNotification = null;
  // The durable reminder worker polls every 30 seconds; allow two full cycles plus request latency.
  for (let attempt = 0; attempt < 65; attempt += 1) {
    const feed = await request("/api/v1/notifications?limit=100&offset=0", { token: identity.token });
    assert.equal(feed.status, 200, JSON.stringify(feed.payload));
    matchingNotification = feed.payload.items?.find((item) => item.title === title) ?? null;
    if (matchingNotification) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  assert.ok(matchingNotification, "a due reminder must create a persisted in-app notification");

  if (await remindersToggle.isChecked()) await remindersToggle.click();
  persisted = await waitForPreference("reminders_enabled", false);
  await waitForToggleEnabled(1);
  assert.equal(persisted.payload.reminders_enabled, false, "disabling care reminders must persist");
  assert.equal(await remindersToggle.isChecked(), false, "care reminders checkbox must reflect its persisted state");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#solenos-notifications-title").waitFor({ timeout: 15_000 });
  await page.getByText("Loading your notification settings…", { exact: true }).waitFor({ state: "hidden", timeout: 15_000 });
  const reloadedToggle = page.locator(".mobile-toggle input[type='checkbox']").nth(1);
  assert.equal(await reloadedToggle.isChecked(), false, "the saved reminder preference must be restored after reload");
  await reloadedToggle.click();
  persisted = await waitForPreference("reminders_enabled", true);
  await waitForToggleEnabled(1);
  assert.equal(persisted.payload.reminders_enabled, true, "re-enabling care reminders after reload must persist");
  assert.equal(await reloadedToggle.isChecked(), true, "the accessible reminder checkbox must update after reload");
  await page.getByText("Loading notifications…", { exact: true }).waitFor({ state: "hidden", timeout: 15_000 });
  await page.getByRole("button", { name: "Refresh notifications", exact: true }).click();
  const notificationCard = page.locator(".settings-notification-inbox article").filter({ hasText: title });
  await notificationCard.waitFor({ timeout: 15_000 });
  await notificationCard.getByRole("button", { name: "Mark read", exact: true }).click();
  await notificationCard.getByText("Read", { exact: true }).waitFor({ timeout: 10_000 });
  const afterRead = await request("/api/v1/notifications?limit=100&offset=0", { token: identity.token });
  assert.equal(afterRead.status, 200, JSON.stringify(afterRead.payload));
  assert.equal(afterRead.payload.items?.find((item) => item.id === matchingNotification.id)?.is_read, true,
    "Mark read must persist a read receipt in the backend");

  await page.getByRole("link", { name: "Manage care reminders", exact: true }).click();
  await page.getByRole("heading", { name: "Reminders", exact: true }).waitFor({ timeout: 15_000 });
  await page.waitForURL("**/workspace/reminders", { timeout: 15_000 });

  // Verify the Settings entry point, then the persistent workspace-header shortcut.
  await page.goto(new URL("/workspace/settings", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Settings", exact: true }).waitFor({ timeout: 15_000 });
  await page.getByRole("tab", { name: /^Notifications/ }).click();
  await page.getByRole("link", { name: "Open notifications", exact: true }).click();
  await page.locator("#solenos-notifications-title").waitFor({ timeout: 15_000 });
  await page.goto(new URL("/workspace", frontend).toString(), { waitUntil: "domcontentloaded" });
  const headerNotifications = page.locator(".solenos-notification-shortcut");
  await headerNotifications.waitFor({ state: "visible", timeout: 15_000 });
  await headerNotifications.click();
  await page.locator("#solenos-notifications-title").waitFor({ timeout: 15_000 });
  await page.waitForURL("**/workspace/notifications", { timeout: 15_000 });
  assert.deepEqual(pageErrors, [], "notification controls and all navigation entry points must not throw browser errors");
  await verifyMobile(page);
  await context.close();
});

await record("01f missing freshness schedules explain the managed-policy boundary and recovery path", async () => {
  const { context, page, pageErrors } = await createBrowserPage(session, "/workspace/care-continuity", { width: 390, height: 844 });
  await page.getByText("Sources of care information", { exact: true }).click();
  await page.getByText("Original notes and documents", { exact: true }).click();
  await page.getByRole("heading", { name: "Notes and documents behind care information" }).waitFor({ timeout: 20_000 });
  const policies = await request("/api/v1/care-continuity/evidence-freshness/policies", { token: identity.token });
  assert.equal(policies.status, 200, JSON.stringify(policies.payload));
  assert.equal(policies.payload.items?.length ?? 0, 0, "the isolated caregiver record begins without a configured freshness policy");
  await page.getByText("Check whether information is still up to date", { exact: true }).click();
  await page.getByText("SolenOS manages these schedules, so you can’t create or change one here.", { exact: false }).waitFor({ timeout: 10_000 });
  assert.equal(await page.getByRole("button", { name: "Save review schedule", exact: true }).count(), 0,
    "caregivers must not author internal freshness policies from Care Continuity");
  assert.equal(await page.getByRole("link", { name: "Open Documents", exact: true }).getAttribute("href"), "/workspace/documents");
  assert.equal(await page.getByRole("link", { name: "Get help", exact: true }).getAttribute("href"), "/workspace/settings#settings-help");
  await page.getByRole("button", { name: "Check again", exact: true }).click();
  assert.deepEqual(pageErrors, [], "the managed freshness empty state and retry must not throw browser errors");
  await verifyMobile(page);
  await context.close();
});

// 2. Daily Capture: write, idempotent replay, invalid payload, expired bearer, then retrieve.// 2. Daily Capture: write, idempotent replay, invalid payload, expired bearer, then retrieve.
let dailyCaptureEventId;
await record("02 Daily Capture", async () => {
  const key = unique("daily-capture");
  const payload = {
    person_id: identity.personId,
    caregiver_id: identity.caregiverId,
    capture_idempotency_key: key,
    observation: "Caregiver reports restless sleep and three overnight awakenings.",
    source: "critical_care_journey_e2e",
  };
  const saved = await request("/api/v1/daily/log", { token: identity.token, method: "POST", body: payload });
  assert.ok([200, 201].includes(saved.status), JSON.stringify(saved.payload));
  assert.ok(saved.payload.id);
  dailyCaptureEventId = saved.payload.id;
  const replay = await request("/api/v1/daily/log", { token: identity.token, method: "POST", body: payload });
  assert.ok([200, 201].includes(replay.status), JSON.stringify(replay.payload));
  assert.equal(replay.payload.id, saved.payload.id);
  assert.equal(replay.payload.idempotent_replay, true);
  const invalid = await request("/api/v1/daily/log", { token: identity.token, method: "POST", body: { person_id: identity.personId, caregiver_id: identity.caregiverId, capture_idempotency_key: 4, observation: "bad request" } });
  assert.equal(invalid.status, 422);
  const expired = await request(`/api/v1/persons/${identity.personId}`, { token: "expired-invalid-token" });
  assert.equal(expired.status, 401);
  const history = await request(`/api/v1/events/${identity.personId}`, { token: identity.token });
  assert.equal(history.status, 200, JSON.stringify(history.payload));
  assert.ok(JSON.stringify(history.payload).includes(saved.payload.id));
});

// 3. Add Record: persist evidence, reject invalid references, and reload the record.
let evidenceId;
await record("03 Add Record", async () => {
  const key = unique("add-record");
  const payload = {
    person_id: identity.personId,
    uploaded_by_caregiver_id: identity.caregiverId,
    type: "note",
    evidence_kind: "caregiver_report",
    epistemic_status: "unverified",
    source_text: "Caregiver reports reduced appetite at breakfast; no cause established.",
    source_type: "critical_care_journey_e2e",
    ingestion_key: key,
  };
  const saved = await request("/api/v1/evidence", { token: identity.token, method: "POST", body: payload });
  assert.ok([200, 201].includes(saved.status), JSON.stringify(saved.payload));
  evidenceId = saved.payload.id;
  const replay = await request("/api/v1/evidence", { token: identity.token, method: "POST", body: payload });
  assert.equal(replay.status, 200, JSON.stringify(replay.payload));
  assert.equal(replay.payload.id, evidenceId);
  const invalid = await request("/api/v1/evidence", {
    token: identity.token, method: "POST",
    body: { ...payload, person_id: "another-person", ingestion_key: unique("invalid") },
  });
  assert.equal(invalid.status, 403);
  const reread = await request(`/api/v1/evidence/${identity.personId}`, { token: identity.token });
  assert.equal(reread.status, 200);
  assert.ok(reread.payload.some((row) => row.id === evidenceId));
});

// 3b. A caregiver-facing question must be linked to the exact saved source and intended answerer.
let caregiverQuestionId;
await record("03b source-backed caregiver question routing", async () => {
  const rationale = "The healthcare professional needs to clarify the appetite change before the next care decision.";
  const question = await request("/api/v1/uncertainty/questions", {
    token: identity.token,
    method: "POST",
    body: {
      person_id: identity.personId,
      question: "Ask the healthcare professional whether the reduced breakfast appetite needs follow-up.",
      subject_type: "person",
      subject_id: identity.personId,
      intended_answerer_role: "professional",
      intended_answerer_label: "Healthcare professional",
      necessity: "necessary",
      necessity_rationale: rationale,
      priority: "high",
      evidence_ids: [evidenceId],
      context: [{
        source_kind: "caregiver_report",
        source_id: evidenceId,
        necessity_assessment: {
          necessity_rationale: rationale,
          decision_dependency: "The caregiver needs the professional's answer before deciding what follow-up is appropriate.",
          evidence_ids: [evidenceId],
        },
      }],
      created_by_caregiver_id: identity.caregiverId,
    },
  });
  assert.equal(question.status, 200, JSON.stringify(question.payload));
  caregiverQuestionId = question.payload.id;
  const recommended = await request("/api/v1/uncertainty/questions/recommended/" + identity.personId, {
    token: identity.token,
  });
  assert.equal(recommended.status, 200, JSON.stringify(recommended.payload));
  assert.ok(
    recommended.payload.questions.some((item) => item.id === caregiverQuestionId),
    "the source-backed question with an explicit professional answerer must enter the caregiver question queue",
  );
});

// 3b. Mobile Documents UI: real file-picker upload and browser camera capture.
await record("03b mobile document file picker, upload progress and camera scanner", async () => {
  const mobileDocuments = await createBrowserPage(
    session,
    "/workspace/documents",
    { width: 390, height: 844 },
    { permissions: ["camera"] },
  );
  const mobilePage = mobileDocuments.page;
  await mobilePage.getByRole("heading", { name: "Saved documents and photos", exact: true }).waitFor({ timeout: 20_000 });
  await mobilePage.getByText("Loading saved documents", { exact: true }).waitFor({ state: "hidden", timeout: 20_000 });
  const mobileFilename = `synthetic-mobile-document-${randomUUID()}.txt`;
  const [mobileFileChooser] = await Promise.all([
    mobilePage.waitForEvent("filechooser"),
    mobilePage.getByRole("button", { name: "Upload files", exact: true }).click(),
  ]);
  await mobileFileChooser.setFiles({
    name: mobileFilename,
    mimeType: "text/plain",
    buffer: Buffer.from("Synthetic mobile upload. Original source must remain unchanged.", "utf8"),
  });
  await mobilePage.getByText(/1 file is ready to save/).waitFor({ timeout: 20_000 });
  await mobilePage.getByRole("heading", { name: "Save your files", exact: true }).waitFor();
  await mobilePage.getByRole("button", { name: "Save files", exact: true }).click();
  await mobilePage.getByText(/SolenOS saved 1 original file/).waitFor({ timeout: 30_000 });

  let savedDocument = null;
  const uploadDeadline = Date.now() + 30_000;
  while (Date.now() < uploadDeadline) {
    const listing = await request(`/api/v1/evidence/${encodeURIComponent(identity.personId)}`, { token: identity.token });
    assert.equal(listing.status, 200, JSON.stringify(listing.payload));
    savedDocument = listing.payload.find((item) => {
      let metadata = item.extra_metadata;
      if (typeof metadata === "string") { try { metadata = JSON.parse(metadata); } catch { metadata = {}; } }
      return metadata?.filename === mobileFilename;
    });
    if (savedDocument?.id) break;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  assert.ok(savedDocument?.id, "the mobile file-picker upload must be persisted by the real backend");

  const unreadableSourcePage = await browser.newPage({ viewport: { width: 800, height: 1000 }, deviceScaleFactor: 1 });
  await unreadableSourcePage.setContent('<!doctype html><html><body style="margin:0;width:800px;height:1000px;background:#fff"></body></html>');
  const unreadablePng = await unreadableSourcePage.screenshot({ type: "png", fullPage: true });
  await unreadableSourcePage.close();

  const replacementSourcePage = await browser.newPage({ viewport: { width: 800, height: 1000 }, deviceScaleFactor: 1 });
  await replacementSourcePage.setContent('<!doctype html><html><body style="margin:0;padding:48px;width:800px;height:1000px;background:#fff;font-family:Arial,sans-serif;color:#111"><h1>Replacement scan page</h1><p>Caregiver record: follow-up instructions were reviewed.</p></body></html>');
  const replacementPng = await replacementSourcePage.screenshot({ type: "png", fullPage: true });
  await replacementSourcePage.close();

  // A deterministic one-page PDF fixture verifies the mobile PDF picker path.
  const pdfStream = "BT /F1 18 Tf 72 720 Td (SolenOS PDF intake test) Tj ET";
  const pdfObjects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(pdfStream, "binary")} >>\nstream\n${pdfStream}\nendstream`,
  ];
  let pdfSource = "%PDF-1.4\n";
  const pdfOffsets = [];
  for (let index = 0; index < pdfObjects.length; index += 1) {
    pdfOffsets.push(Buffer.byteLength(pdfSource, "binary"));
    pdfSource += `${index + 1} 0 obj\n${pdfObjects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdfSource, "binary");
  pdfSource += `xref\n0 ${pdfObjects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of pdfOffsets) pdfSource += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdfSource += `trailer\n<< /Size ${pdfObjects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  const pdfBytes = Buffer.from(pdfSource, "binary");

  // Granted-camera path: capture multiple pages, remove one, and replace it
  // with a selected image before saving the originals.
  await mobilePage.getByRole("button", { name: "Scan pages", exact: true }).click();
  await mobilePage.waitForFunction(() => {
    const video = document.querySelector('video[aria-label="Live document camera preview"]');
    return video instanceof HTMLVideoElement && video.videoWidth > 0 && video.videoHeight > 0;
  }, null, { timeout: 20_000 });
  await mobilePage.getByRole("button", { name: "Take photo", exact: true }).click();
  await mobilePage.getByText("1 page(s) captured", { exact: true }).waitFor({ timeout: 10_000 });
  await mobilePage.getByRole("button", { name: "Take photo", exact: true }).click();
  await mobilePage.getByText("2 page(s) captured", { exact: true }).waitFor({ timeout: 10_000 });
  await mobilePage.getByRole("button", { name: "Review 2 page(s)", exact: true }).click();
  await mobilePage.getByRole("heading", { name: "Save your files", exact: true }).waitFor();
  await mobilePage.getByText(/2 files are ready to save/).waitFor({ timeout: 10_000 });
  const reviewCards = mobilePage.locator('[aria-label="Save original documents"] article');
  const capturedPageNames = (await reviewCards.locator("strong").allTextContents()).map((name) => name.trim());
  assert.equal(capturedPageNames.length, 2, "the scanner must retain both captured page files for review");
  await reviewCards.first().getByRole("button", { name: "Remove", exact: true }).click();
  await mobilePage.getByText(/1 file is ready to save/).waitFor({ timeout: 10_000 });

  const [replacementChooser] = await Promise.all([
    mobilePage.waitForEvent("filechooser"),
    mobilePage.getByRole("button", { name: "Upload files", exact: true }).click(),
  ]);
  await replacementChooser.setFiles({
    name: "replacement-scan-page.png",
    mimeType: "image/png",
    buffer: replacementPng,
  });
  await mobilePage.getByText(/2 files are ready to save/).waitFor({ timeout: 10_000 });
  await mobilePage.getByRole("button", { name: "Save files", exact: true }).click();
  await mobilePage.getByText(/SolenOS saved 2 original files/).waitFor({ timeout: 30_000 });

  const savedScanListing = await request(`/api/v1/evidence/${encodeURIComponent(identity.personId)}`, { token: identity.token });
  assert.equal(savedScanListing.status, 200, JSON.stringify(savedScanListing.payload));
  const scanFilenames = savedScanListing.payload.map((item) => {
    let metadata = item.extra_metadata;
    if (typeof metadata === "string") { try { metadata = JSON.parse(metadata); } catch { metadata = {}; } }
    return metadata?.filename;
  });
  assert.ok(scanFilenames.includes(capturedPageNames[1]), "the retained scan page must be persisted");
  assert.ok(scanFilenames.includes("replacement-scan-page.png"), "the replacement image must be persisted");
  assert.ok(!scanFilenames.includes(capturedPageNames[0]), "the removed scan page must not be uploaded");

  // PDF upload and persistence after a mobile-page refresh.
  const pdfFilename = `synthetic-mobile-care-plan-${randomUUID()}.pdf`;
  const [pdfFileChooser] = await Promise.all([
    mobilePage.waitForEvent("filechooser"),
    mobilePage.getByRole("button", { name: "Upload files", exact: true }).click(),
  ]);
  await pdfFileChooser.setFiles({ name: pdfFilename, mimeType: "application/pdf", buffer: pdfBytes });
  await mobilePage.getByText(/1 file is ready to save/).waitFor({ timeout: 20_000 });
  await mobilePage.getByRole("heading", { name: "Save your files", exact: true }).waitFor();
  await mobilePage.getByRole("button", { name: "Save files", exact: true }).click();
  await mobilePage.getByText(/SolenOS saved 1 original file/).waitFor({ timeout: 30_000 });
  const pdfListing = await request(`/api/v1/evidence/${encodeURIComponent(identity.personId)}`, { token: identity.token });
  assert.equal(pdfListing.status, 200, JSON.stringify(pdfListing.payload));
  const savedPdf = pdfListing.payload.find((item) => {
    let metadata = item.extra_metadata;
    if (typeof metadata === "string") { try { metadata = JSON.parse(metadata); } catch { metadata = {}; } }
    return metadata?.filename === pdfFilename;
  });
  assert.ok(savedPdf?.id, "the original PDF must be persisted by the real backend");
  await mobilePage.reload();
  await mobilePage.getByRole("heading", { name: "Saved documents and photos", exact: true }).waitFor({ timeout: 20_000 });
  const savedPdfFilename = mobilePage.getByText(pdfFilename, { exact: true }).first();
  // The heading renders before the evidence request completes; wait for the
  // persisted document row rather than asserting against an empty loading state.
  await savedPdfFilename.waitFor({ state: "visible", timeout: 20_000 });

  // Denied-camera path: the browser must show a recoverable permission error.
  const deniedDocuments = await createBrowserPage(
    session,
    "/workspace/documents",
    { width: 390, height: 844 },
    { permissions: [] },
  );
  const deniedPage = deniedDocuments.page;
  await deniedPage.getByRole("heading", { name: "Saved documents and photos", exact: true }).waitFor({ timeout: 20_000 });
  // Simulate the browser's getUserMedia denial at the API boundary. CDP
  // permission descriptors vary across Chromium versions and can silently
  // leave the browser prompt in its default state, making this regression
  // nondeterministic. The application still exercises its real denial handler.
  await deniedPage.evaluate(() => {
    if (!navigator.mediaDevices) {
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {},
      });
    }
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: () => Promise.reject(new DOMException("Permission denied", "NotAllowedError")),
    });
  });
  await deniedPage.getByRole("button", { name: "Scan pages", exact: true }).click();
  const deniedCameraAlert = deniedPage.getByRole("alert").filter({ hasText: /camera|permission/i }).first();
  await deniedCameraAlert.waitFor({ timeout: 20_000 });
  assert.match(await deniedCameraAlert.innerText(), /camera|permission|upload/i);
  await deniedDocuments.context.close();

  // Exercise the dedicated rear-camera file input independently from the
  // live getUserMedia page scanner above. This is the path used by mobile
  // browsers that open the device camera from an input capture control.
  // Use the caregiver-facing action so the active care-record selection
  // scope is established before the browser opens the native camera picker.
  const [snapFileChooser] = await Promise.all([
    mobilePage.waitForEvent("filechooser"),
    mobilePage.getByRole("button", { name: "Snap a photo", exact: true }).click(),
  ]);
  await snapFileChooser.setFiles({
    name: "snap-camera-capture.png",
    mimeType: "image/png",
    buffer: unreadablePng,
  });
  await mobilePage.getByRole("heading", { name: "Save your files", exact: true }).waitFor();
  await mobilePage.getByRole("button", { name: "Discard selected files", exact: true }).click();

  const unreadableUploadForm = new FormData();
  unreadableUploadForm.append("person_id", identity.personId);
  unreadableUploadForm.append("caregiver_id", identity.caregiverId);
  unreadableUploadForm.append("evidence_type", "document");
  unreadableUploadForm.append("capture_method", "scan");
  unreadableUploadForm.append("capture_page_number", "1");
  unreadableUploadForm.append("file", new Blob([unreadablePng], { type: "image/png" }), "unreadable-page.png");
  const unreadableUpload = await request("/api/v1/upload", { token: identity.token, method: "POST", form: unreadableUploadForm });
  assert.equal(unreadableUpload.status, 201, JSON.stringify(unreadableUpload.payload));
  const unreadableEvidenceId = unreadableUpload.payload.evidence_id;
  const unreadableExtraction = await request("/api/v1/documents/" + unreadableEvidenceId + "/extract", { token: identity.token, method: "POST", body: {} });
  assert.equal(unreadableExtraction.status, 201, JSON.stringify(unreadableExtraction.payload));
  assert.deepEqual(unreadableExtraction.payload.unreadable_page_numbers, [1]);

  await mobilePage.reload();
  await mobilePage.getByRole("button", { name: "Scan these pages again", exact: true }).waitFor({ timeout: 20_000 });
  await mobilePage.getByRole("button", { name: "Scan these pages again", exact: true }).click();
  await mobilePage.getByText(/Take clearer copies of pages 1 from unreadable-page\.png/).waitFor({ timeout: 10_000 });
  await mobilePage.waitForFunction(() => {
    const video = document.querySelector('video[aria-label="Live document camera preview"]');
    return video instanceof HTMLVideoElement && video.videoWidth > 0 && video.videoHeight > 0;
  }, null, { timeout: 20_000 });
  await mobilePage.getByRole("button", { name: "Take photo", exact: true }).click();
  await mobilePage.getByText(/1 page\(s\) captured for page 1/).waitFor({ timeout: 10_000 });
  await mobilePage.getByRole("button", { name: "Review 1 page(s)", exact: true }).click();
  await mobilePage.getByRole("heading", { name: "Save your files", exact: true }).waitFor();
  await mobilePage.getByRole("button", { name: "Save files", exact: true }).click();
  await mobilePage.getByText(/SolenOS saved 1 original file/).waitFor({ timeout: 30_000 });
  await mobilePage.getByText(/Clearer copy of page 1 from unreadable-page\.png/).waitFor({ timeout: 20_000 });

  const recoveredEvidence = await request("/api/v1/evidence/" + encodeURIComponent(identity.personId), { token: identity.token });
  assert.equal(recoveredEvidence.status, 200, JSON.stringify(recoveredEvidence.payload));
  const recoveredCopy = recoveredEvidence.payload.find((item) => {
    let metadata = item.extra_metadata;
    if (typeof metadata === "string") { try { metadata = JSON.parse(metadata); } catch { metadata = {}; } }
    return metadata?.capture?.source_evidence_id === unreadableEvidenceId;
  });
  assert.ok(recoveredCopy, "the clearer page copy must be linked to its original document in persisted metadata");
  let recoveredMetadata = recoveredCopy.extra_metadata;
  if (typeof recoveredMetadata === "string") recoveredMetadata = JSON.parse(recoveredMetadata);
  assert.equal(recoveredMetadata.capture.source_page_number, 1);
  const originalDelete = await request("/api/v1/upload/" + unreadableEvidenceId, { token: identity.token, method: "DELETE" });
  assert.equal(originalDelete.status, 409, JSON.stringify(originalDelete.payload));
  assert.match(originalDelete.payload.detail, /source for clearer page copies/);

  await mobileDocuments.context.close();
});

// 4. Document upload: original bytes -> server extraction -> persisted extraction read.
let documentId;
await record("04 scanned document upload, original bytes, page tracking, idempotent retry and extraction", async () => {
  const documentLines = [
    "Caregiver observation: Mary ate half of her breakfast today.",
    "Caregiver observation: Mary woke twice overnight.",
    "Caregiver observation: Mary walked to the kitchen using her walking frame.",
    "Discharge instruction: Follow-up appointment requested in two weeks.",
    "The caregiver reports that Mary had no fever today.",
  ];
  const scanPage = await browser.newPage({
    viewport: { width: 1200, height: 1600 },
    deviceScaleFactor: 2,
  });
  const scanParagraphs = documentLines.map((line) =>
    `<p style="font-size:30px;line-height:1.55;margin:0 0 30px">${line}</p>`
  ).join("");
  await scanPage.setContent(`<!doctype html><html><body style="margin:0;background:#eee;font-family:Arial,sans-serif;color:#111"><article style="box-sizing:border-box;width:960px;min-height:1350px;margin:40px auto;padding:76px;background:#fff"><h1 style="font-size:42px;margin:0 0 42px">Discharge Summary</h1>${scanParagraphs}</article></body></html>`);
  const documentBytes = await scanPage.locator("article").screenshot({ type: "png" });
  await scanPage.close();

  const uploadRetryKey = `document-retry-${randomUUID()}`;
  const form = new FormData();
  form.append("person_id", identity.personId);
  form.append("caregiver_id", identity.caregiverId);
  form.append("evidence_type", "document");
  form.append("ingestion_key", uploadRetryKey);
  form.append("file", new Blob([documentBytes], { type: "image/png" }), "journey-discharge-note-scan.png");
  const uploaded = await request("/api/v1/upload", { token: identity.token, method: "POST", form });
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.payload));
  documentId = uploaded.payload.evidence_id;
  assert.equal(uploaded.payload.persisted, true);

  const originalBinaryResponse = await fetch(new URL(`/api/v1/upload/${documentId}`, backend), {
    headers: { authorization: `Bearer ${identity.token}` },
  });
  assert.equal(originalBinaryResponse.status, 200);
  const originalBinary = Buffer.from(await originalBinaryResponse.arrayBuffer());
  assert.ok(originalBinary.equals(documentBytes), "the exact original scanned image bytes must remain retrievable");

  const retryForm = new FormData();
  retryForm.append("person_id", identity.personId);
  retryForm.append("caregiver_id", identity.caregiverId);
  retryForm.append("evidence_type", "document");
  retryForm.append("ingestion_key", uploadRetryKey);
  retryForm.append("file", new Blob([documentBytes], { type: "image/png" }), "journey-discharge-note-scan.png");
  const replay = await request("/api/v1/upload", { token: identity.token, method: "POST", form: retryForm });
  assert.equal(replay.status, 201, JSON.stringify(replay.payload));
  assert.equal(replay.payload.evidence_id, documentId, "a lost upload response must not create a second evidence record");
  assert.equal(replay.payload.idempotent_replay, true);

  const extracted = await request(`/api/v1/documents/${documentId}/extract`, { token: identity.token, method: "POST", body: {} });
  assert.equal(extracted.status, 201, JSON.stringify(extracted.payload));
  const reviewed = await request(`/api/v1/documents/analyses/${extracted.payload.analysis_id}`, { token: identity.token });
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.payload));
  assert.match(String(reviewed.payload.extracted_text), /follow.?up appointment/i);
  const processing = await request("/api/v1/documents/status?limit=20", { token: identity.token });
  assert.equal(processing.status, 200, JSON.stringify(processing.payload));
  const processedScan = processing.payload.items.find((item) => item.evidence_id === documentId);
  assert.ok(processedScan, "the uploaded scan must appear in the saved-document list");
  assert.equal(processedScan.page_count, 1, "the scan must retain its one-page source count");
  assert.ok(processedScan.processed_page_numbers.includes(1), "page one must be recorded as processed");
  const intelligence = await request("/api/v1/documents/" + documentId + "/intelligence", { token: identity.token, method: "POST", body: {} });
  const beforeAcceptance = await request("/api/v1/care-continuity/current-care?limit_per_source=50", { token: identity.token });
  assert.equal(beforeAcceptance.status, 200, JSON.stringify(beforeAcceptance.payload));

  if (intelligence.status === 201) {
    assert.ok(intelligence.payload.observations.length > 0, "A successful document review must contain source-grounded candidates");
    assert.equal(intelligence.payload.written_to_lcr, false);
    assert.ok(!beforeAcceptance.payload.items.some((item) => JSON.stringify(item).includes(documentId)), "unreviewed document candidate appeared in the LCR");
    const candidate = intelligence.payload.observations[0];
    const accepted = await request("/api/v1/documents/intelligence/" + intelligence.payload.analysis_id + "/review", {
      token: identity.token,
      method: "POST",
      body: {
        candidate_index: typeof candidate.candidate_index === "number" ? candidate.candidate_index : 0,
        decision: "accept",
        understanding_confirmed: true,
        expected_source_quote: candidate.source_quote ?? "",
        expected_subject: candidate.subject ?? "",
        expected_observation: candidate.observation ?? "",
        expected_candidate_id: candidate.canonical_candidate?.candidate_id,
        expected_review_status: candidate.review_status ?? "pending_review",
      },
    });
    assert.equal(accepted.status, 200, JSON.stringify(accepted.payload));
    assert.equal(accepted.payload.written_to_lcr, true);
  } else {
    const unavailableDetail = intelligence.payload?.detail;
    const modelUnavailable = intelligence.status === 503 && (
      unavailableDetail?.code === "runtime_unreachable" ||
      (typeof unavailableDetail === "string" &&
        /local Qwen is unavailable|AI assistance is unavailable|couldn.t complete that request/i.test(unavailableDetail))
    );
    assert.equal(
      process.env.SOLENOS_REQUIRE_LIVE_QWEN === "1" ? false : modelUnavailable,
      true,
      `Document intelligence may be unavailable only when live Qwen is not required: ${JSON.stringify(intelligence.payload)}`,
    );
    assert.ok(
      !beforeAcceptance.payload.items.some((item) => JSON.stringify(item).includes(documentId)),
      "An unavailable or unreviewed document interpretation must never be written to the Care Record",
    );
    process.stdout.write("SKIP document interpretation acceptance: inference runtime unavailable; original upload and extracted text remain persisted\\n");
  }
  const duplicateForm = new FormData();
  duplicateForm.append("person_id", identity.personId);
  duplicateForm.append("caregiver_id", identity.caregiverId);
  duplicateForm.append("evidence_type", "document");
  duplicateForm.append("file", new Blob([documentBytes], { type: "image/png" }), "journey-discharge-note-scan-copy.png");
  const duplicate = await request("/api/v1/upload", { token: identity.token, method: "POST", form: duplicateForm });
  assert.equal(duplicate.status, 201, JSON.stringify(duplicate.payload));
  assert.equal(duplicate.payload.duplicate_detected, true);
  assert.equal(duplicate.payload.duplicate_of_evidence_id, documentId);

  const revisedScanPage = await browser.newPage({ viewport: { width: 1200, height: 1600 }, deviceScaleFactor: 2 });
  await revisedScanPage.setContent('<!doctype html><html><body style="margin:0;background:#eee;font-family:Arial,sans-serif;color:#111"><article style="box-sizing:border-box;width:960px;min-height:1350px;margin:40px auto;padding:76px;background:#fff"><h1>Revised Discharge Summary</h1><p>Updated follow-up instruction.</p></article></body></html>');
  const revisedDocumentBytes = await revisedScanPage.locator("article").screenshot({ type: "png" });
  await revisedScanPage.close();

  const possibleVersionForm = new FormData();
  possibleVersionForm.append("person_id", identity.personId);
  possibleVersionForm.append("caregiver_id", identity.caregiverId);
  possibleVersionForm.append("evidence_type", "document");
  possibleVersionForm.append("file", new Blob([revisedDocumentBytes], { type: "image/png" }), "journey-discharge-note-scan.png");
  const possibleVersion = await request("/api/v1/upload", { token: identity.token, method: "POST", form: possibleVersionForm });
  assert.equal(possibleVersion.status, 201, JSON.stringify(possibleVersion.payload));
  assert.equal(possibleVersion.payload.duplicate_detected, false);
  assert.equal(
    possibleVersion.payload.possible_version_of_evidence_id,
    documentId,
    "a retained duplicate copy must not replace the canonical original as the version predecessor",
  );

  const documentsLibrary = await createBrowserPage(session, "/workspace/documents", { width: 390, height: 844 });
  await documentsLibrary.page.getByText(/This is the same file as/).waitFor({ timeout: 20_000 });
  await documentsLibrary.page.getByText(/Possible newer or corrected copy of/).waitFor({ timeout: 20_000 });
  const historyReturn = "/workspace/timeline?filter=documents&q=discharge";
  await documentsLibrary.page.goto(new URL(`/workspace/documents?evidenceId=${encodeURIComponent(documentId)}&returnTo=${encodeURIComponent(historyReturn)}`, frontend).toString(), { waitUntil: "domcontentloaded" });
  const sourcePreview = documentsLibrary.page.getByRole("dialog", { name: "journey-discharge-note-scan.png", exact: true });
  await sourcePreview.waitFor({ state: "visible", timeout: 20_000 });
  const downloadOriginal = sourcePreview.getByRole("button", { name: "Download original document", exact: true });
  await downloadOriginal.waitFor({ state: "visible", timeout: 10_000 });
  await sourcePreview.locator('img[alt="journey-discharge-note-scan.png"]').waitFor({ state: "visible", timeout: 15_000 });
  assert.equal(await downloadOriginal.isEnabled(), true, "the original file must be retrievable before the preview is treated as complete");
  assert.equal(await documentsLibrary.page.getByRole("link", { name: "Back to Care history", exact: true }).getAttribute("href"), historyReturn,
    "opening an original document from Care history preserves the exact filtered return destination");
  await sourcePreview.getByRole("button", { name: "Close document preview", exact: true }).click();
  await documentsLibrary.context.close();
});

// 5. LCR: current projection must contain persisted, explicitly sourced evidence.
await record("05 Living Care Record projection and evidence", async () => {
  const lcr = await request("/api/v1/care-continuity/current-care?limit_per_source=50", { token: identity.token });
  assert.equal(lcr.status, 200, JSON.stringify(lcr.payload));
  assert.ok(Array.isArray(lcr.payload.items), "LCR response must expose persisted items");
  assert.ok(lcr.payload.items.some((item) =>
    JSON.stringify(item).includes(evidenceId) || JSON.stringify(item).includes(documentId)
  ), "LCR projection omitted the newly persisted evidence lineage");
  const empty = await request("/api/v1/care-continuity/current-care?limit_per_source=1&query=definitely-no-match-journey", { token: identity.token });
  assert.equal(empty.status, 200);
  const invalid = await request("/api/v1/care-continuity/current-care?limit_per_source=0", { token: identity.token });
  assert.equal(invalid.status, 422);
});

// 6. Companion: must return model-generated output grounded in this care record.
await record("Daily Care saves and retrieves original reports without relying on live AI", async () => {
  const daily = await createBrowserPage(session, "/workspace/daily-care");
  const saveFreeTextUpdate = async (text, afterSaved, reporter = { kind: "unsure", label: "" }) => {
    console.log(`Daily Care Scenario 01: opening capture for: ${text}`);
    const happenedButton = daily.page.getByRole("button", { name: /^Describe an update/ });
    await happenedButton.waitFor({ state: "visible", timeout: 15_000 });
    await happenedButton.click();
    const originalWords = daily.page.locator("#natural-daily-update-report");
    await originalWords.waitFor({ state: "visible", timeout: 15_000 });
    await originalWords.fill(text);
    await daily.page.locator("#natural-daily-update-reporter").selectOption(reporter.kind);
    if (reporter.label) {
      await daily.page.getByLabel("Reporter name or description (optional)").fill(reporter.label);
    }
    const saveStartedAt = Date.now();
    const saveResponsePromise = daily.page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/api/v1/daily-care/entries")
      && response.request().method() === "POST"
    );
    await daily.page.getByRole("button", { name: "Save update", exact: true }).click();
    const saveResponse = await saveResponsePromise;
    const savePayload = await saveResponse.json();
    assert.equal(saveResponse.status(), 200, JSON.stringify(savePayload));
    assert.equal(savePayload.success, true, JSON.stringify(savePayload));
    const submittedCapture = saveResponse.request().postDataJSON();
    assert.equal(submittedCapture.reporter_kind, reporter.kind);
    assert.equal(submittedCapture.reporter_label, reporter.label || null);
    if (reporter.kind === "family_member") {
      const currentCare = await request("/api/v1/care-continuity/current-care?limit_per_source=50", { token: identity.token });
      assert.equal(currentCare.status, 200, JSON.stringify(currentCare.payload));
      const savedItem = currentCare.payload.items.find((item) => item.id === savePayload.id);
      assert.ok(savedItem, "the saved Daily Care event must appear in the current-care projection");
      assert.equal(savedItem.reported_by_label, reporter.label);
      assert.equal(savedItem.reported_by_caregiver_id, null,
        "a named family member must not be mapped to the authenticated recorder's caregiver identity");
      assert.equal(savedItem.recorded_by_caregiver_id, identity.caregiverId,
        "the authenticated caregiver remains recorded as the person who saved the entry");
    }
    assert.ok(Date.now() - saveStartedAt < 10_000,
      "the caregiver save must return before background Qwen extraction completes");
    assert.equal(savePayload.qwen_extraction_status, "queued");
    assert.ok(typeof savePayload.qwen_job_id === "string" && savePayload.qwen_job_id);
    await daily.page.getByRole("status").filter({ hasText: "Your original update was saved to your Care Record." }).waitFor({ timeout: 10_000 });
    if (afterSaved) await afterSaved();
    await daily.page.getByRole("button", { name: "Back to choices", exact: true }).click();
    await originalWords.waitFor({ state: "detached", timeout: 15_000 });
    console.log(`Daily Care Scenario 01: saved source report: ${text}`);
    return { eventId: savePayload.id, jobId: savePayload.qwen_job_id };
  };
  const seededMedication = await request("/api/v1/care-continuity/medications", {
    token: identity.token,
    method: "POST",
    body: {
      name: "Metformin",
      dose: "500 mg",
      note: "Existing reviewed medication record for Daily Care Scenario 01.",
      review_after_days: 30,
    },
  });
  assert.equal(seededMedication.status, 201, JSON.stringify(seededMedication.payload));
  const reviewedMedication = await request(
    `/api/v1/care-continuity/medications/${seededMedication.payload.medication_id}/review`,
    { token: identity.token, method: "POST", body: {} },
  );
  assert.equal(reviewedMedication.status, 200, JSON.stringify(reviewedMedication.payload));
  const medicationBefore = await request("/api/v1/care-continuity/medications", { token: identity.token });
  assert.equal(medicationBefore.status, 200, JSON.stringify(medicationBefore.payload));
  const existingMedication = medicationBefore.payload.medications.find((item) =>
    item.medication_id === seededMedication.payload.medication_id
  );
  assert.ok(existingMedication, "Scenario 01 must start with an established reviewed medication record");
  assert.equal(existingMedication.dose, "500 mg");

  const appointmentFollowUp = await request("/api/v1/open-loops", {
    token: identity.token,
    method: "POST",
    body: {
      loop_type: "follow_up",
      title: "Contact the clinic about the appointment",
      description: "The clinic has not confirmed the appointment yet. Contact the clinic to confirm it.",
      uncertainty: "unknown",
      source_type: "caregiver_report",
      owner_role: "Caregiver",
      owner_label: "Daughter",
      missing_information: ["Appointment confirmation"],
    },
  });
  assert.equal(appointmentFollowUp.status, 201, JSON.stringify(appointmentFollowUp.payload));
  const appointmentFollowUpId = appointmentFollowUp.payload.id;

  const openLoopsBefore = await request("/api/v1/open-loops?limit=100&offset=0", { token: identity.token });
  assert.equal(openLoopsBefore.status, 200, JSON.stringify(openLoopsBefore.payload));
  const openLoopIdsBefore = (openLoopsBefore.payload.items || []).map((item) => item.id).sort();
  assert.ok(openLoopIdsBefore.includes(appointmentFollowUpId), "the pre-existing clinic follow-up must be in the record before the day begins");
  const dailyCaptureJobs = [];
  for (const [index, report] of scenarioReports.entries()) {
    const saved = await saveFreeTextUpdate(
      report,
      index === 2 ? async () => {
        await daily.page.getByText(/The existing reviewed medication record lists: Metformin — 500 mg/i).waitFor({ timeout: 15_000 });
      } : undefined,
      index === 0 ? { kind: "family_member", label: "Sister" } : { kind: "unsure", label: "" },
    );
    dailyCaptureJobs.push({ ...saved, sourceReport: report });
  }

  if (requireLiveQwen) {
    // In the live-Qwen browser run, wait for every saved update to complete its
    // real extraction and reconciliation path. The model output remains a
    // reviewable candidate; it must not become an accepted care assertion.
    for (const { jobId, sourceReport } of dailyCaptureJobs) {
      const deadline = Date.now() + 12 * 60 * 1000;
      let completed = null;
      while (Date.now() < deadline) {
        const status = await request(`/api/v1/assistant/jobs/${jobId}`, { token: identity.token });
        assert.equal(status.status, 200, JSON.stringify(status.payload));
        assert.ok(!["failed", "cancelled"].includes(status.payload.status),
          `Live Qwen Daily Care extraction failed: ${JSON.stringify(status.payload)}`);
        if (status.payload.status === "completed") {
          completed = status.payload;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 2_000));
      }
      assert.ok(completed, `Live Qwen Daily Care job did not complete: ${jobId}`);
      assert.equal(completed.review_required, true, JSON.stringify(completed));
      assert.equal(completed.written_to_lcr, false, JSON.stringify(completed));
      assert.equal(completed.output_id, null, "Daily Care extraction must remain a reviewable analysis, not an auto-approved Qwen output");
      const capture = completed.daily_capture || {};
      assert.equal(capture.projection_status, "verified", JSON.stringify(completed));
      assert.equal(capture.reconciliation_status, "completed", JSON.stringify(completed));
      assert.ok(Number(capture.source_grounded_observations_projected || 0) >= 1, JSON.stringify(completed));
      assert.ok(capture.analysis_id, JSON.stringify(completed));
      const analysis = await request(`/api/v1/capture/analyses/${capture.analysis_id}`, { token: identity.token });
      assert.equal(analysis.status, 200, JSON.stringify(analysis.payload));
      assert.equal(analysis.payload.review_required, true, JSON.stringify(analysis.payload));
      assert.equal(analysis.payload.written_to_lcr, false, JSON.stringify(analysis.payload));
      const candidates = analysis.payload.candidates?.observations || [];
      assert.ok(candidates.length > 0, JSON.stringify(analysis.payload));
      assert.ok(candidates.some(candidate =>
        typeof candidate.source_quote === "string" &&
        sourceReport.includes(candidate.source_quote)
      ), "Live Qwen Daily Care candidates must retain exact wording from a saved caregiver report");
    }
  } else {
    // No-model CI must complete deterministic source reconciliation without
    // pretending that Qwen ran or that a model answer was approved.
    for (const { jobId, sourceReport } of dailyCaptureJobs) {
      const deadline = Date.now() + 90_000;
      let completed = null;
      while (Date.now() < deadline) {
        const status = await request(`/api/v1/assistant/jobs/${jobId}`, { token: identity.token });
        assert.equal(status.status, 200, JSON.stringify(status.payload));
        assert.ok(!["failed", "cancelled"].includes(status.payload.status),
          `Deterministic Daily Care reconciliation failed: ${JSON.stringify(status.payload)}`);
        if (status.payload.status === "completed") {
          completed = status.payload;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 1_000));
      }
      assert.ok(completed, `Deterministic Daily Care reconciliation did not complete: ${jobId}`);
      assert.equal(completed.output_id, null, "the no-model run must not invent a generated answer");
      assert.equal(completed.review_required, false, "no model-generated candidate should be represented as reviewed");
      assert.equal(completed.written_to_lcr, false, "model output must never be written into the Care Record");
      const capture = completed.daily_capture || {};
      assert.equal(capture.extraction_status, "not_applicable", JSON.stringify(completed));
      assert.equal(capture.reconciliation_status, "completed", JSON.stringify(completed));
      assert.equal(capture.projection_status, "verified", JSON.stringify(completed));
      assert.equal(
        Number(capture.source_grounded_observations_projected || 0),
        0,
        "no-model mode must not manufacture derived observations from a free-text report",
      );
      assert.ok(capture.analysis_id, JSON.stringify(completed));
      const analysis = await request(`/api/v1/capture/analyses/${capture.analysis_id}`, { token: identity.token });
      assert.equal(analysis.status, 200, JSON.stringify(analysis.payload));
      assert.equal(analysis.payload.execution_status.extraction, "not_applicable", JSON.stringify(analysis.payload));
      assert.equal(analysis.payload.execution_status.review, "not_required", JSON.stringify(analysis.payload));
      assert.equal(analysis.payload.written_to_lcr, false, JSON.stringify(analysis.payload));
      const candidates = analysis.payload.candidates?.observations || [];
      assert.equal(candidates.length, 0, "no-model mode must not invent model-derived candidate observations");
    }
  }

  const dailyHistory = await request(`/api/v1/events/${identity.personId}`, { token: identity.token });
  assert.equal(dailyHistory.status, 200);
  const scenarioEvents = dailyHistory.payload.filter((row) =>
    scenarioReports.some((report) => JSON.stringify(row).includes(report))
  );
  assert.equal(scenarioEvents.length, 4, "all four original caregiver reports must remain independently retrievable");
  assert.equal(new Set(scenarioEvents.map((row) => row.id)).size, 4, "each report must have its own persisted event");
  assert.ok(scenarioEvents.every((row) => Array.isArray(row.evidence_ids) && row.evidence_ids.length === 1));
  console.log("DAILY_CARE_EVENT_TIMESTAMPS", JSON.stringify(scenarioEvents.map(row => ({
    id: row.id, event_type: row.event_type, occurred_at: row.occurred_at, recorded_at: row.recorded_at,
  }))));
  dailyScenarioEventIdsByReport = Object.fromEntries(scenarioReports.map((report) => {
    const event = scenarioEvents.find((row) => JSON.stringify(row).includes(report));
    assert.ok(event, `missing persisted event for source report: ${report}`);
    return [report, event.id];
  }));
  dailyScenarioEvidenceIdsByReport = Object.fromEntries(scenarioReports.map((report) => {
    const event = scenarioEvents.find((row) => JSON.stringify(row).includes(report));
    return [report, event.evidence_ids[0]];
  }));

  const dailyEvidence = await request(`/api/v1/evidence/${identity.personId}`, { token: identity.token });
  assert.equal(dailyEvidence.status, 200);
  for (const reportEvent of scenarioEvents) {
    const source = dailyEvidence.payload.find((item) => item.id === reportEvent.evidence_ids[0]);
    assert.ok(source, "each natural-language update must have a retrievable source evidence record");
    assert.ok(JSON.stringify(source).includes(scenarioReports.find((report) => JSON.stringify(reportEvent).includes(report))));
  }

  const dailyLcr = await request("/api/v1/care-continuity/current-care?limit_per_source=50", { token: identity.token });
  assert.equal(dailyLcr.status, 200, JSON.stringify(dailyLcr.payload));
  const medicationAfter = await request("/api/v1/care-continuity/medications", { token: identity.token });
  assert.equal(medicationAfter.status, 200, JSON.stringify(medicationAfter.payload));
  const unchangedMedication = medicationAfter.payload.medications.find((item) =>
    item.medication_id === seededMedication.payload.medication_id
  );
  assert.ok(unchangedMedication, "uncertain medication update must not remove the existing reviewed medication");
  assert.equal(unchangedMedication.name, existingMedication.name);
  assert.equal(unchangedMedication.dose, existingMedication.dose, "uncertain dose must not overwrite the existing reviewed dose");
  const lcrRowsByEvent = new Map();
  for (const reportEvent of scenarioEvents) {
    const lcrRow = dailyLcr.payload.items.find((item) => item.id === reportEvent.id);
    assert.ok(lcrRow, "each saved report must be available through the existing LCR projection");
    assert.deepEqual(lcrRow.evidence_ids, reportEvent.evidence_ids);
    assert.equal(lcrRow.source_type, "caregiver_report");
    lcrRowsByEvent.set(reportEvent.id, lcrRow);
  }

  // With AI inference disabled, the original caregiver reports remain the
  // source of truth. No unreviewed derived observations may appear.
  const projectedObservations = scenarioEvents.flatMap((event) =>
    lcrRowsByEvent.get(event.id)?.derived_observations || []
  );
  assert.equal(projectedObservations.length, 0,
    "without a live inference runtime, no derived observations may be invented or projected");

  const openLoopsAfter = await request("/api/v1/open-loops?limit=100&offset=0", { token: identity.token });
  assert.equal(openLoopsAfter.status, 200, JSON.stringify(openLoopsAfter.payload));
  assert.deepEqual(
    (openLoopsAfter.payload.items || []).map((item) => item.id).sort(),
    openLoopIdsBefore,
    "natural-language observations and missing optional details must not manufacture follow-up tasks or duplicate existing ones",
  );
  const retainedAppointmentFollowUp = openLoopsAfter.payload.items.find((item) => item.id === appointmentFollowUpId);
  assert.ok(retainedAppointmentFollowUp, "the original clinic follow-up must remain retrievable");
  assert.equal(retainedAppointmentFollowUp.status, "open");

  const careHistory = await createBrowserPage(session, "/workspace/timeline");
  await careHistory.page.getByRole("heading", { name: "Care history", exact: true }).waitFor({ timeout: 20_000 });
  for (const report of scenarioReports) {
    await careHistory.page.locator("article.timeline-event").filter({ hasText: report }).first()
      .waitFor({ state: "visible", timeout: 20_000 });
  }

  const needsAttention = await createBrowserPage(session, "/workspace/open-loops");
  await needsAttention.page.locator(".followups-page h1").getByText("Things that still need attention", { exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
  await needsAttention.page.getByRole("heading", { name: "Contact the clinic about the appointment", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });

  await verifyMobile(careHistory.page);
  await verifyMobile(needsAttention.page);
  await careHistory.context.close();
  await needsAttention.context.close();


});

await record("Add an update stays usable without unrelated dashboard reads", async () => {
  const resilient = await createBrowserPage(firstVisitSession, "/workspace/daily-care", { width: 390, height: 844 }, { permissions: ["camera"] });
  const resilientIdentity = auth(firstVisitSession);
  const unavailable = (route) => route.fulfill({
    status: 503,
    contentType: "application/json",
    body: JSON.stringify({ detail: "Temporary secondary read failure for acceptance testing." }),
  });
  await resilient.page.route("**/api/v1/care-continuity/current-care*", unavailable);
  await resilient.page.route("**/api/v1/daily-care/intelligence/history*", unavailable);
  await resilient.page.route("**/api/v1/open-loops*", unavailable);
  await resilient.page.route("**/api/v1/notifications*", unavailable);
  await resilient.page.route("**/api/v1/documents/status*", unavailable);
  await resilient.page.reload({ waitUntil: "domcontentloaded" });

  const originalReport = `Add an update survives secondary service failures ${randomUUID()}`;
  await resilient.page.getByRole("button", { name: /^Describe an update/ }).click();
  const reportField = resilient.page.locator("#natural-daily-update-report");
  await reportField.waitFor({ state: "visible", timeout: 15_000 });
  await reportField.fill(originalReport);

  // The write is queued before network submission. Verify that an offline
  // attempt is never represented as a canonical care-record save.
  await resilient.context.setOffline(true);
  await resilient.page.getByRole("button", { name: "Save update", exact: true }).click();
  await resilient.page.getByRole("alert")
    .filter({ hasText: "saved on this device" })
    .waitFor({ timeout: 10_000 });
  const encryptedQueueRows = await resilient.page.evaluate(async () => {
    return await new Promise((resolve, reject) => {
      const open = indexedDB.open("solenos-durable-write-queue", 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const transaction = db.transaction("writes", "readonly");
        const request = transaction.objectStore("writes").getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      };
    });
  });
  assert.ok(Array.isArray(encryptedQueueRows) && encryptedQueueRows.length > 0,
    "offline capture must survive in IndexedDB until the backend confirms it");
  assert.equal(JSON.stringify(encryptedQueueRows).includes(originalReport), false,
    "caregiver text must be encrypted rather than stored as plaintext in IndexedDB");
  // Force one failed retry, then reload the application while the encrypted
  // IndexedDB record remains pending. The subsequent sync must use the same key.
  const abortFirstSync = (route) => route.abort("internetdisconnected");
  await resilient.page.route("**/api/v1/daily-care/entries", abortFirstSync);
  const failedSync = resilient.page.waitForEvent("requestfailed", (request) =>
    new URL(request.url()).pathname.endsWith("/api/v1/daily-care/entries")
    && request.method() === "POST"
  );
  await resilient.context.setOffline(false);
  await failedSync;
  // Keep normal page navigation online; the route below blocks only the
  // care-write POST so the saved queue can be observed after a full reload.
  await resilient.page.reload({ waitUntil: "domcontentloaded" });
  const queueAfterReload = await resilient.page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open("solenos-durable-write-queue", 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => resolve(open.result);
    });
    const currentPersonId = localStorage.getItem("solenos_backend_person_id");
    const currentCaregiverId = localStorage.getItem("solenos_backend_caregiver_id");
    // A queue item older than the former 30-day retention window must still
    // remain durable and syncable; age alone is never permission to delete it.
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("writes", "readwrite");
      const store = transaction.objectStore("writes");
      const request = store.getAll();
      request.onsuccess = () => {
        const stale = request.result.find((row) =>
          row.endpoint === "/daily-care/entries"
          && row.person_id === currentPersonId
          && row.caregiver_id === currentCaregiverId
        );
        if (stale) {
          stale.created_at = Date.now() - 31 * 24 * 60 * 60 * 1000;
          store.put(stale);
        }
      };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const transaction = db.transaction("writes", "readonly");
      const request = transaction.objectStore("writes").getAll();
      request.onsuccess = () => resolve(request.result.map((row) => ({
        endpoint: row.endpoint,
        status: row.status,
        attempts: row.attempts,
        next_retry_at: row.next_retry_at,
        created_at: row.created_at,
        person_id: row.person_id,
        caregiver_id: row.caregiver_id,
        matches_identity: row.person_id === currentPersonId && row.caregiver_id === currentCaregiverId,
      })));
      request.onerror = () => reject(request.error);
    });
    return { currentPersonId, currentCaregiverId, rows };
  });
  assert.ok(
    queueAfterReload.rows.some((row) => row.endpoint === "/daily-care/entries"),
    "the encrypted Daily Care write must remain in IndexedDB after a full page reload",
  );
  console.log("OFFLINE_QUEUE_AFTER_RELOAD", JSON.stringify(queueAfterReload));
  try {
    await resilient.page.getByRole("status")
      .filter({ hasText: "waiting to reach SolenOS" })
      .waitFor({ timeout: 15_000 });
  } catch (error) {
    const state = await resilient.page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open("solenos-durable-write-queue", 1);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => resolve(open.result);
      });
      const rows = await new Promise((resolve, reject) => {
        const transaction = db.transaction("writes", "readonly");
        const request = transaction.objectStore("writes").getAll();
        request.onsuccess = () => resolve(request.result.map((row) => ({
          id: row.id, endpoint: row.endpoint, status: row.status,
          attempts: row.attempts, next_retry_at: row.next_retry_at,
        })));
        request.onerror = () => reject(request.error);
      });
      return {
        online: navigator.onLine,
        currentPersonId: localStorage.getItem("solenos_backend_person_id"),
        currentCaregiverId: localStorage.getItem("solenos_backend_caregiver_id"),
        rows: rows.map((row) => ({
          ...row,
          created_at: row.created_at,
          person_id: row.person_id,
          caregiver_id: row.caregiver_id,
        })),
        visibleText: document.body.innerText.slice(-1800),
      };
    });
    console.log("OFFLINE_RELOAD_DIAGNOSTIC", JSON.stringify(state));
    throw error;
  }
  await resilient.page.unroute("**/api/v1/daily-care/entries", abortFirstSync);

  const syncResponsePromise = resilient.page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/v1/daily-care/entries")
    && response.request().method() === "POST"
  );
  // Trigger the component's real online-retry handler after removing the
  // one-shot network failure, rather than relying on a timer race.
  await resilient.page.evaluate(() => window.dispatchEvent(new Event("online")));
  const saveResponse = await syncResponsePromise;
  const savePayload = await saveResponse.json();
  assert.equal(saveResponse.status(), 200, JSON.stringify(savePayload));
  assert.equal(savePayload.success, true, JSON.stringify(savePayload));
  assert.ok(typeof savePayload.id === "string" && savePayload.id,
    "the sync receipt must contain the persisted event ID");
  await resilient.page.getByRole("status")
    .filter({ hasText: "A queued item has reached SolenOS." })
    .waitFor({ timeout: 15_000 });

  const persisted = await request(`/api/v1/events/${resilientIdentity.personId}`, { token: resilientIdentity.token });
  assert.equal(persisted.status, 200, JSON.stringify(persisted.payload));
  const matchingPersistedEvent = persisted.payload.find((event) => event.id === savePayload.id);
  assert.ok(
    matchingPersistedEvent && JSON.stringify(matchingPersistedEvent).includes(originalReport),
    `saved report must be retrievable despite secondary read failures; receipt=${JSON.stringify(savePayload)}; returned_count=${Array.isArray(persisted.payload) ? persisted.payload.length : "not-an-array"}; matching_event=${JSON.stringify(matchingPersistedEvent ?? null)}; returned_ids=${JSON.stringify(Array.isArray(persisted.payload) ? persisted.payload.map((event) => ({ id: event.id, event_type: event.event_type, title: event.title })) : persisted.payload)}`
  );
  assert.equal(resilient.observed.filter((item) => [
    "/api/v1/care-continuity/current-care",
    "/api/v1/daily-care/intelligence/history",
    "/api/v1/open-loops",
    "/api/v1/notifications",
    "/api/v1/documents/status",
  ].includes(item.path)).length, 0,
    "Add an update must not depend on Today, history, Follow-ups, Notifications or document-status reads");

  // The saved update remains visible in its capture mode. Return to the
  // explicit choice screen before starting a separate photo capture.
  await resilient.page.getByRole("button", { name: "Back to choices", exact: true }).click();

  // Original photo bytes use the same encrypted, identity-scoped queue.
  const tinyPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p0cAAAAASUVORK5CYII=",
    "base64",
  );
  await resilient.page.getByRole("button", { name: "Add a photo", exact: true }).click();
  await resilient.page.getByRole("button", { name: "Take a photo", exact: true }).click();
  const snapDialog = resilient.page.getByRole("dialog", { name: "Snap" });
  await snapDialog.waitFor({ timeout: 10_000 });
  await resilient.page.waitForFunction(() => {
    const button = document.querySelector(".entry-capture-snap button.workspace-primary");
    return button instanceof HTMLButtonElement && !button.disabled;
  }, null, { timeout: 15_000 });
  await snapDialog.getByRole("button", { name: "Capture", exact: true }).click();
  await resilient.page.getByRole("img", { name: "Preview of the selected care photo" }).waitFor({ timeout: 5_000 });
  await resilient.context.setOffline(true);
  await resilient.page.locator("#daily-care-photo-library").setInputFiles({
    name: "offline-care-photo.png",
    mimeType: "image/png",
    buffer: tinyPng,
  });
  await resilient.page.getByRole("button", { name: "Rotate right", exact: true }).click();
  assert.equal(
    await resilient.page.getByRole("img", { name: "Preview of the selected care photo" }).evaluate((image) => image.style.transform),
    "rotate(90deg)",
    "photo rotation must be visible before the original is uploaded",
  );
  assert.equal(
    await resilient.page.locator("#daily-care-photo-library").getAttribute("capture"),
    null,
    "gallery upload must remain separate from the live camera capture path",
  );
  await resilient.page.getByRole("img", { name: "Preview of the selected care photo" }).waitFor({ timeout: 5_000 });
  await resilient.page.getByRole("button", { name: "Save photograph", exact: true }).click();
  await resilient.page.getByRole("alert")
    .filter({ hasText: "photo is saved on this device" })
    .waitFor({ timeout: 10_000 });
  assert.doesNotMatch(
    await resilient.page.locator("body").innerText(),
    /photo saved to your care record/i,
    "a device-local photo must never be presented as a server-saved care-record event",
  );
  const photoQueueRows = await resilient.page.evaluate(async () => {
    return await new Promise((resolve, reject) => {
      const open = indexedDB.open("solenos-durable-write-queue", 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const transaction = open.result.transaction("writes", "readonly");
        const request = transaction.objectStore("writes").getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      };
    });
  });
  assert.ok(photoQueueRows.some((row) => row.endpoint === "/upload"),
    "the original photo must be queued before the upload request is acknowledged");
  assert.equal(JSON.stringify(photoQueueRows).includes("offline-care-photo.png"), false,
    "the photo filename and bytes must remain inside the encrypted queue payload");
  await resilient.page.waitForTimeout(1_200);
  const photoSyncResponsePromise = resilient.page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/v1/upload")
    && response.request().method() === "POST"
  );
  await resilient.context.setOffline(false);
  const photoSyncResponse = await photoSyncResponsePromise;
  const photoSyncPayload = await photoSyncResponse.json();
  assert.equal(photoSyncResponse.status(), 201, JSON.stringify(photoSyncPayload));
  assert.equal(photoSyncPayload.persisted, true, JSON.stringify(photoSyncPayload));
  assert.ok(typeof photoSyncPayload.evidence_id === "string" && photoSyncPayload.evidence_id);
  await resilient.page.getByRole("status")
    .filter({ hasText: "Photo uploaded and saved as evidence." })
    .waitFor({ timeout: 15_000 });
  const retrievedPhoto = await request(
    `/api/v1/upload/${photoSyncPayload.evidence_id}`,
    { token: resilientIdentity.token },
  );
  assert.equal(retrievedPhoto.status, 200, JSON.stringify(retrievedPhoto.payload));
  assert.ok(typeof retrievedPhoto.payload === "string" && retrievedPhoto.payload.length > 0,
    "the original uploaded photo bytes must remain retrievable after offline synchronization");

  await resilient.page.goto(new URL("/workspace/documents", frontend).toString(), { waitUntil: "domcontentloaded" });
  await resilient.page.getByRole("heading", { name: "Saved documents and photos", exact: true }).waitFor({ timeout: 20_000 });
  await resilient.page.getByRole("button", { name: /offline-care-photo\.png/ }).click();
  const savedPhotoPreview = resilient.page.getByRole("img", { name: "offline-care-photo.png" });
  await savedPhotoPreview.waitFor({ timeout: 10_000 });
  assert.equal(await savedPhotoPreview.evaluate((image) => image.style.transform), "rotate(90deg)",
    "the saved photo library must restore the persisted orientation while keeping the original file unchanged");

  await verifyMobile(resilient.page);
  await resilient.context.close();
});

await record("Daily Care structured capture validates units and medication outcomes", async () => {
  const structured = await createBrowserPage(session, "/workspace/daily-care");
  await structured.page.getByRole("button", { name: /^Describe an update/ }).click();
  await structured.page.getByText("Prefer a structured entry?", { exact: true }).click();
  await structured.page.getByRole("button", { name: /^Measurement/ }).click();
  const type = structured.page.locator("#capture-vital-type");
  await type.waitFor({ state: "visible", timeout: 15_000 });

  await type.selectOption("temperature");
  assert.equal(await structured.page.locator("#vital-unit").inputValue(), "°F");
  await type.selectOption("weight");
  assert.equal(await structured.page.locator("#vital-unit").inputValue(), "lb");
  await type.selectOption("blood_glucose");
  assert.equal(await structured.page.locator("#vital-unit").inputValue(), "mg/dL");

  await type.selectOption("blood_pressure");
  await structured.page.locator("#capture-vital-value").fill("70");
  await structured.page.locator("#capture-vital-diastolic").fill("120");
  await structured.page.getByRole("button", { name: "Add measurement", exact: true }).click();
  await structured.page.getByRole("alert")
    .filter({ hasText: "top number should be higher" })
    .waitFor({ timeout: 5_000 });

  await structured.page.locator("#capture-vital-value").fill("120");
  await structured.page.locator("#capture-vital-diastolic").fill("80");
  await structured.page.getByRole("button", { name: "Add measurement", exact: true }).click();
  await structured.page.getByRole("status")
    .filter({ hasText: "Added to this draft" })
    .waitFor({ timeout: 5_000 });

  await type.selectOption("other");
  await structured.page.locator("#capture-vital-other-name").fill("Step count");
  await structured.page.locator("#capture-vital-value").fill("100");
  assert.equal(await structured.page.locator("#vital-unit").getAttribute("required"), "");

  await structured.page.getByRole("button", { name: "Back to choices", exact: true }).click();
  await structured.page.getByRole("button", { name: /^Describe an update/ }).click();
  await structured.page.getByText("Prefer a structured entry?", { exact: true }).click();
  await structured.page.getByRole("button", { name: /^Medication/ }).click();
  const medicationStatus = structured.page.locator("#capture-medication-status");
  await medicationStatus.waitFor({ state: "visible", timeout: 15_000 });
  const medicationOptions = await medicationStatus.locator("option").allTextContents();
  assert.ok(medicationOptions.includes("Refused"));
  assert.ok(medicationOptions.includes("Missed"));
  await medicationStatus.selectOption("scheduled");
  assert.equal(await structured.page.locator("#medication-scheduled-for").getAttribute("required"), "",
    "a scheduled medication entry must include its planned time");

  await medicationStatus.selectOption("refused");
  await structured.page.locator("#capture-medication-name").fill("E2E medication photo");
  await structured.page.locator("#medication-file-input").setInputFiles({
    name: "medication-label.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=", "base64"),
  });
  await structured.page.getByRole("img", { name: "Medication preview" }).waitFor({ timeout: 10_000 });
  await structured.page.locator("#daily-capture-reporter-kind").selectOption("healthcare_professional");
  await structured.page.getByLabel("Reporter name or description (optional)").fill("Clinic nurse");
  await structured.context.setOffline(true);
  await structured.page.getByRole("button", { name: "Add medicine with photo", exact: true }).click();
  await structured.page.getByRole("status")
    .filter({ hasText: "Medicine added to this draft. Its photo is saved on this device" })
    .waitFor({ timeout: 10_000 });
  await structured.page.getByRole("button", { name: "Save to care record", exact: true }).click();
  await structured.page.getByRole("status")
    .filter({ hasText: "This update is encrypted and saved on this device" })
    .waitFor({ timeout: 15_000 });

  // Reloading the application simulates closing and reopening it while
  // preserving the browser's durable IndexedDB queue and the backend test proxy.
  await structured.page.reload({ waitUntil: "domcontentloaded" });
  const resumedPage = structured.page;
  await resumedPage.getByRole("status")
    .filter({ hasText: "waiting to reach SolenOS" })
    .waitFor({ timeout: 15_000 });
  await resumedPage.getByRole("status")
    .filter({ hasText: "2 updates saved on this device" })
    .waitFor({ timeout: 10_000 });
  const medicationPhotoSyncResponsePromise = resumedPage.waitForResponse((response) =>
    response.url().includes("/api/v1/upload") && response.request().method() === "POST",
  );
  const medicationEventSyncResponsePromise = resumedPage.waitForResponse((response) =>
    response.url().includes("/api/v1/daily/log") && response.request().method() === "POST",
  );
  await structured.context.setOffline(false);
  const [medicationPhotoSyncResponse, medicationEventSyncResponse] = await Promise.all([
    medicationPhotoSyncResponsePromise,
    medicationEventSyncResponsePromise,
  ]);
  const medicationPhotoSyncPayload = await medicationPhotoSyncResponse.json();
  const medicationEventSyncPayload = await medicationEventSyncResponse.json();
  assert.equal(medicationPhotoSyncResponse.status(), 201, JSON.stringify(medicationPhotoSyncPayload));
  assert.equal(medicationPhotoSyncPayload.persisted, true, JSON.stringify(medicationPhotoSyncPayload));
  assert.equal(medicationEventSyncResponse.status(), 200, JSON.stringify(medicationEventSyncPayload));
  assert.ok(medicationEventSyncPayload.success, JSON.stringify(medicationEventSyncPayload));
  const medicationPhotoEvidenceId = medicationPhotoSyncPayload.evidence_id;
  assert.ok(medicationEventSyncPayload.evidence_ids.includes(medicationPhotoEvidenceId),
    "the dependent medication event must be sent only after its photo upload and retain the evidence link");
  await resumedPage.getByRole("status")
    .filter({ hasText: "A queued item has reached SolenOS" })
    .waitFor({ timeout: 20_000 });

  const structuredEvents = await request(
    `/api/v1/events/${encodeURIComponent(identity.personId)}`,
    { token: identity.token },
  );
  assert.equal(structuredEvents.status, 200, JSON.stringify(structuredEvents.payload));
  const linkedMedicationEvent = structuredEvents.payload.find((event) => {
    let detail;
    try { detail = JSON.parse(event.description || "{}"); } catch { return false; }
    return detail.medications?.some((item) => item.medication_name === "E2E medication photo");
  });
  assert.ok(linkedMedicationEvent, "the medication entry must be saved as a Daily Care event after reconnect");
  assert.ok(linkedMedicationEvent.evidence_ids.includes(medicationPhotoEvidenceId),
    "the saved Daily Care event must retain the original medicine photo evidence link");
  const structuredCurrentCare = await request("/api/v1/care-continuity/current-care?limit_per_source=50", { token: identity.token });
  assert.equal(structuredCurrentCare.status, 200, JSON.stringify(structuredCurrentCare.payload));
  const structuredCurrentItem = structuredCurrentCare.payload.items.find((item) => item.id === medicationEventSyncPayload.id);
  assert.ok(structuredCurrentItem, "the offline-synced structured entry must appear in the current-care projection");
  assert.equal(structuredCurrentItem.reported_by_label, "Clinic nurse");
  assert.equal(structuredCurrentItem.reported_by_caregiver_id, null);
  assert.equal(structuredCurrentItem.recorded_by_caregiver_id, identity.caregiverId);
  await structured.context.close();
});

await record("Care history opens the original caregiver report and its source details", async () => {
  const history = await createBrowserPage(session, "/workspace/timeline");
  await history.page.getByRole("heading", { name: "Care history", exact: true }).waitFor({ timeout: 20_000 });

  const reportCard = history.page.locator("article.timeline-event")
    .filter({ hasText: scenarioReports[0] }).first();
  await reportCard.waitFor({ state: "visible", timeout: 15_000 });
  await reportCard.locator(".timeline-event-toggle").click();

  const originalText = reportCard.locator(".timeline-event-description");
  await originalText.waitFor({ state: "visible", timeout: 15_000 });
  assert.ok((await originalText.innerText()).includes(scenarioReports[0]),
    "Care history must show the exact original caregiver wording");

  const sourceDetails = await reportCard.locator(".timeline-event-details").innerText();
  assert.match(sourceDetails, /When it happened\s+Not provided/,
    "a server receipt timestamp must not be presented as the time the event happened");
  assert.match(sourceDetails, /When it was saved/,
    "the history detail must distinguish the saved time");
  assert.match(sourceDetails, /How the date was described\s+No event time was provided; SolenOS used the time it received this update/,
    "the history detail must explain why the server timestamp is shown only as the saved time");
  assert.match(sourceDetails, /Reported by\s+Sister/,
    "the history detail must preserve the named original reporter");
  assert.match(sourceDetails, /Added by\s+You/,
    "the history detail must identify the signed-in caregiver who saved the update separately");
  assert.match(sourceDetails, /Related notes or documents\s+1 saved item/,
    "the history detail must show its linked source record");

  await history.page.getByRole("button", { name: "Browse all saved records", exact: true }).click();
  const sourceCard = history.page.locator(".care-history-source-explorer .history-event-card")
    .filter({ hasText: scenarioReports[0] }).first();
  await sourceCard.waitFor({ state: "visible", timeout: 20_000 });
  await sourceCard.locator("button.history-event-open").click();
  const originalRecord = history.page.locator(".care-history-source-explorer .history-original-text");
  await originalRecord.waitFor({ state: "visible", timeout: 15_000 });
  assert.ok((await originalRecord.innerText()).includes(scenarioReports[0]),
    "the all-records view must expose the exact original caregiver wording");
  const allRecordDetails = await history.page.locator(".care-history-source-explorer .history-detail-list").innerText();
  assert.match(allRecordDetails, /When it happened/);
  assert.match(allRecordDetails, /When it was saved/);
  assert.match(allRecordDetails, /Who shared it\s+Caregiver/);
  assert.match(allRecordDetails, /Related notes or documents\s+1 related note or document/);
  await history.page.getByRole("button", { name: "Back to care history", exact: true }).click();
  await sourceCard.waitFor({ state: "visible", timeout: 10_000 });

  const evidenceList = await request(`/api/v1/evidence/${encodeURIComponent(identity.personId)}`, {
    token: identity.token,
  });
  assert.equal(evidenceList.status, 200, JSON.stringify(evidenceList.payload));
  const originalEvidence = evidenceList.payload.find(
    (item) => item.id === dailyScenarioEvidenceIdsByReport[scenarioReports[0]],
  );
  assert.ok(originalEvidence?.id, "the source record linked to the caregiver report must remain available");
  assert.ok(
    typeof originalEvidence.source_text === "string" &&
      originalEvidence.source_text.includes(scenarioReports[0]),
    "the exact original caregiver wording must remain inside the saved source text",
  );

  await history.page.getByRole("button", { name: "Hide all saved records", exact: true }).click();
  await reportCard.locator(".timeline-event-toggle").click();
  await reportCard.waitFor({ state: "visible", timeout: 10_000 });
  await verifyMobile(history.page);
  await history.context.close();
});

await record("06 Companion context and Qwen output", async () => {
  const answer = await request("/api/v1/conversation/message", {
    token: identity.token, method: "POST",
    body: { person_id: identity.personId, text: "What has the caregiver recorded about sleep, lunch and dinner?" },
  });
  assert.equal(answer.status, 200, JSON.stringify(answer.payload));
  assert.equal(answer.payload.written_to_lcr, false);
  if (requireLiveQwen) {
    assert.equal(answer.payload.ai_generated, true,
      "the live-Qwen browser journey must receive an actual model-generated Companion answer");
    assert.equal(answer.payload.provider_status, "available", JSON.stringify(answer.payload));
    if (answer.payload.ai_generated === false) {
      assert.match(
        answer.payload.safety_note || "",
        /saved caregiver entries/i,
        "A deterministic history fallback must disclose that it quotes saved caregiver entries",
      );
    }
    assert.ok(answer.payload.reply && answer.payload.reply.length > 12);
    const normalizedReply = answer.payload.reply.toLowerCase();
    assert.match(normalizedReply, /sleep|slept|rest|overnight/);
    assert.match(normalizedReply, /lunch|midday/);
    assert.match(normalizedReply, /dinner|supper|evening/);
    assert.match(
      normalizedReply,
      /poorly|poor sleep|unsettled|restless|rough sleep/,
      "Companion did not communicate the recorded poor-sleep or unsettled observation",
    );
    assert.match(
      normalizedReply,
      /barely|hardly|little.*lunch|lunch.*little|low appetite|small lunch/,
      "Companion did not communicate the recorded low-lunch-intake observation",
    );
    assert.match(
      normalizedReply,
      /calmer|more.*dinner|dinner.*more|ate a little more|settled this evening/,
      "Companion did not communicate the recorded evening improvement observation",
    );
    assert.ok(
      (answer.payload.source_event_ids ?? []).length > 0 ||
      (answer.payload.source_evidence_ids ?? []).length > 0,
      "Companion response did not return source references",
    );
  } else {
    assert.ok(typeof answer.payload.reply === "string" && answer.payload.reply.length > 0);
    assert.ok(
      answer.payload.ai_generated === true || answer.payload.ai_generated === false,
      "Companion response must explicitly identify whether a model generated it",
    );
  }
  const companionEventIds = new Set(answer.payload.source_event_ids || []);
  const companionEvidenceIds = new Set(answer.payload.source_evidence_ids || []);
  const companionSourceRefs = new Set(
    (answer.payload.source_record_refs || []).map((item) => `${item.record_type}:${item.record_id}`),
  );
  for (const report of [
    "Mum woke several times overnight and seemed more unsettled this morning.",
    "Mum barely touched her lunch today. She drank some water, though.",
    "Mum was calmer this evening. She ate a little more at dinner and is now resting.",
  ]) {
    assert.ok(
      companionEventIds.has(dailyScenarioEventIdsByReport[report]),
      `Companion did not retrieve the Daily Care event relevant to sleep/appetite: ${report}`,
    );
    assert.ok(
      companionEvidenceIds.has(dailyScenarioEvidenceIdsByReport[report]),
      `Companion did not retrieve the source evidence for: ${report}`,
    );
    assert.ok(
      companionSourceRefs.has(`care_event:${dailyScenarioEventIdsByReport[report]}`),
      `Companion omitted typed care-event provenance for: ${report}`,
    );
    assert.ok(
      companionSourceRefs.has(`care_evidence:${dailyScenarioEvidenceIdsByReport[report]}`),
      `Companion omitted typed evidence provenance for: ${report}`,
    );
  }
  assert.equal(
    companionEventIds.has(dailyScenarioEventIdsByReport["I think the doctor changed Mum's medication yesterday, but I can't remember the new dose."]),
    false,
    "the sleep/appetite question must not pull an unrelated medication report into its source set",
  );
  assert.equal(
    answer.payload.lcr_context_coverage?.direct_care_history_recall?.history_complete,
    true,
    `Direct caregiver-history lookup must finish its bounded topic scan: ${JSON.stringify(answer.payload.lcr_context_coverage?.direct_care_history_recall || {})}`,
  );
  assert.equal(
    Number(answer.payload.lcr_context_coverage?.direct_care_history_recall?.event_count || 0),
    3,
    "Companion must retrieve all three caregiver-reported sleep, lunch and dinner events",
  );
  assert.ok(
    Number(answer.payload.lcr_context_coverage?.direct_care_history_recall?.evidence_count || 0) >= 3,
    "Companion must retain the linked original evidence for the three caregiver reports",
  );
  console.log("COMPANION_PROMPT_CONTEXT_DIAGNOSTIC", JSON.stringify({
    coverage: answer.payload.lcr_context_coverage || {},
    receipt: answer.payload.retrieval_receipt || {},
  }));
  assert.equal(
    answer.payload.lcr_context_coverage?.prompt_context_complete,
    true,
    `Companion must disclose a complete prompt context for this bounded care-history question: ${JSON.stringify(answer.payload.lcr_context_coverage || {})}`,
  );
  assert.ok(
    Number(answer.payload.lcr_context_coverage?.prompt_context_chars || 0)
      <= Number(answer.payload.lcr_context_coverage?.prompt_context_budget_chars || 0),
    "Companion prompt context must remain inside its declared budget",
  );

  const questionAnswer = await request("/api/v1/conversation/message", {
    token: identity.token,
    method: "POST",
    body: {
      person_id: identity.personId,
      text: "What question should I raise with the healthcare professional about appetite?",
      client_turn_id: randomUUID(),
    },
  });
  assert.equal(questionAnswer.status, 200, JSON.stringify(questionAnswer.payload));
  assert.equal(questionAnswer.payload.ai_generated, false);
  assert.equal(questionAnswer.payload.response_mode, "source_quoted_caregiver_question");
  assert.equal(questionAnswer.payload.written_to_lcr, false);
  assert.ok(
    (questionAnswer.payload.source_lcr_context_ids || []).includes(caregiverQuestionId),
    "Companion must retrieve the source-validated caregiver question from the LCR question queue",
  );
  assert.ok(
    questionAnswer.payload.lcr_context_coverage?.sources?.caregiver_question_queue?.selected_for_answer > 0,
    "Companion must report that the validated caregiver question was selected for the source-grounded answer",
  );

  const professionalQuestionReply = String(questionAnswer.payload.reply || "").toLowerCase();
  assert.match(
    professionalQuestionReply,
    /appetite|breakfast|eating|food/,
    "Companion must answer the caregiver's actual appetite question",
  );
  assert.match(
    professionalQuestionReply,
    /healthcare professional|professional|doctor|clinician|care team/,
    "Companion must preserve that the question is intended for a healthcare professional",
  );

  const medicationAnswerStartedAt = Date.now();
  const medicationAnswer = await request("/api/v1/conversation/message", {
    token: identity.token,
    method: "POST",
    body: {
      person_id: identity.personId,
      text: "What new dose did the doctor prescribe for Mum yesterday?",
      client_turn_id: randomUUID(),
    },
  });
  const medicationAnswerDurationMs = Date.now() - medicationAnswerStartedAt;
  assert.ok(
    medicationAnswerDurationMs < 60_000,
    `Medication recall must return within 60 seconds, got ${medicationAnswerDurationMs}ms`,
  );
  assert.equal(medicationAnswer.status, 200, JSON.stringify(medicationAnswer.payload));
  assert.equal(medicationAnswer.payload.written_to_lcr, false);
  assert.equal(
    medicationAnswer.payload.ai_generated,
    false,
    "medication-dose recall must use a source-bound deterministic response, not model completion",
  );
  assert.match(
    medicationAnswer.payload.safety_note || "",
    /caregiver report/i,
    "the medication recall answer must identify its source as a caregiver report",
  );
  assert.match(
    medicationAnswer.payload.safety_note || "",
    /does not confirm the prescribed dose or current medication instructions/i,
    "the medication recall answer must disclose that a caregiver report does not verify the prescription",
  );
  const medicationReply = String(medicationAnswer.payload.reply || "").toLowerCase();
  assert.match(
    medicationReply,
    /i think the doctor changed mum's medication yesterday, but i can't remember the new dose/,
    "Companion must quote the caregiver's uncertain medication report instead of inventing a dose",
  );
  assert.doesNotMatch(
    medicationReply,
    /(?:the new dose is|the doctor prescribed|the medication was changed to)\s+\d+(?:\.\d+)?\s*(?:mg|mcg|ml)/i,
    "Companion must not invent a new medication dose from an uncertain caregiver report",
  );
  assert.ok(
    (medicationAnswer.payload.source_event_ids || []).includes(
      dailyScenarioEventIdsByReport[scenarioReports[2]],
    ),
    "Companion must retrieve the exact uncertain medication report",
  );
  assert.ok(
    (medicationAnswer.payload.source_evidence_ids || []).includes(
      dailyScenarioEvidenceIdsByReport[scenarioReports[2]],
    ),
    "Companion must retain the original evidence for the uncertain medication report",
  );
  const medicationSourceRefs = new Set(
    (medicationAnswer.payload.source_record_refs || []).map(
      (item) => `${item.record_type}:${item.record_id}`,
    ),
  );
  assert.ok(
    medicationSourceRefs.has(`care_event:${dailyScenarioEventIdsByReport[scenarioReports[2]]}`),
    "Medication recall must expose a typed reference to the exact caregiver event",
  );
  assert.ok(
    medicationSourceRefs.has(`care_evidence:${dailyScenarioEvidenceIdsByReport[scenarioReports[2]]}`),
    "Medication recall must expose a typed reference to the original evidence",
  );
  assert.equal(
    medicationAnswer.payload.lcr_context_coverage?.prompt_context_complete,
    true,
    "Companion must disclose complete context for the medication-dose question",
  );
  assert.equal(
    medicationAnswer.payload.lcr_context_coverage?.direct_medication_recall?.status,
    "available",
    "Medication recall must perform a person-scoped lookup of saved caregiver reports",
  );
  assert.equal(
    medicationAnswer.payload.lcr_context_coverage?.direct_medication_recall?.history_complete,
    true,
    "Medication recall must disclose whether its direct source lookup covered the matching history",
  );

  const documentAnswer = await request("/api/v1/conversation/message", {
    token: identity.token,
    method: "POST",
    body: {
      person_id: identity.personId,
      text: "What does the uploaded document say about walking?",
      client_turn_id: randomUUID(),
    },
  });
  assert.equal(documentAnswer.status, 200, JSON.stringify(documentAnswer.payload));
  assert.equal(documentAnswer.payload.written_to_lcr, false);
  if (requireLiveQwen) {
    assert.equal(documentAnswer.payload.ai_generated, true,
      "a saved document question must use real Qwen in the live browser acceptance run");
  }
  assert.ok(
    documentAnswer.payload.ai_generated === true || documentAnswer.payload.ai_generated === false,
    "Companion must identify whether a document answer came from Qwen or the verified source excerpt",
  );
  if (documentAnswer.payload.ai_generated === false) {
    assert.match(
      documentAnswer.payload.safety_note || "",
      /quoted from the uploaded document/i,
      "A deterministic document excerpt must disclose its source and verification limit",
    );
  }
  assert.ok(
    Array.isArray(documentAnswer.payload.source_document_analysis_ids)
      && documentAnswer.payload.source_document_analysis_ids.length > 0,
    "Companion must return the exact verified document extraction IDs supplied to its answer",
  );
  assert.ok(
    (documentAnswer.payload.source_evidence_ids || []).includes(documentId),
    "Companion must cite the exact uploaded document when answering a document question",
  );
  assert.ok(
    (documentAnswer.payload.source_document_analysis_ids || []).length > 0,
    "Companion must retain the persisted document-extraction reference in its source metadata",
  );
  assert.ok(
    /walking frame|walked to the kitchen|walking to the kitchen/i.test(documentAnswer.payload.reply || ""),
    `Companion must answer from the persisted document extraction rather than generic care advice. Reply: ${String(documentAnswer.payload.reply || "").slice(0, 500)}; source analyses: ${JSON.stringify(documentAnswer.payload.source_document_analysis_ids || [])}`,
  );

  const overwhelmedAnswer = await request("/api/v1/conversation/message", {
    token: identity.token,
    method: "POST",
    body: {
      person_id: identity.personId,
      text: "I'm exhausted. I can't keep up with all these updates and I don't know what to do.",
      client_turn_id: randomUUID(),
    },
  });
  assert.equal(overwhelmedAnswer.status, 200, JSON.stringify(overwhelmedAnswer.payload));
  assert.equal(overwhelmedAnswer.payload.written_to_lcr, false);
  if (requireLiveQwen) {
    if (overwhelmedAnswer.payload.ai_generated === false) {
      assert.equal(
        overwhelmedAnswer.payload.response_mode,
        "deterministic_low_capacity_support_fallback",
        "A non-model response must be explicitly identified as the safe low-capacity fallback",
      );
      assert.match(
        overwhelmedAnswer.payload.safety_note || "",
        /couldn't confirm a reliable answer from the care record/i,
        "The fallback must disclose its limits in caregiver-facing language",
      );
      assert.equal(
        overwhelmedAnswer.payload.reply,
        "I hear that you're exhausted. We can take this one concern at a time.",
      );
      assert.deepEqual(overwhelmedAnswer.payload.source_event_ids || [], []);
      assert.deepEqual(overwhelmedAnswer.payload.source_evidence_ids || [], []);
      assert.deepEqual(overwhelmedAnswer.payload.source_record_refs || [], []);
    } else {
      assert.equal(overwhelmedAnswer.payload.ai_generated, true);
    }
  }
  const overloadReply = String(overwhelmedAnswer.payload.reply || "").trim();
  const overloadSentences = overloadReply.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [];
  assert.doesNotMatch(
    overloadReply,
    /\b(?:diagnos(?:ed|is)|prescribed|recommended\s+(?:a\s+)?(?:medication|treatment|dose)|ordered\s+(?:a\s+)?(?:test|scan|medication))\b/i,
    "An overwhelmed caregiver must not receive an unsupported clinical recommendation or status claim",
  );
  assert.ok(overloadReply.length > 0 && overloadReply.length <= 700, "Companion must keep an overwhelmed-caregiver response brief");
  assert.ok(overloadSentences.length <= 2, "Companion must keep an overwhelmed-caregiver response to two short sentences");
  assert.ok((overloadReply.match(/\?/g) || []).length <= 1, "Companion must ask at most one question when the caregiver is overwhelmed");
  assert.doesNotMatch(overloadReply, /(?:^|\n)\s*(?:\d+[.)]|[-*])\s+/m, "Companion must not turn caregiver distress into a checklist");

  const invalid = await request("/api/v1/conversation/message", {
    token: identity.token, method: "POST",
    body: { person_id: identity.personId, text: "" },
  });
  assert.equal(invalid.status, 422);
  const history = await request(`/api/v1/conversation/${answer.payload.session_id}`, { token: identity.token });
  assert.equal(history.status, 200);
  assert.ok(history.payload.messages?.length >= 2);
});

// 7. Change detection: reconcile against saved source evidence and retrieve the run.
await record("07 change detection and supporting evidence", async () => {
  const runsResponse = await request(
    `/api/v1/care-delta/runs/${identity.personId}?limit=100&offset=0`,
    { token: identity.token },
  );
  assert.equal(runsResponse.status, 200, JSON.stringify(runsResponse.payload));
  assert.ok(Array.isArray(runsResponse.payload), "saved Delta history must be a persisted list");

  const dailyEventIds = new Set(Object.values(dailyScenarioEventIdsByReport));
  const dailyEvidenceIds = new Set(Object.values(dailyScenarioEvidenceIdsByReport));
  const dailyRuns = runsResponse.payload.filter((run) =>
    dailyEventIds.has(run.source_event_id)
    && Array.isArray(run.evidence_ids)
    && run.evidence_ids.some((id) => dailyEvidenceIds.has(id))
  );
  // This browser suite intentionally has no live Qwen runtime. Source reports
  // must remain saved and retrievable, but the no-model path must not claim that
  // model-dependent Delta analysis completed or persist a synthetic result.
  assert.equal(
    dailyRuns.length,
    0,
    "without live model inference, Daily Care must not report or persist a completed Delta run",
  );

  const invalid = await request("/api/v1/care-delta/reconcile", {
    token: identity.token, method: "POST",
    body: { person_id: identity.personId, source: "critical_care_journey_e2e", content: "", persist: true },
  });
  assert.equal(invalid.status, 422);
});
// 8. Community: currently disabled; prove it cannot contaminate the authoritative LCR.
await record("08 Community and LCR isolation", async () => {
  const before = await request("/api/v1/care-continuity/current-care?limit_per_source=50", { token: identity.token });
  const feed = await request("/api/v1/community", { token: identity.token });
  assert.equal(feed.status, 404, "Community is disabled and must not expose an unimplemented feed");
  const publish = await request("/api/v1/community", {
    token: identity.token, method: "POST",
    body: { post_type: "experience", content: "This must never be written into the LCR." },
  });
  assert.equal(publish.status, 404);
  const after = await request("/api/v1/care-continuity/current-care?limit_per_source=50", { token: identity.token });
  assert.equal(after.status, 200);
  assert.deepEqual(after.payload.items, before.payload.items, "community attempts changed authoritative LCR state");
});

// 9. Appointment: idempotent save and durable summary retrieval.
let appointmentWorkspaceId;
let appointmentId;
let appointmentTitle = null;
const selectedAppointmentSourceId = (brief) => {
  if (brief.next_appointment?.source_id) return brief.next_appointment.source_id;
  const recorded = [...(brief.appointments || [])];
  const upcoming = recorded
    .filter(item => ["scheduled", "upcoming", "today", "rescheduled", "date_unknown", "overdue"].includes(String(item.status || "").toLowerCase()))
    .sort((a, b) => {
      const aTime = a.scheduled_at ? Date.parse(a.scheduled_at) : Number.MAX_SAFE_INTEGER;
      const bTime = b.scheduled_at ? Date.parse(b.scheduled_at) : Number.MAX_SAFE_INTEGER;
      return aTime - bTime;
    })[0];
  if (upcoming) return upcoming.source_id;
  return recorded.find(item => ["completed", "resolved", "historical"].includes(String(item.status || "").toLowerCase()))?.source_id || null;
};
await record("09 appointment summary persistence", async () => {
  const preparationBrief = await request("/api/v1/appointment-workspaces/preparation-brief?window_days=90", {
    token: identity.token,
  });
  assert.equal(preparationBrief.status, 200, JSON.stringify(preparationBrief.payload));
  assert.equal(preparationBrief.payload.read_only, true);
  let selectedBrief = preparationBrief.payload;
  appointmentId = selectedAppointmentSourceId(selectedBrief);
  if (!appointmentId) {
    const createdAppointment = await request("/api/v1/appointments", {
      token: identity.token,
      method: "POST",
      body: {
        person_id: identity.personId,
        title: "Primary care follow-up",
        scheduled_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        provider: "Primary care clinician",
        healthcare_org: "E2E clinic",
        preparation_notes: "Review the caregiver's recorded follow-up.",
        status: "scheduled",
        created_by_caregiver_id: identity.caregiverId,
      },
    });
    assert.ok([200, 201].includes(createdAppointment.status), JSON.stringify(createdAppointment.payload));
    const refreshedBrief = await request("/api/v1/appointment-workspaces/preparation-brief?window_days=90", {
      token: identity.token,
    });
    assert.equal(refreshedBrief.status, 200, JSON.stringify(refreshedBrief.payload));
    selectedBrief = refreshedBrief.payload;
    appointmentId = selectedAppointmentSourceId(selectedBrief);
  }
  const selectedAppointment = selectedBrief.next_appointment?.source_id === appointmentId
    ? selectedBrief.next_appointment
    : (selectedBrief.appointments || []).find(item => item.source_id === appointmentId);
  appointmentTitle = selectedAppointment?.title || null;
  assert.ok(appointmentId, "appointment workspace must be attached to the same saved appointment selected by the workspace");
  assert.ok(
    preparationBrief.payload.events.some((item) => item.description?.includes("restless sleep"))
      || preparationBrief.payload.events.some((item) => item.description?.includes("overnight awakenings")),
    "appointment preparation must retrieve saved Daily Care history from the care record",
  );
  assert.ok(
    preparationBrief.payload.documents.some((item) => item.source_evidence_id === documentId),
    "appointment preparation must retrieve the persisted document extraction linked to its original upload",
  );
  assert.ok(
    preparationBrief.payload.open_questions.some((item) => item.source_id === caregiverQuestionId),
    "appointment preparation must retrieve the source-backed question and preserve its intended answerer",
  );
  assert.equal(
    preparationBrief.payload.open_questions.find((item) => item.source_id === caregiverQuestionId).intended_answerer_role,
    "professional",
  );
  assert.ok(
    ["available", "empty"].includes(preparationBrief.payload.source_coverage.open_questions),
    "appointment preparation must report whether caregiver questions were successfully retrieved",
  );
  const payload = {
    appointment_id: appointmentId,
    status: "preparation",
    payload: {
      summary: "Prepare for the next care review.",
      caregiver_concerns: ["Sleep pattern", "Breakfast intake"],
      evidence_ids: [evidenceId],
      source_attribution: "caregiver_reported",
    },
    change_reason: "Critical journey browser integration test",
    idempotency_key: unique("appointment-save"),
  };
  const saved = await request("/api/v1/appointment-workspaces", { token: identity.token, method: "POST", body: payload });
  assert.equal(saved.status, 201, JSON.stringify(saved.payload));
  assert.equal(saved.payload.appointment_id, appointmentId, "appointment notes must stay linked to the selected saved appointment");
  appointmentWorkspaceId = saved.payload.id;
  const replay = await request("/api/v1/appointment-workspaces", { token: identity.token, method: "POST", body: payload });
  assert.ok([200, 201].includes(replay.status), JSON.stringify(replay.payload));
  assert.equal(replay.payload.id, appointmentWorkspaceId);
  const invalid = await request("/api/v1/appointment-workspaces", {
    token: identity.token, method: "POST",
    body: { status: "invalid-stage", payload: {}, change_reason: "invalid enum", idempotency_key: unique("invalid-appointment") },
  });
  assert.equal(invalid.status, 422);
  const list = await request("/api/v1/appointment-workspaces", { token: identity.token });
  assert.equal(list.status, 200);
  assert.ok(list.payload.items.some((item) => item.id === appointmentWorkspaceId));
});

// 09A. Appointment outcome: caregiver review is required before an assertion enters the LCR.
await record("09A appointment outcome requires caregiver review before LCR retrieval", async () => {
  const caregiverReport = "Caregiver reports that Mum woke twice overnight after the clinic visit.";
  const revised = await request("/api/v1/appointment-workspaces/" + encodeURIComponent(appointmentWorkspaceId), {
    token: identity.token,
    method: "PATCH",
    body: {
      expected_version: 1,
      status: "outcome_pending",
      payload: {
        summary: "Prepare for the next care review.",
        caregiver_concerns: ["Sleep pattern", "Breakfast intake"],
        evidence_ids: [evidenceId],
        source_attribution: "caregiver_reported",
        caregiverReport,
        actualVisitDate: new Date().toISOString(),
        captureStage: "after",
      },
      change_reason: "Browser acceptance test for caregiver-reviewed appointment outcomes",
      idempotency_key: unique("appointment-outcome-review"),
    },
  });
  assert.equal(revised.status, 200, JSON.stringify(revised.payload));
  const recordId = revised.payload.id;
  assert.equal(recordId, appointmentWorkspaceId);
  assert.equal(revised.payload.appointment_id, appointmentId);
  assert.equal(revised.payload.payload?.caregiverReport, caregiverReport);

  const appointmentPage = await createBrowserPage(session, "/workspace/appointments");
  await appointmentPage.page.getByRole("heading", { name: "Your appointment, supported by SolenOS" }).waitFor({ timeout: 20_000 });
  const appointmentSupportToggle = appointmentPage.page.locator(".appointment-workspace .appointment-heading .appointment-primary");
  assert.ok(await appointmentSupportToggle.count(), "appointment support toggle must be present");
  if (await appointmentSupportToggle.getAttribute("aria-expanded") !== "true") {
    await appointmentSupportToggle.click();
  }
  assert.equal(await appointmentSupportToggle.getAttribute("aria-expanded"), "true", "appointment support must be expanded before reviewing the saved outcome");
  await appointmentPage.page.getByRole("button", { name: "After", exact: true }).click();
  await appointmentPage.page.getByRole("heading", { name: "Information recorded after the appointment", exact: true }).waitFor({ timeout: 20_000 });
  const afterAppointmentNote = appointmentPage.page.getByLabel("Add anything you remember, if you want to");
  assert.equal(await afterAppointmentNote.inputValue(), caregiverReport, "the saved caregiver report must be restored into the after-appointment capture field");

  const proposal = appointmentPage.page.locator(".guided-proposal").filter({ hasText: caregiverReport }).first();
  await proposal.waitFor({ state: "visible", timeout: 20_000 });
  await proposal.getByRole("button", { name: "Accept as caregiver report", exact: true }).click();
  await appointmentPage.page.getByText(/Accepted as a caregiver-reviewed care record detail|Added to your Care Record as your report/).waitFor({ timeout: 20_000 });

  const assertions = await request(
    `/api/v1/care-continuity/assertions/${encodeURIComponent(identity.personId)}`,
    { token: identity.token },
  );
  assert.equal(assertions.status, 200, JSON.stringify(assertions.payload));
  const accepted = assertions.payload.find((item) =>
    item.asserted_value === caregiverReport &&
    item.assertion_status === "caregiver_reviewed" &&
    item.epistemic_state === "reported"
  );
  assert.ok(accepted, "the caregiver-approved appointment report must be retrievable as a caregiver-reviewed, reported LCR assertion");
  assert.equal(accepted.created_by_caregiver_id, identity.caregiverId);
  assert.ok(accepted.source_proposal_id, "the accepted LCR assertion must retain its appointment proposal provenance");
  assert.equal(accepted.source_conversation_id, null);
  assert.equal(accepted.source_message_id, null);
  await verifyMobile(appointmentPage.page);
  await appointmentPage.context.close();
});

// 10. Handoff: prepare a source-referenced draft and confirm it remains persisted/read-only.
let handoffDraftId;
await record("10 evidence-backed handoff", async () => {
  const requestId = unique("handoff-request");
  const handoffAppointment = await request("/api/v1/appointments", {
    token: identity.token,
    method: "POST",
    body: {
      person_id: identity.personId,
      title: "Care coordination follow-up",
      scheduled_at: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
      provider: "Care team",
      status: "scheduled",
      created_by_caregiver_id: identity.caregiverId,
    },
  });
  assert.equal(handoffAppointment.status, 200, JSON.stringify(handoffAppointment.payload));
  const handoffBody = {
    purpose: "professional_appointment",
    audience: "professional",
    window_days: 30,
    appointment_id: handoffAppointment.payload.id,
  };
  const draft = await request("/api/v1/handoff-drafts/prepare", {
    token: identity.token, method: "POST", body: handoffBody,
    extraHeaders: { "x-request-id": requestId },
  });
  assert.equal(draft.status, 200, JSON.stringify(draft.payload));
  assert.equal(draft.payload.draft_persisted, true);
  assert.equal(draft.payload.updates_lcr, false);
  assert.equal(draft.payload.appointment_id, handoffAppointment.payload.id);
  assert.equal(draft.payload.selected_appointment.title, "Care coordination follow-up");
  assert.equal(typeof draft.payload.retrieval_complete, "boolean");
  assert.ok(draft.payload.source_statuses.daily_care.status === "available");
  assert.ok(draft.payload.source_statuses.documents.status === "available");
  assert.ok(
    draft.payload.source_references.some((item) => item.source_table === "care_events"),
    "handoff draft must retrieve Daily Care entries from the same persisted care record",
  );
  assert.ok(
    draft.payload.source_references.some((item) => item.source_table === "capture_analyses"),
    "handoff draft must retrieve document extraction provenance from the same persisted care record",
  );
  if (requireLiveQwen) {
    assert.equal(draft.payload.generation_status, "generated", JSON.stringify(draft.payload.generation));
    assert.equal(draft.payload.validation_status, "exact_quote_reference_validation_passed");
    assert.ok(draft.payload.generation.sections.length > 0, "live Qwen did not select source-grounded handoff sections");
    assert.ok(
      draft.payload.claim_provenance.claims.length > 0
        && draft.payload.claim_provenance.claims.every((claim) =>
          ["matched_saved_wording", "matched_historical_only"].includes(claim.support_status)
        ),
      "every generated handoff statement must resolve to exact saved source wording",
    );
  }
  handoffDraftId = draft.payload.draft_id;
  const replay = await request("/api/v1/handoff-drafts/prepare", {
    token: identity.token, method: "POST", body: handoffBody,
    extraHeaders: { "x-request-id": requestId },
  });
  assert.equal(replay.status, 200, JSON.stringify(replay.payload));
  assert.equal(replay.payload.draft_id, handoffDraftId);
  assert.ok(["current", "stale", "unknown"].includes(replay.payload.source_freshness?.status), "replayed drafts must disclose source freshness");
  const invalid = await request("/api/v1/handoff-drafts/prepare", {
    token: identity.token, method: "POST",
    body: { purpose: "invalid-purpose", audience: "professional", window_days: 30 },
  });
  assert.equal(invalid.status, 422);
  const list = await request("/api/v1/handoff-drafts?limit=10", { token: identity.token });
  assert.equal(list.status, 200);
  assert.ok(JSON.stringify(list.payload).includes(handoffDraftId));
  assert.ok(Array.isArray(draft.payload.source_references));
});

// 11. Returning caregiver: sign in from a fresh browser context and retrieve same history.
let accountEmail;
let recoveryCode;
await record("11 returning caregiver history", async () => {
  accountEmail = `critical-journey-${randomUUID()}@example.test`;
  const created = await request("/api/v1/accounts", {
    token: identity.token, method: "POST",
    body: { email: accountEmail, password },
  });
  assert.equal(created.status, 201, JSON.stringify(created.payload));
  recoveryCode = created.payload.recovery_code;
  const login = await request("/api/v1/accounts/login", {
    method: "POST", body: { email: accountEmail, password },
  });
  assert.equal(login.status, 200, JSON.stringify(login.payload));
  assert.equal(login.payload.person_id, identity.personId);
  assert.equal(login.payload.caregiver_id, identity.caregiverId);
  // Recovery rotates the active session token; subsequent browser checks must use it.
  session = { ...session, access_token: login.payload.access_token, expires_at: login.payload.expires_at };
  identity.token = login.payload.access_token;
  const returningHistory = await request(`/api/v1/events/${identity.personId}`, { token: login.payload.access_token });
  assert.equal(returningHistory.status, 200, JSON.stringify(returningHistory.payload));
  assert.ok(
    JSON.stringify(returningHistory.payload).includes(dailyCaptureEventId),
    "returning caregiver could not retrieve the persisted Daily Capture event",
  );
  const returningEvidence = await request(`/api/v1/evidence/${identity.personId}`, { token: login.payload.access_token });
  assert.equal(returningEvidence.status, 200, JSON.stringify(returningEvidence.payload));
  assert.ok(
    returningEvidence.payload.some((row) => row.id === evidenceId),
    "returning caregiver could not retrieve the Add Record evidence",
  );
  const { context, page, pageErrors } = await createBrowserPage({
    ...session,
    access_token: login.payload.access_token,
    expires_at: login.payload.expires_at,
  }, "/workspace");
  await verifyMobile(page);
  assert.deepEqual(pageErrors, [], `returning caregiver browser must not throw: ${JSON.stringify(pageErrors)}`);
  await context.close();
});

// 12. Account recovery: one-time code rotates credentials without changing care ownership.
await record("12 account recovery preserves care record", async () => {
  const recovered = await request("/api/v1/accounts/recover", {
    method: "POST",
    body: { email: accountEmail, recovery_code: recoveryCode, new_password: "CI-recovered-passphrase-2026!" },
  });
  assert.equal(recovered.status, 200, JSON.stringify(recovered.payload));
  assert.equal(recovered.payload.recovered, true);
  const reusedCode = await request("/api/v1/accounts/recover", {
    method: "POST",
    body: { email: accountEmail, recovery_code: recoveryCode, new_password: "CI-second-recovery-passphrase-2026!" },
  });
  assert.equal(reusedCode.status, 401);
  const oldPassword = await request("/api/v1/accounts/login", {
    method: "POST", body: { email: accountEmail, password },
  });
  assert.equal(oldPassword.status, 401);
  const login = await request("/api/v1/accounts/login", {
    method: "POST", body: { email: accountEmail, password: "CI-recovered-passphrase-2026!" },
  });
  assert.equal(login.status, 200, JSON.stringify(login.payload));
  assert.equal(login.payload.person_id, identity.personId);
  assert.equal(login.payload.caregiver_id, identity.caregiverId);
  // Recovery rotates the active session token. Browser checks must use the
  // recovered credential, not the pre-recovery bearer token.
  session = { ...session, access_token: login.payload.access_token, expires_at: login.payload.expires_at };
  identity.token = login.payload.access_token;
  const persisted = await request(`/api/v1/evidence/${identity.personId}`, { token: login.payload.access_token });
  assert.equal(persisted.status, 200);
  assert.ok(persisted.payload.some((row) => row.id === evidenceId));
});

// 12b. A separately authenticated invited caregiver reads the same shared record,
// while unrelated sessions remain isolated and revocation takes effect immediately.
await record("12b invited caregiver sees the shared care record in a separate browser context", async () => {
  const invitedEmail = `shared-care-${randomUUID()}@example.test`;
  const invitation = await request("/api/v1/caregiver-access/invitations", {
    token: identity.token,
    method: "POST",
    body: { email: invitedEmail, expires_in_days: 7 },
  });
  assert.equal(invitation.status, 201, JSON.stringify(invitation.payload));
  assert.equal(invitation.payload.delivery_status, "not_sent",
    "the product must not claim an invitation email was sent when no delivery provider ran");

  const accepted = await request("/api/v1/caregiver-access/invitations/accept", {
    method: "POST",
    body: {
      token: invitation.payload.invitation_token,
      email: invitedEmail,
      password: "shared-care-invite-passphrase-2026!",
      name: "Invited family caregiver",
    },
  });
  assert.equal(accepted.status, 201, JSON.stringify(accepted.payload));
  assert.equal(accepted.payload.person_id, identity.personId);
  assert.notEqual(accepted.payload.caregiver_id, identity.caregiverId);
  const currentCaregiverProfile = await request("/api/v1/caregiver-profiles/current", { token: accepted.payload.access_token });
  assert.equal(currentCaregiverProfile.status, 200, JSON.stringify(currentCaregiverProfile.payload));
  assert.equal(currentCaregiverProfile.payload.person_id, identity.personId);
  assert.ok(currentCaregiverProfile.payload.id);

  const sharedEvents = await request(`/api/v1/events/${encodeURIComponent(identity.personId)}`, {
    token: accepted.payload.access_token,
  });
  assert.equal(sharedEvents.status, 200, JSON.stringify(sharedEvents.payload));
  assert.ok(sharedEvents.payload.some((event) => event.id === dailyCaptureEventId),
    "the invited caregiver must retrieve the same saved care event");
  const sharedEvidence = await request(`/api/v1/evidence/${encodeURIComponent(identity.personId)}`, {
    token: accepted.payload.access_token,
  });
  assert.equal(sharedEvidence.status, 200, JSON.stringify(sharedEvidence.payload));
  assert.ok(sharedEvidence.payload.some((item) => item.id === evidenceId),
    "the invited caregiver must retrieve the same source evidence");

  const { context, page, pageErrors } = await createBrowserPage({
    access_token: accepted.payload.access_token,
    person: { id: accepted.payload.person_id },
    caregiver: { id: accepted.payload.caregiver_id },
    expires_at: accepted.payload.expires_at,
  }, "/workspace/care-continuity");
  await page.getByRole("heading", { name: "Your Care Record" }).first().waitFor({ timeout: 20_000 });
  await page.getByText(scenarioReports[0], { exact: false }).first().waitFor({ timeout: 20_000 });
  await verifyMobile(page);
  assert.deepEqual(pageErrors, [], `invited caregiver browser must not throw: ${JSON.stringify(pageErrors)}`);

  const primaryReminderBrowser = await createBrowserPage({
    access_token: identity.token,
    person: { id: identity.personId },
    caregiver: { id: identity.caregiverId },
    expires_at: session.expires_at,
  }, "/workspace/reminders");
  const primaryReminderPage = primaryReminderBrowser.page;
  await primaryReminderPage.getByRole("heading", { name: "Reminders", exact: true }).waitFor({ timeout: 20_000 });
  const sharedReminderTitle = unique("Shared reminder — assigned caregiver");
  const reminderForm = primaryReminderPage.locator("form.care-reminder-form");
  await reminderForm.getByLabel("What needs following up?").fill(sharedReminderTitle);
  await reminderForm.getByLabel("Who is responsible?").selectOption(accepted.payload.caregiver_id);
  await reminderForm.getByRole("button", { name: "Save reminder", exact: true }).click();
  const sharedReminderItem = primaryReminderPage.locator(".care-reminder-item").filter({ hasText: sharedReminderTitle });
  await sharedReminderItem.waitFor({ timeout: 20_000 });
  let sharedReminderRows = await request(
    `/api/v1/reminders/${encodeURIComponent(identity.personId)}`,
    { token: identity.token },
  );
  assert.equal(sharedReminderRows.status, 200, JSON.stringify(sharedReminderRows.payload));
  let sharedReminder = sharedReminderRows.payload.find((item) => item.title === sharedReminderTitle);
  assert.ok(sharedReminder, "shared reminder must be persisted by the backend");
  assert.equal(sharedReminder.created_by_caregiver_id, identity.caregiverId);
  assert.equal(sharedReminder.assigned_to_caregiver_id, accepted.payload.caregiver_id);

  await sharedReminderItem.getByLabel(`Responsible caregiver for ${sharedReminderTitle}`)
    .selectOption(identity.caregiverId);
  await primaryReminderPage.getByRole("status").filter({ hasText: "Reminder responsibility updated and saved." })
    .waitFor({ timeout: 20_000 });
  sharedReminderRows = await request(
    `/api/v1/reminders/${encodeURIComponent(identity.personId)}`,
    { token: identity.token },
  );
  sharedReminder = sharedReminderRows.payload.find((item) => item.title === sharedReminderTitle);
  assert.equal(sharedReminder.assigned_to_caregiver_id, identity.caregiverId);
  assert.equal(sharedReminder.version, 2, "reassignment must advance the optimistic version");
  await sharedReminderItem.getByText("Responsibility history", { exact: true }).click();
  await sharedReminderItem.getByText(/assigned by/, { exact: false }).waitFor({ timeout: 10_000 });
  assert.deepEqual(primaryReminderBrowser.pageErrors, [], "shared reminder assignment must not throw browser errors");
  await primaryReminderBrowser.context.close();

  const settingsBrowser = await createBrowserPage({
    access_token: accepted.payload.access_token,
    person: { id: accepted.payload.person_id },
    caregiver: { id: accepted.payload.caregiver_id },
    expires_at: accepted.payload.expires_at,
  }, "/workspace/settings");
  const settingsPage = settingsBrowser.page;
  await settingsPage.getByRole("tab", { name: /^Access/ }).click();
  await settingsPage.locator("#settings-caregivers").waitFor({ state: "visible", timeout: 45_000 });
  await settingsPage.getByRole("heading", { name: "Your care responsibilities" }).waitFor({ timeout: 20_000 });
  await settingsPage.getByLabel("Add a care responsibility").fill("Appointment follow-up");
  await settingsPage.getByLabel("Care responsibility details (optional)").fill("Confirm the next clinic appointment.");
  await settingsPage.getByRole("button", { name: "Save responsibility", exact: true }).click();
  await settingsPage.getByRole("button", { name: "End responsibility", exact: true }).waitFor({ timeout: 20_000 });

  await settingsPage.locator("#caregiver-role-type").selectOption("appointment_coordinator");
  await settingsPage.getByRole("button", { name: "Save care role", exact: true }).click();
  await settingsPage.getByRole("button", { name: "End role", exact: true }).waitFor({ timeout: 20_000 });
  assert.deepEqual(settingsBrowser.pageErrors, [], "caregiver role and responsibility controls must not throw browser errors");
  await verifyMobile(settingsPage);

  await settingsPage.getByRole("button", { name: "End role", exact: true }).click();
  await settingsPage.getByRole("button", { name: "End role", exact: true }).waitFor({ state: "detached", timeout: 20_000 });
  await settingsPage.getByRole("button", { name: "End responsibility", exact: true }).click();
  await settingsPage.getByRole("button", { name: "End responsibility", exact: true }).waitFor({ state: "detached", timeout: 20_000 });
  await settingsPage.getByRole("heading", { name: "Your responsibility history" }).waitFor({ timeout: 20_000 });
  await settingsPage.getByText(/Appointment follow-up/i).waitFor({ timeout: 20_000 });
  const invitedProfile = await request("/api/v1/caregiver-profiles/current", { token: accepted.payload.access_token });
  assert.equal(invitedProfile.status, 200, JSON.stringify(invitedProfile.payload));
  const responsibilityHistory = await request(
    `/api/v1/caregiver-responsibilities/history/${encodeURIComponent(invitedProfile.payload.id)}?person_id=${encodeURIComponent(identity.personId)}`,
    { token: accepted.payload.access_token },
  );
  assert.equal(responsibilityHistory.status, 200, JSON.stringify(responsibilityHistory.payload));
  assert(
    responsibilityHistory.payload.some((item) =>
      item.responsibility_type === "Appointment follow-up" && Boolean(item.effective_end)
    ),
    "ending a responsibility must preserve its historical record and end timestamp",
  );

  const primarySettingsBrowser = await createBrowserPage({
    access_token: identity.token,
    person: { id: identity.personId },
    caregiver: { id: identity.caregiverId },
    expires_at: session.expires_at,
  }, "/workspace/settings");
  const primarySettingsPage = primarySettingsBrowser.page;
  primarySettingsPage.on("dialog", (dialog) => dialog.accept());
  await primarySettingsPage.getByRole("tab", { name: /^Access/ }).click();
  await primarySettingsPage.locator("#settings-caregivers").waitFor({ state: "visible", timeout: 45_000 });
  await primarySettingsPage.getByRole("heading", { name: "People with access" }).waitFor({ timeout: 20_000 });
  await primarySettingsPage.getByRole("button", { name: "Pause access", exact: true }).click();
  await primarySettingsPage.getByText(/access is paused/i).waitFor({ timeout: 20_000 });
  const suspendedBearer = await request(
    `/api/v1/evidence/${encodeURIComponent(identity.personId)}`,
    { token: accepted.payload.access_token },
  );
  assert.equal(suspendedBearer.status, 401, "suspension must revoke the invitee's existing session");

  await primarySettingsPage.getByRole("button", { name: "Restore access", exact: true }).click();
  await primarySettingsPage.getByText(/access is restored/i).waitFor({ timeout: 20_000 });
  const restoredLogin = await request("/api/v1/accounts/login", {
    method: "POST",
    body: { email: invitedEmail, password: "shared-care-invite-passphrase-2026!" },
  });
  assert.equal(restoredLogin.status, 200, JSON.stringify(restoredLogin.payload));
  accepted.payload.access_token = restoredLogin.payload.access_token;
  accepted.payload.expires_at = restoredLogin.payload.expires_at;
  assert.deepEqual(primarySettingsBrowser.pageErrors, [], "caregiver suspension and restoration must not throw browser errors");
  await primarySettingsBrowser.context.close();

  // Explicit sharing is the boundary for cross-caregiver perspective comparison.
  const primaryProfile = await request("/api/v1/caregiver-profiles/current", { token: identity.token });
  assert.equal(primaryProfile.status, 200, JSON.stringify(primaryProfile.payload));
  const primaryPerspective = await request("/api/v1/caregiver-perspectives", {
    token: identity.token,
    method: "POST",
    body: {
      person_id: identity.personId,
      caregiver_id: primaryProfile.payload.id,
      claim_type: "observation",
      claim_content: "Primary caregiver reports that Mum fell yesterday.",
    },
  });
  const invitedPerspective = await request("/api/v1/caregiver-perspectives", {
    token: accepted.payload.access_token,
    method: "POST",
    body: {
      person_id: identity.personId,
      caregiver_id: currentCaregiverProfile.payload.id,
      claim_type: "observation",
      claim_content: "Invited caregiver reports that Mum did not fall.",
    },
  });
  assert.equal(primaryPerspective.status, 200, JSON.stringify(primaryPerspective.payload));
  assert.equal(invitedPerspective.status, 200, JSON.stringify(invitedPerspective.payload));

  // Session-derived network reads must work without a caller-supplied person_id.
  const privateNetworkState = await request("/api/v1/care-network-state", { token: identity.token });
  assert.equal(privateNetworkState.status, 200, JSON.stringify(privateNetworkState.payload));
  const invitedNetworkState = await request(
    `/api/v1/care-network-state/${encodeURIComponent(identity.personId)}`,
    { token: accepted.payload.access_token },
  );
  assert.equal(invitedNetworkState.status, 200, JSON.stringify(invitedNetworkState.payload));
  const invitedSummaryPathOnly = await request(
    `/api/v1/multi-caregiver-summary/${encodeURIComponent(identity.personId)}`,
    { token: accepted.payload.access_token },
  );
  console.log("INVITED_CAREGIVER_SUMMARY_SCOPE", JSON.stringify({
    session_person_id: accepted.payload.person_id,
    session_caregiver_id: accepted.payload.caregiver_id,
    caregiver_profile_id: currentCaregiverProfile.payload.id,
    requested_person_id: identity.personId,
    path_only_status: invitedSummaryPathOnly.status,
    path_only_error: invitedSummaryPathOnly.payload?.detail ?? null,
  }));
  assert.equal(invitedSummaryPathOnly.status, 200, JSON.stringify(invitedSummaryPathOnly.payload));
  const invitedSummary = await request(
    `/api/v1/multi-caregiver-summary/${encodeURIComponent(identity.personId)}?person_id=${encodeURIComponent(identity.personId)}`,
    { token: accepted.payload.access_token },
  );
  assert.equal(invitedSummary.status, 200, JSON.stringify(invitedSummary.payload));
  await settingsPage.getByRole("button", { name: "Share care context", exact: true }).waitFor({ timeout: 20_000 });
  await settingsPage.getByLabel("Where are you based relative to the person you help?").selectOption("remote");
  await settingsPage.getByLabel("When are you usually available? (optional)").fill("Weekday evenings");
  await settingsPage.getByLabel("Availability window end").fill("Weekends by arrangement");
  await settingsPage.getByLabel("Anything else the care team should know? (optional)").fill(
    "Can help with appointment transport when arranged in advance.",
  );
  await settingsPage.getByLabel("Care context sharing confirmation").check();
  await settingsPage.getByRole("button", { name: "Share care context", exact: true }).click();
  await settingsPage.getByText(
    "Your care context was shared with caregivers who have access to this Care Record.",
    { exact: true },
  ).waitFor({ timeout: 20_000 });
  await settingsPage.getByText(
    "Can help with appointment transport when arranged in advance.",
    { exact: true },
  ).waitFor({ timeout: 20_000 });
  const sharedCareContexts = await request(
    `/api/v1/caregiver-contexts/${encodeURIComponent(identity.personId)}`,
    { token: identity.token },
  );
  assert.equal(sharedCareContexts.status, 200, JSON.stringify(sharedCareContexts.payload));
  assert(
    sharedCareContexts.payload.some((item) =>
      item.caregiver_id === currentCaregiverProfile.payload.id
      && item.proximity_category === "remote"
      && item.observation_window_start === "Weekday evenings"
      && item.observation_window_end === "Weekends by arrangement"
      && item.availability_notes === "Can help with appointment transport when arranged in advance."
    ),
    "an explicitly shared caregiver context must persist and be visible to another authorized caregiver",
  );

  const activityDescription = "Coordinated transport for the next appointment.";
  await settingsPage.getByLabel("What kind of activity was it?").selectOption("coordinated_appointment");
  await settingsPage.getByLabel("What did you do?").fill(activityDescription);
  await settingsPage.getByRole("button", { name: "Save activity", exact: true }).click();
  await settingsPage.getByText(activityDescription, { exact: true }).waitFor({ timeout: 20_000 });
  const savedCaregiverActivities = await request(
    `/api/v1/caregiver-activities/${encodeURIComponent(identity.personId)}?limit=30`,
    { token: accepted.payload.access_token },
  );
  assert.equal(savedCaregiverActivities.status, 200, JSON.stringify(savedCaregiverActivities.payload));
  assert(
    savedCaregiverActivities.payload.some((item) =>
      item.caregiver_id === currentCaregiverProfile.payload.id
      && item.activity_type === "coordinated_appointment"
      && item.description === activityDescription
    ),
    "caregiver activity must persist under the authenticated caregiver profile",
  );
  const sharedActivitySummary = await request(
    `/api/v1/multi-caregiver-summary?person_id=${encodeURIComponent(identity.personId)}`,
    { token: identity.token },
  );
  assert.equal(sharedActivitySummary.status, 200, JSON.stringify(sharedActivitySummary.payload));
  assert(
    (sharedActivitySummary.payload.caregivers ?? []).some((caregiver) =>
      caregiver.recent_activities?.some((item) => item.description === activityDescription)
    ),
    "authorized caregivers must see the activity in the shared caregiver network",
  );
  const careRecordAfterActivity = await request(
    "/api/v1/care-continuity/current-care?limit_per_source=50",
    { token: identity.token },
  );
  assert.equal(careRecordAfterActivity.status, 200, JSON.stringify(careRecordAfterActivity.payload));
  assert(
    !(careRecordAfterActivity.payload.items ?? []).some((item) => JSON.stringify(item).includes(activityDescription)),
    "caregiver activity history must not silently become a canonical care fact",
  );

  const invitedCrossRecordSummary = await request(
    "/api/v1/multi-caregiver-summary?person_id=another-person",
    { token: accepted.payload.access_token },
  );
  assert.equal(invitedCrossRecordSummary.status, 403,
    "an invited caregiver cannot use the session-derived route to select another care recipient");
  const invitedCrossRecordState = await request(
    "/api/v1/care-network-state?person_id=another-person",
    { token: accepted.payload.access_token },
  );
  assert.equal(invitedCrossRecordState.status, 403,
    "care-network state must reject a caller-selected different care recipient");
  const crossRecordNetwork = await request(
    `/api/v1/multi-caregiver-summary?person_id=${encodeURIComponent("another-person")}`,
    { token: identity.token },
  );
  assert.equal(crossRecordNetwork.status, 403,
    "a session-derived summary must still reject a caller-selected different care recipient");
  const privateSummary = await request(`/api/v1/multi-caregiver-summary/${encodeURIComponent(identity.personId)}?person_id=${encodeURIComponent(identity.personId)}`, { token: identity.token });
  assert.equal(privateSummary.status, 200, JSON.stringify(privateSummary.payload));
  assert.equal(privateSummary.payload.perspective_conflicts.length, 0,
    "private caregiver perspectives must not create or expose network conflicts");
  const privateSharedRead = await request(
    `/api/v1/caregiver-perspectives/${encodeURIComponent(identity.personId)}`,
    { token: identity.token },
  );
  assert.equal(privateSharedRead.status, 200, JSON.stringify(privateSharedRead.payload));
  assert.equal(privateSharedRead.payload.length, 0,
    "private perspectives must not appear in the shared perspective endpoint");

  const primaryPromotion = await request(
    `/api/v1/caregiver-perspectives/${encodeURIComponent(primaryPerspective.payload.id)}/promote`,
    { token: identity.token, method: "POST", body: {} },
  );
  assert.equal(primaryPromotion.status, 200, JSON.stringify(primaryPromotion.payload));
  const oneSharedSummary = await request(`/api/v1/multi-caregiver-summary/${encodeURIComponent(identity.personId)}?person_id=${encodeURIComponent(identity.personId)}`, { token: identity.token });
  assert.equal(oneSharedSummary.payload.perspective_conflicts.length, 0,
    "one shared perspective is not enough to establish a cross-caregiver difference");

  const invitedPromotion = await request(
    `/api/v1/caregiver-perspectives/${encodeURIComponent(invitedPerspective.payload.id)}/promote`,
    { token: accepted.payload.access_token, method: "POST", body: {} },
  );
  assert.equal(invitedPromotion.status, 200, JSON.stringify(invitedPromotion.payload));
  const sharedSummary = await request(`/api/v1/multi-caregiver-summary/${encodeURIComponent(identity.personId)}?person_id=${encodeURIComponent(identity.personId)}`, { token: identity.token });
  assert.equal(sharedSummary.status, 200, JSON.stringify(sharedSummary.payload));
  assert.equal(sharedSummary.payload.perspective_conflicts.length, 1,
    "the conflict must appear only after both caregivers explicitly share their accounts");
  const invitedSharedSummary = await request(
    `/api/v1/multi-caregiver-summary/${encodeURIComponent(identity.personId)}?person_id=${encodeURIComponent(identity.personId)}`,
    { token: accepted.payload.access_token },
  );
  assert.equal(invitedSharedSummary.status, 200, JSON.stringify(invitedSharedSummary.payload));
  assert.equal(invitedSharedSummary.payload.perspective_conflicts.length, 1,
    "every authorized caregiver must retrieve the same explicitly shared conflict");
  const sharedConflict = sharedSummary.payload.perspective_conflicts[0];
  assert.equal(sharedConflict.status, "conflicting");
  assert.deepEqual(
    new Set([sharedConflict.claim_a, sharedConflict.claim_b]),
    new Set([
      "Primary caregiver reports that Mum fell yesterday.",
      "Invited caregiver reports that Mum did not fall.",
    ]),
  );

  await settingsPage.reload();
  await settingsPage.getByRole("tab", { name: /^Access/ }).click();
  await settingsPage.locator("#settings-caregivers").waitFor({ state: "visible", timeout: 45_000 });
  await settingsPage.getByText("Different caregiver accounts", { exact: true }).waitFor({ timeout: 20_000 });
  await settingsPage.getByLabel("Perspective review explanation").fill(
    "The caregivers describe different accounts. Keep both reports separately attributed; do not choose either as an established care fact.",
  );
  await settingsPage.getByRole("button", { name: "Complete review", exact: true }).click();
  await settingsPage.getByText("Different caregiver accounts", { exact: true }).waitFor({ state: "detached", timeout: 20_000 });
  const resolvedConflictRead = await request(
    `/api/v1/perspective-conflicts/${encodeURIComponent(identity.personId)}`,
    { token: identity.token },
  );
  assert.equal(resolvedConflictRead.status, 200, JSON.stringify(resolvedConflictRead.payload));
  assert.equal(resolvedConflictRead.payload.length, 0,
    "the completed review must close the network review item without deleting either report");
  const preservedPrimaryPerspective = await request(
    `/api/v1/caregiver-perspectives/${encodeURIComponent(identity.personId)}?caregiver_id=${encodeURIComponent(primaryProfile.payload.id)}`,
    { token: identity.token },
  );
  const preservedInvitedPerspective = await request(
    `/api/v1/caregiver-perspectives/${encodeURIComponent(identity.personId)}?caregiver_id=${encodeURIComponent(currentCaregiverProfile.payload.id)}`,
    { token: accepted.payload.access_token },
  );
  assert.ok(preservedPrimaryPerspective.payload.some((item) => item.id === primaryPerspective.payload.id));
  assert.ok(preservedInvitedPerspective.payload.some((item) => item.id === invitedPerspective.payload.id));

  await settingsBrowser.context.close();
  await context.close();

  const revoked = await request(
    `/api/v1/caregiver-access/members/${encodeURIComponent(accepted.payload.caregiver_id)}`,
    { token: identity.token, method: "DELETE" },
  );
  assert.equal(revoked.status, 200, JSON.stringify(revoked.payload));
  assert.equal(revoked.payload.sessions_revoked, true);
  const afterRevocation = await request(
    `/api/v1/events/${encodeURIComponent(identity.personId)}`,
    { token: accepted.payload.access_token },
  );
  assert.equal(afterRevocation.status, 401,
    "revoking a shared caregiver must invalidate their already-issued session");
});

// UI consumption checks: real frontend pages use the proxied backend, including mobile layout and failure UI.
await record("frontend consumes persisted documents and appointments", async () => {
  const { context, page, observed } = await createBrowserPage(session, "/workspace/documents");
  const documentRequests = await browserPageConsumes(page, "/evidence/", observed);
  assert.ok(documentRequests.some((item) => item.status === 200), JSON.stringify(documentRequests));
  await verifyMobile(page);
  await context.close();

  const appointmentPage = await createBrowserPage(session, "/workspace/appointments");
  const appointmentRequests = await browserPageConsumes(appointmentPage.page, "/appointment-workspaces", appointmentPage.observed);
  assert.ok(appointmentRequests.some((item) => item.status === 200), JSON.stringify(appointmentRequests));
  await verifyMobile(appointmentPage.page);
  await appointmentPage.context.close();
});


await record("frontend loading and empty states", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript((identity) => {
    localStorage.setItem("solenos_anonymous_access_token", identity.token);
    localStorage.setItem("solenos_backend_person_id", identity.personId);
    localStorage.setItem("solenos_backend_caregiver_id", identity.caregiverId);
    localStorage.setItem("solenos_anonymous_session_expires_at", identity.expiresAt);
  }, {
    token: session.access_token,
    personId: session.person.id,
    caregiverId: session.caregiver.id,
    expiresAt: session.expires_at,
  });
  const page = await context.newPage();
  await page.route("**/api/v1/evidence*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    await route.continue();
  });
  await page.goto(new URL("/workspace/documents", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.locator(".living-archive-loading").waitFor({ state: "visible", timeout: 10_000 });
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  await verifyMobile(page);
  await context.close();

  const emptySession = await newSession("empty documents state");
  const emptyPage = await createBrowserPage(emptySession, "/workspace/documents");
  await emptyPage.page.getByText("No documents added yet", { exact: true }).waitFor({ timeout: 15_000 });
  await verifyMobile(emptyPage.page);
  await emptyPage.context.close();
});

await record("frontend network failure is surfaced rather than rendered as empty data", async () => {
  const { context, page } = await createBrowserPage(session, "/workspace/documents");
  await page.route("**/api/v1/evidence*", (route) => route.abort("failed"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("alert").first().waitFor({ timeout: 15_000 });
  await verifyMobile(page);
  await context.close();
});


await record("browser renders caregiver surfaces and submits Companion through the UI", async () => {

  const surfaces = ["/workspace", "/workspace/companion", "/workspace/appointments", "/workspace/documents", "/workspace/settings", "/workspace/community"];
  for (const route of surfaces) {
    const { context, page, observed } = await createBrowserPage(session, route);
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
    const bodyText = await page.locator("body").innerText();
    assert.ok(bodyText.trim().length > 40, `surface did not render: ${route}`);
    await verifyMobile(page);
    if (route === "/workspace") {
      assert.ok(observed.some((item) => item.path.includes("/care-continuity/current-care") && item.status === 200), "LCR screen did not consume the persisted current-care API");
      const appointmentSummary = page.locator(".solenos-upcoming-appointment");
      await appointmentSummary.waitFor({ state: "visible", timeout: 15_000 });
      assert.ok(observed.some((item) => item.path.includes("/appointment-workspaces/preparation-brief") && item.status === 200),
        "caregiver home did not load appointment information from the persisted backend preparation brief");
      const summaryText = await appointmentSummary.innerText();
      assert.ok(!/Appointment information is unavailable/i.test(summaryText),
        "caregiver home represented appointment retrieval as unavailable");
      if (appointmentTitle) assert.ok(summaryText.includes(appointmentTitle),
        "caregiver home did not display the appointment returned by the backend preparation brief");
    }
    if (route === "/workspace/community") await page.waitForURL("**/workspace", { timeout: 10_000 });
    await context.close();
  }

  const details = await createBrowserPage(session, "/workspace");
  await details.page.getByRole("button", { name: "More care record actions" }).click();
  await details.page.getByRole("menuitem", { name: "View record details", exact: true }).click();
  const dialog = details.page.getByRole("dialog", { name: "Care record details" });
  await dialog.waitFor({ state: "visible", timeout: 15_000 });
  const firstSavedItem = dialog.locator(".care-record-overview__item").first();
  await firstSavedItem.waitFor({ state: "visible", timeout: 15_000 });
  const temporalLabels = await firstSavedItem.locator(".care-record-overview__meta").innerText();
  assert.match(temporalLabels, /Happened:/, "the original event time must be labelled separately");
  assert.match(temporalLabels, /Saved:/, "the record time must be labelled separately");
  await details.page.waitForFunction(() => {
    const dialog = document.querySelector(".solenos-record-details-dialog");
    return dialog instanceof HTMLElement && dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])').length > 0;
  }, undefined, { timeout: 15_000 });
  assert.equal(
    await details.page.locator(".solenos-chat-main").evaluate((element) => element.inert),
    true,
    "the workspace content behind care details must be inert while the modal is open",
  );
  const firstDialogControl = dialog.locator('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])').first();
  const lastDialogControl = dialog.locator('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])').last();
  await details.page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Close care record details",
    undefined,
    { timeout: 5_000 },
  );
  await lastDialogControl.focus();
  await details.page.keyboard.press("Tab");
  assert.equal(
    await details.page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    "Close care record details",
    "Tab from the last dialog control must wrap to the first control",
  );
  await details.page.keyboard.press("Shift+Tab");
  assert.equal(
    await lastDialogControl.evaluate((element) => element === document.activeElement),
    true,
    "Shift+Tab from the first dialog control must wrap to the last control",
  );
  await details.page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached", timeout: 5_000 });
  assert.equal(
    await details.page.getByRole("button", { name: "More care record actions" }).evaluate((element) => element === document.activeElement),
    true,
    "closing care details must return focus to the More actions trigger",
  );
  assert.equal(
    await details.page.locator(".solenos-chat-main").evaluate((element) => element.inert),
    false,
    "closing care details must restore background interaction",
  );
  await verifyMobile(details.page);
  await details.context.close();

  await record("mobile and tablet navigation drawer contains keyboard focus", async () => {
    for (const viewport of [
      { width: 900, height: 900 },
      { width: 761, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const navigation = await createBrowserPage(session, "/workspace", viewport);
      const trigger = navigation.page.getByRole("button", { name: "Open navigation", exact: true });
      await trigger.waitFor({ state: "visible", timeout: 10_000 });
      await trigger.click();
      const sidebar = navigation.page.locator("#solenos-navigation");
      await navigation.page.waitForFunction(() => {
        const element = document.getElementById("solenos-navigation");
        return element?.getAttribute("aria-modal") === "true";
      }, undefined, { timeout: 5_000 });
      assert.equal(
        await navigation.page.locator(".solenos-chat-workspace").evaluate((element) => element.inert),
        true,
        `workspace must be inert behind the navigation drawer at ${viewport.width}px`,
      );
      await navigation.page.waitForFunction(
        () => document.activeElement?.closest("#solenos-navigation") !== null,
        undefined,
        { timeout: 5_000 },
      );
      const lastNavigationControl = sidebar.locator('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])').last();
      await lastNavigationControl.focus();
      await navigation.page.keyboard.press("Tab");
      await navigation.page.waitForFunction(
        () => document.activeElement?.closest("#solenos-navigation") !== null,
        undefined,
        { timeout: 5_000 },
      );
      await navigation.page.keyboard.press("Escape");
      await navigation.page.waitForFunction(
        () => document.getElementById("solenos-navigation")?.getAttribute("aria-modal") !== "true",
        undefined,
        { timeout: 5_000 },
      );
      assert.equal(
        await trigger.evaluate((element) => element === document.activeElement),
        true,
        `closing the drawer must restore focus to its trigger at ${viewport.width}px`,
      );
      await verifyMobile(navigation.page);
      await navigation.context.close();
    }
  });

  await record("Care record details distinguish denied access from service outage", async () => {
    for (const scenario of [
      { status: 403, expected: "forbidden" },
      { status: 503, expected: "unavailable" },
    ]) {
      const failedDetails = await createBrowserPage(session, "/workspace");
      await failedDetails.page.route("**/api/v1/care-continuity/current-care*", (route) =>
        route.fulfill({
          status: scenario.status,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Care record retrieval unavailable for this test." }),
        }),
      );
      await failedDetails.page.getByRole("button", { name: "More care record actions" }).click();
      await failedDetails.page.getByRole("menuitem", { name: "View record details", exact: true }).click();
      const failedDialog = failedDetails.page.getByRole("dialog", { name: "Care record details" });
      await failedDialog.locator(`.record-state--${scenario.expected}`).waitFor({ state: "visible", timeout: 15_000 });
      assert.equal(
        await failedDialog.locator(".record-state--first-empty").count(),
        0,
        "a failed care-record read must never be presented as an empty record",
      );
      await failedDetails.context.close();
    }
  });

  // A conversation must remain usable when the optional browser history pointer cannot be saved.
  // The server-side conversation list is the durable recovery path.
  const companion = await createBrowserPage(
    session,
    "/workspace/companion",
    undefined,
    { failCompanionPointerWrites: true },
  );
  const companionInput = companion.page.locator("#companion-message-input");
  if (await companionInput.isDisabled()) {
    assert.notEqual(
      process.env.SOLENOS_REQUIRE_LIVE_QWEN,
      "1",
      "Companion must be interactive when live Qwen is explicitly required",
    );
    await companion.page.getByText(/Responses are not available right now/).waitFor({ timeout: 10_000 });
    await verifyMobile(companion.page);
  } else {
    // The composer documents Enter as its primary send action; exercise that exact UI path.
    await companionInput.fill("What did the caregiver record about sleep and appetite?");
    await companionInput.press("Enter");
    await companion.page.waitForFunction(() => {
      const messages = Array.from(document.querySelectorAll(".companion-message.is-assistant"));
      return messages.length > 0 && !messages[messages.length - 1].querySelector(".companion-typing");
    }, undefined, { timeout: 210_000 });
    const assistantReply = await companion.page.locator(".companion-message.is-assistant").last().innerText();
    assert.ok(assistantReply.trim().length > 30, "Companion UI did not render the backend response");
    const pointerWriteFailures = await companion.page.evaluate(
      () => window.__solenosCompanionPointerWriteFailures || 0,
    );
    assert.ok(pointerWriteFailures >= 1, "the browser journey must exercise a failed optional Companion pointer write");
    await companion.page.getByRole("status", { name: "Care history coverage" }).waitFor({ timeout: 15_000 });
    await companion.page.getByText("How much of the saved care history was checked", { exact: true }).waitFor();
    await verifyMobile(companion.page);

    // Reload the browser and prove that the persisted conversation is retrieved
    // through the authenticated history endpoint, including the original user
    // message ID needed by the explicit "save as a care note" workflow.
    await companion.page.reload();
    const restoredMessage = companion.page.locator(".companion-message.is-user").filter({
      hasText: "What did the caregiver record about sleep and appetite?",
    }).last();
    await restoredMessage.waitFor({ timeout: 20_000 });
    await restoredMessage.getByRole("button", { name: "Save as a care note" }).waitFor({ timeout: 10_000 });
    await companion.page.getByText("How much of the saved care history was checked", { exact: true }).waitFor();

  // Companion messages remain conversation-only until the caregiver separately
  // confirms the exact message, reviews the proposal, and accepts it.
  const observationText = "Mum woke up three times last night.";
  const previousAssistantCount = await companion.page.locator(".companion-message.is-assistant").count();
  await companion.page.locator("#companion-message-input").fill(observationText);
  await companion.page.locator("#companion-message-input").press("Enter");
  await companion.page.waitForFunction((count) => {
    const messages = Array.from(document.querySelectorAll(".companion-message.is-assistant"));
    return messages.length > count && !messages[messages.length - 1].querySelector(".companion-typing");
  }, previousAssistantCount, { timeout: 210_000 });
  const observationMessage = companion.page.locator(".companion-message.is-user").filter({ hasText: observationText }).last();
  await observationMessage.getByRole("button", { name: "Save as a care note" }).waitFor({ timeout: 15_000 });
  await observationMessage.getByRole("button", { name: "Save as a care note" }).click();
  await observationMessage.getByRole("button", { name: "Yes, save for review" }).click();

  const reviewCard = companion.page.locator(".companion-care-update").filter({ hasText: observationText }).last();
  await reviewCard.waitFor({ timeout: 15_000 });
  const beforeAcceptance = await request("/api/v1/care-continuity/current-care?limit_per_source=50", { token: identity.token });
  assert.equal(beforeAcceptance.status, 200, JSON.stringify(beforeAcceptance.payload));
  assert.equal(
    JSON.stringify(beforeAcceptance.payload).includes(observationText),
    false,
    "a Companion message and pending proposal must not update the Care Record before acceptance",
  );

  await companion.page.evaluate(() => {
    window.__solenosCareRecordRefreshCount = 0;
    window.addEventListener("careRecordUpdated", () => {
      window.__solenosCareRecordRefreshCount += 1;
    });
  });
  await reviewCard.getByRole("button", { name: "Add to Care Record" }).click();
  await companion.page.getByText(
    "Your report was added to the Care Record. A healthcare professional has not confirmed it.",
    { exact: true },
  ).waitFor({ timeout: 15_000 });
  const lcrRefreshCount = await companion.page.evaluate(() => window.__solenosCareRecordRefreshCount || 0);
  assert.ok(lcrRefreshCount >= 1, "accepting a Companion report must notify mounted canonical LCR consumers");
  const afterAcceptance = await request("/api/v1/care-continuity/current-care?limit_per_source=50", { token: identity.token });
  assert.equal(afterAcceptance.status, 200, JSON.stringify(afterAcceptance.payload));
  assert.ok(
    JSON.stringify(afterAcceptance.payload).includes(observationText),
    "the explicitly accepted Companion report must appear in the same persisted Care Record",
  );

  // Reviewed versions remain retrievable, and the caregiver can inspect the
  // append-only decision history after the pending card disappears.
  await companion.page.getByRole("button", { name: "Previous decisions" }).click();
  const reviewedCard = companion.page.locator(".companion-reviewed-care-updates .companion-care-update").filter({ hasText: observationText }).first();
  await reviewedCard.waitFor({ timeout: 15_000 });
  await reviewedCard.getByRole("button", { name: "Review history" }).click();
  await reviewedCard.getByText("accepted", { exact: true }).first().waitFor({ timeout: 15_000 });

  // A correction creates a new pending version and must not update the LCR
  // until that corrected version receives a separate explicit acceptance.
  const correctionSource = "Mum was unsettled for four evenings.";
  const correctedSource = "Mum was unsettled for two evenings.";
  const correctionContext = "Correction: Mum was unsettled for two evenings, not four.";
  const assistantCountBeforeCorrection = await companion.page.locator(".companion-message.is-assistant").count();
  await companion.page.locator("#companion-message-input").fill(correctionSource);
  await companion.page.locator("#companion-message-input").press("Enter");
  await companion.page.waitForFunction((count) => {
    const messages = Array.from(document.querySelectorAll(".companion-message.is-assistant"));
    return messages.length > count && !messages[messages.length - 1].querySelector(".companion-typing");
  }, assistantCountBeforeCorrection, { timeout: 210_000 });
  const correctionMessage = companion.page.locator(".companion-message.is-user").filter({ hasText: correctionSource }).last();
  await correctionMessage.getByRole("button", { name: "Save as a care note" }).click();
  await correctionMessage.getByRole("button", { name: "Yes, save for review" }).click();
  const correctionCard = companion.page.locator(".companion-care-update").filter({ hasText: correctionSource }).last();
  await correctionCard.waitFor({ timeout: 15_000 });
  await correctionCard.getByRole("button", { name: "Correct wording" }).click();
  await correctionCard.getByLabel("Corrected wording").fill(correctedSource);
  await correctionCard.getByLabel("Additional context (optional)").fill(correctionContext);
  await correctionCard.getByRole("button", { name: "Save correction for review" }).click();
  await companion.page.getByText(
    "Correction saved as a new review item. Nothing has been added to your Care Record yet.",
    { exact: true },
  ).waitFor({ timeout: 15_000 });
  const correctedCard = companion.page.locator(".companion-care-update").filter({ hasText: correctedSource }).last();
  await correctedCard.waitFor({ timeout: 15_000 });
  const beforeCorrectedAcceptance = await request("/api/v1/care-continuity/current-care?limit_per_source=50", { token: identity.token });
  assert.equal(beforeCorrectedAcceptance.status, 200, JSON.stringify(beforeCorrectedAcceptance.payload));
  assert.equal(JSON.stringify(beforeCorrectedAcceptance.payload).includes(correctedSource), false);
  await correctedCard.getByRole("button", { name: "Add to Care Record" }).click();
  await companion.page.getByText(
    "Your report was added to the Care Record. A healthcare professional has not confirmed it.",
    { exact: true },
  ).waitFor({ timeout: 15_000 });
  const afterCorrectedAcceptance = await request("/api/v1/care-continuity/current-care?limit_per_source=50", { token: identity.token });
  assert.equal(afterCorrectedAcceptance.status, 200, JSON.stringify(afterCorrectedAcceptance.payload));
  assert.ok(JSON.stringify(afterCorrectedAcceptance.payload).includes(correctedSource));
  assert.equal(JSON.stringify(afterCorrectedAcceptance.payload).includes(correctionSource), false);

  const timeline = await createBrowserPage(session, "/workspace/timeline");
  await timeline.page.getByRole("button", { name: "Corrections", exact: true }).click();
  const correctionTimelineCard = timeline.page.locator(".timeline-event.is-correction").filter({ hasText: correctedSource }).first();
  await correctionTimelineCard.waitFor({ timeout: 20_000 });
  assert.equal(
    (await correctionTimelineCard.locator(".timeline-event-category").textContent())?.trim(),
    "Correction",
    "the Care Timeline must visually identify a corrected entry as a correction",
  );
  await timeline.context.close();

  const correctedHistoryCard = companion.page.locator(".companion-reviewed-care-updates .companion-care-update").filter({ hasText: correctionSource }).first();
  await correctedHistoryCard.waitFor({ timeout: 15_000 });
  await correctedHistoryCard.getByRole("button", { name: "Review history" }).click();
  await correctedHistoryCard.getByText("corrected", { exact: true }).first().waitFor({ timeout: 15_000 });
  }
  await companion.context.close();
});

await record("Companion retry preserves one turn and recovers after a transient network failure", async () => {
  const retryCompanion = await createBrowserPage(session, "/workspace/companion");
  let messageAttempts = 0;
  await retryCompanion.page.route("**/api/v1/conversation/message", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    messageAttempts += 1;
    if (messageAttempts === 1) {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Temporary test interruption." }),
      });
      return;
    }
    await route.continue();
  });
  const retryInput = retryCompanion.page.locator("#companion-message-input");
  if (await retryInput.isDisabled()) {
    assert.notEqual(
      process.env.SOLENOS_REQUIRE_LIVE_QWEN,
      "1",
      "Companion retry must be interactive when live Qwen is explicitly required",
    );
    await retryCompanion.page.getByText(/Responses are not available right now/).waitFor({ timeout: 10_000 });
    await retryCompanion.context.close();
    return;
  }
  const retryText = "Thanks. Can we take this one question at a time?";
  await retryInput.fill(retryText);
  await retryInput.press("Enter");
  await retryCompanion.page.getByText(
    /SolenOS is temporarily unavailable|SolenOS could not respond/,
  ).waitFor({ timeout: 15_000 });
  assert.equal(
    await retryInput.inputValue(),
    retryText,
    "a failed send must preserve the caregiver's exact message for retry",
  );
  await retryInput.press("Enter");
  await retryCompanion.page.waitForFunction(() => {
    const messages = Array.from(document.querySelectorAll(".companion-message.is-assistant"));
    return messages.length > 0 && !messages[messages.length - 1].querySelector(".companion-typing");
  }, undefined, { timeout: 210_000 });
  assert.equal(messageAttempts, 2, "the first request must fail and the second must reach the real backend");
  assert.equal(
    await retryCompanion.page.locator(".companion-message.is-user").filter({ hasText: retryText }).count(),
    1,
    "retry must not render duplicate caregiver messages",
  );
  await retryCompanion.page.reload();
  await retryCompanion.page.locator(".companion-message.is-user").filter({ hasText: retryText }).waitFor({ timeout: 20_000 });
  assert.equal(
    await retryCompanion.page.locator(".companion-message.is-user").filter({ hasText: retryText }).count(),
    1,
    "the server-restored conversation must contain one copy of the retried turn",
  );
  await retryCompanion.context.close();
});

await record("clarification questions are linked, answerable, skippable and durable", async () => {
  const sourceRows = await request("/api/v1/evidence/" + identity.personId, { token: identity.token });
  assert.equal(sourceRows.status, 200, JSON.stringify(sourceRows.payload));
  const source = sourceRows.payload.find((row) => row.person_id === identity.personId && row.id);
  assert.ok(source, "the clarification journey needs a real saved source in this care record");
  const tag = unique("clarification-source");
  const answerQuestionText = "Who can confirm the care detail " + tag + "?";
  const skipQuestionText = "When was the care detail " + tag + " first noticed?";
  const createQuestion = async (question) => {
    const created = await request("/api/v1/uncertainty/questions", {
      token: identity.token,
      method: "POST",
      body: {
        person_id: identity.personId,
        question,
        subject_type: "person",
        subject_id: identity.personId,
        priority: "medium",
        necessity: "necessary",
        necessity_rationale: "The current care review depends on confirming this detail.",
        intended_answerer_role: "reporting_caregiver",
        evidence_ids: [source.id],
        context: [{
          source_kind: "caregiver_report",
          source_id: source.id,
          source_record_refs: [{ record_type: "evidence", record_id: source.id }],
          necessity_assessment: {
            necessity: "necessary",
            necessity_rationale: "The current care review depends on confirming this detail.",
            decision_dependency: "The current handoff cannot be completed accurately without this answer.",
            evidence_ids: [source.id],
          },
        }],
      },
    });
    assert.equal(created.status, 200, JSON.stringify(created.payload));
    return created.payload;
  };
  const answerQuestion = await createQuestion(answerQuestionText);
  const skipQuestion = await createQuestion(skipQuestionText);
  assert.equal(skipQuestion.status, "open", "a new clarification question must begin open");

  const { context, page } = await createBrowserPage(session, "/workspace/care-continuity");
  // Clarification sits inside the secondary care-record details disclosure.
  // Open that container first; keep the first-screen summary compact.
  const careDetails = page.locator("details.lcr-history-details.lcr-progressive-disclosure").first();
  await careDetails.locator(":scope > summary").click();
  await page.waitForFunction(() => document.querySelector("details.lcr-history-details.lcr-progressive-disclosure")?.open === true);
  const clarificationDetails = page.locator("#lcr-clarification-workflow > details");
  await clarificationDetails.locator(":scope > summary").click();
  await page.waitForFunction(() => document.querySelector("#lcr-clarification-workflow > details")?.open === true);
  await page.getByRole("heading", { name: "Questions to check" }).waitFor({ timeout: 20_000 });
  await page.getByText(answerQuestionText, { exact: true }).first().waitFor({ timeout: 15_000 });
  await page.getByText(answerQuestionText, { exact: true }).first().click();
  await page.getByRole("button", { name: "Add what you know", exact: true }).click();
  const exactAnswer = "I observed this on " + tag + ".";
  const exactProvenance = "I was present and recorded it in the care note.";
  await page.getByLabel("What did you observe or report?").fill(exactAnswer);
  await page.getByLabel("When did you observe this?").fill(exactProvenance);
  await page.getByRole("button", { name: "Save answer", exact: true }).click();
  await page.getByText("Your answer has been saved.", { exact: false }).waitFor({ timeout: 20_000 });

  const answerHistory = await request(
    "/api/v1/uncertainty/questions/" + answerQuestion.id + "/answer-history",
    { token: identity.token },
  );
  assert.equal(answerHistory.status, 200, JSON.stringify(answerHistory.payload));
  assert.equal(answerHistory.payload[0].answer, exactAnswer);
  assert.equal(answerHistory.payload[0].answer_provenance, exactProvenance);
  assert.equal(answerHistory.payload[0].evidence_ids.length, 1);
  // The answer was saved with provenance above. The invariant is that an unlinked answer cannot be promoted; do not couple this check to optional explanatory copy.
  assert.equal(
    await page.getByRole("button", { name: "Save as caregiver update", exact: true }).count(),
    0,
    "an unlinked clarification must not offer a review action that cannot be completed",
  );

  await page.evaluate(() => window.dispatchEvent(new Event("careRecordUpdated")));
  await page.getByText(skipQuestionText, { exact: true }).first().waitFor({ timeout: 15_000 });
  await page.getByText(skipQuestionText, { exact: true }).first().click();
  await page.getByText("You can leave this unanswered if you do not know.", { exact: false }).waitFor({ timeout: 10_000 });
  assert.equal(
    await page.getByRole("button", { name: "I don't know the answer yet", exact: true }).count(),
    0,
    "leaving a question unanswered must not require a status-changing action",
  );

  const questions = await request("/api/v1/uncertainty/questions/" + identity.personId, { token: identity.token });
  assert.equal(questions.status, 200, JSON.stringify(questions.payload));
  assert.equal(
    questions.payload.find((row) => row.id === skipQuestion.id)?.status,
    skipQuestion.status,
    "leaving the question unanswered must preserve its original open status",
  );
  const answeredQuestions = await request(
    "/api/v1/uncertainty/questions/" + identity.personId + "?status=answered",
    { token: identity.token },
  );
  assert.equal(answeredQuestions.status, 200, JSON.stringify(answeredQuestions.payload));
  assert.equal(answeredQuestions.payload.find((row) => row.id === answerQuestion.id)?.status, "answered");
  await page.reload({ waitUntil: "domcontentloaded" });
  // The LCR details and clarification archive intentionally collapse after
  // navigation so the first care screen stays concise. Reopen them explicitly.
  await careDetails.locator(":scope > summary").click();
  await page.waitForFunction(() => document.querySelector("details.lcr-history-details.lcr-progressive-disclosure")?.open === true);
  await clarificationDetails.locator(":scope > summary").click();
  await page.waitForFunction(() => document.querySelector("#lcr-clarification-workflow > details")?.open === true);
  await page.getByRole("heading", { name: "Questions to check" }).waitFor({ timeout: 20_000 });
  await page.getByText(skipQuestionText, { exact: true }).first().waitFor({ timeout: 15_000 });
  await page.getByText("See questions already answered", { exact: true }).click();
  await page.getByRole("button", { name: new RegExp(answerQuestionText) }).click();
  await page.getByText(exactAnswer, { exact: true }).first().waitFor({ timeout: 15_000 });
  await page.getByText(exactProvenance, { exact: false }).first().waitFor({ timeout: 15_000 });
  await page.getByText("Previous answers", { exact: true }).waitFor();
  await verifyMobile(page);
  await context.close();
});

await record("persisted situation evidence review and caregiver trajectory update", async () => {
  assert.ok(dailyCaptureEventId, "situation review needs a persisted source event");
  const situationId = unique("caregiver-situation");
  const seed = String.raw`
import sys
from app.core.database import SessionLocal
from app.models.care import CareEvent
from app.models.change import Situation, SituationState, SituationType

person_id, event_id, situation_id = sys.argv[1:4]
db = SessionLocal()
try:
    event = db.query(CareEvent).filter(
        CareEvent.id == event_id,
        CareEvent.person_id == person_id,
    ).first()
    if event is None:
        raise RuntimeError("The source care event was not found in the scoped care record")
    situation = Situation(
        id=situation_id,
        person_id=person_id,
        situation_type=SituationType.UNKNOWN,
        state=SituationState.ACTIVE,
        title="E2E sleep evidence review",
        description="A caregiver recorded restless sleep and overnight awakenings.",
        signal_ids=[event.id],
        signal_types=["care_event"],
        temporal_start=event.occurred_at,
        temporal_end=event.occurred_at,
        pattern_ids=[],
        change_ids=[],
        confidence=None,
        alternative_interpretations=[],
        context={},
        attention_candidate=False,
        follow_up_candidate=False,
        is_active=True,
    )
    db.add(situation)
    db.commit()
finally:
    db.close()
`;
  execFileSync(
    "python",
    ["-c", seed, identity.personId, dailyCaptureEventId, situationId],
    { cwd: "backend-service/backend", env: process.env, stdio: "pipe" },
  );

  const persisted = await request(
    `/api/v1/change/situations/${identity.personId}`,
    { token: identity.token },
  );
  assert.equal(persisted.status, 200, JSON.stringify(persisted.payload));
  assert.ok(persisted.payload.some((row) => row.id === situationId));

  const detailResponse = await request(
    `/api/v1/change/situations/${encodeURIComponent(identity.personId)}/${encodeURIComponent(situationId)}/detail`,
    { token: identity.token },
  );
  assert.equal(detailResponse.status, 200, JSON.stringify(detailResponse.payload));
  const linkedSource = detailResponse.payload.source_records.find((row) => row.id === dailyCaptureEventId);
  assert.ok(linkedSource, `situation detail must resolve its linked persisted care event; returned sources: ${JSON.stringify(detailResponse.payload.source_records)}`);
  assert.match(linkedSource.excerpt ?? "", /restless sleep and three overnight awakenings/i,
    "the detail API must expose the caregiver-authored source sentence, not only a derived situation summary");

  const { context, page } = await createBrowserPage(session, "/workspace/care-continuity");
  await page.getByRole("button", { name: "View care history", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/workspace/timeline", { timeout: 15_000 });
  await page.getByText("How the care picture has changed", { exact: true }).click();
  await page.getByText("Care topics", { exact: true }).waitFor({ timeout: 20_000 });
  const situationCard = page.locator("article.lcr-timeline-item").filter({
    hasText: "E2E sleep evidence review",
  });
  await situationCard.waitFor({ state: "visible", timeout: 20_000 });
  await situationCard.getByRole("button", { name: "Review related notes and documents", exact: true }).click();
  await situationCard.locator(".lcr-evidence-list")
    .getByText("Caregiver reports restless sleep and three overnight awakenings.", { exact: true })
    .waitFor({ timeout: 15_000 });

  const reason = "The caregiver reports the sleep disruption is worse than the previous night.";
  await situationCard.getByLabel("Status shared by caregiver").selectOption("worsening");
  await situationCard.getByLabel("Reason for this status (required)").fill(reason);
  await situationCard.getByRole("button", { name: "Save status", exact: true }).click();
  const statusHistory = situationCard.locator("details").filter({
    hasText: "Previous status updates (1)",
  });
  await statusHistory.locator(":scope > summary").click();
  await statusHistory.getByText("Caregiver reports worsening", { exact: true }).waitFor();
  await statusHistory.getByText(reason, { exact: true }).waitFor();

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByText("How the care picture has changed", { exact: true })
    .click();
  const reloadedCard = page.locator("article.lcr-timeline-item").filter({
    hasText: "E2E sleep evidence review",
  });
  await reloadedCard.waitFor({ state: "visible", timeout: 20_000 });
  const reloadedHistory = reloadedCard.locator("details").filter({
    hasText: "Previous status updates (1)",
  });
  await reloadedHistory.locator(":scope > summary").click();
  await reloadedHistory.getByText(reason, { exact: true }).waitFor();
  await verifyMobile(page);
  await context.close();
});

await record("13 identity isolation across private care records", async () => {
  assert.ok(dailyCaptureEventId, "identity isolation requires an existing private care event");
  const foreignSession = await newSession("identity isolation");
  const foreignToken = foreignSession.access_token;

  const foreignEvents = await request(`/api/v1/events/${encodeURIComponent(identity.personId)}`, {
    token: foreignToken,
  });
  assert.equal(foreignEvents.status, 403, JSON.stringify(foreignEvents.payload));

  const foreignEvidence = await request(`/api/v1/evidence/${encodeURIComponent(identity.personId)}`, {
    token: foreignToken,
  });
  assert.equal(foreignEvidence.status, 403, JSON.stringify(foreignEvidence.payload));

  const foreignLcr = await request("/api/v1/care-continuity/current-care?limit_per_source=50", {
    token: foreignToken,
  });
  assert.equal(foreignLcr.status, 200, JSON.stringify(foreignLcr.payload));
  assert.equal(
    JSON.stringify(foreignLcr.payload).includes(dailyCaptureEventId),
    false,
    "a different caregiver session must never receive another person's event in its LCR",
  );
});

await record("14 privacy deletion request remains pending until independent review and verified fulfilment", async () => {
  const deletionSession = await newSession("privacy deletion boundary");
  const token = deletionSession.access_token;
  const personId = deletionSession.person.id;

  const submitted = await request("/api/v1/privacy/requests", {
    token,
    method: "POST",
    body: {
      request_type: "deletion",
      authority_basis: "self",
      authority_attested: true,
      note: "Synthetic acceptance test; verify request intake does not delete data automatically.",
    },
  });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.payload));
  assert.equal(submitted.payload.request_type, "deletion");
  assert.equal(submitted.payload.status, "received_pending_authority_review");
  assert.equal(submitted.payload.authority_verified, false);
  assert.equal(submitted.payload.fulfilment_started, false);

  const listed = await request("/api/v1/privacy/requests", { token });
  assert.equal(listed.status, 200, JSON.stringify(listed.payload));
  assert.ok(listed.payload.requests.some((item) => item.id === submitted.payload.id));

  const stillPresent = await request(`/api/v1/persons/${encodeURIComponent(personId)}`, { token });
  assert.equal(stillPresent.status, 200, JSON.stringify(stillPresent.payload));
});



await record("15 synthetic privacy deletion erases the caregiver record and original document bytes", async () => {
  const deletionSession = await newSession("verified privacy deletion");
  const token = deletionSession.access_token;
  const personId = deletionSession.person.id;
  const caregiverId = deletionSession.caregiver.id;
  const evidenceForm = new FormData();
  evidenceForm.append("person_id", personId);
  evidenceForm.append("caregiver_id", caregiverId);
  evidenceForm.append("evidence_type", "document");
  evidenceForm.append(
    "file",
    new Blob(["Synthetic deletion verification record. This file must be erased with the care record."], { type: "text/plain" }),
    "synthetic-privacy-deletion.txt",
  );
  const uploaded = await request("/api/v1/upload", { token, method: "POST", form: evidenceForm });
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.payload));
  const evidenceId = uploaded.payload.evidence_id;
  assert.ok(evidenceId, "the synthetic upload must have a persisted evidence identifier");

  const privacyBrowser = await createBrowserPage(deletionSession, "/workspace/settings");
  const privacySection = privacyBrowser.page.locator("#settings-privacy:visible");
  await privacySection.waitFor({ state: "visible", timeout: 20_000 });
  const privacyDisclosure = privacySection.locator(":scope > summary");
  const privacyIsOpen = await privacySection.evaluate((element) =>
    element instanceof HTMLDetailsElement && element.open
  );
  if (!privacyIsOpen) await privacyDisclosure.click();
  await privacySection.evaluate(async (element) => {
    if (!(element instanceof HTMLDetailsElement)) throw new Error("Privacy settings must use a disclosure section");
    if (!element.open) throw new Error("Privacy settings disclosure did not open after user interaction");
  });
  const authoritySelect = privacySection.locator("#erasure-authority");
  await authoritySelect.waitFor({ state: "visible", timeout: 10_000 });
  await authoritySelect.scrollIntoViewIfNeeded();
  await authoritySelect.selectOption("self");
  await privacyBrowser.page.getByLabel(/I confirm that the authority information above is accurate/).check();
  const submitErasure = privacyBrowser.page.getByRole("button", { name: "Submit care-record erasure request", exact: true });
  await submitErasure.click();
  await privacyBrowser.page.getByText("Request received. Reference:", { exact: false }).waitFor({ timeout: 20_000 });
  await privacyBrowser.page.getByText("This is a request only.", { exact: false }).waitFor();

  const requestList = await request("/api/v1/privacy/requests", { token });
  assert.equal(requestList.status, 200, JSON.stringify(requestList.payload));
  const deletionRequests = requestList.payload.requests.filter((item) => item.request_type === "deletion");
  assert.equal(deletionRequests.length, 1, "the Settings flow must persist one care-record erasure request");
  const requestId = deletionRequests[0].id;
  assert.equal(deletionRequests[0].status, "received_pending_authority_review");

  const duplicate = await request("/api/v1/privacy/requests", {
    token,
    method: "POST",
    body: {
      request_type: "deletion",
      authority_basis: "self",
      authority_attested: true,
    },
  });
  assert.equal(duplicate.status, 409, JSON.stringify(duplicate.payload));
  assert.equal(duplicate.payload.detail.code, "deletion_request_already_open");
  assert.equal(duplicate.payload.detail.request.id, requestId);

  const privacyHistoryResponsePromise = privacyBrowser.page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === "/api/v1/privacy/requests" && response.request().method() === "GET";
  }, { timeout: 20_000 });
  await privacyBrowser.page.reload({ waitUntil: "domcontentloaded" });
  const privacyHistoryResponse = await privacyHistoryResponsePromise;
  const privacyHistoryPayload = await privacyHistoryResponse.json();
  assert.equal(privacyHistoryResponse.status(), 200, JSON.stringify(privacyHistoryPayload));
  assert.ok(
    privacyHistoryPayload.requests?.some((item) => item.id === requestId),
    `Reloaded browser session did not retrieve its persisted erasure request. Payload=${JSON.stringify(privacyHistoryPayload)}; fetchTrace=${JSON.stringify(await privacyBrowser.page.evaluate(() => window.__solenosE2EFetchTrace ?? []))}`,
  );
  await privacyBrowser.page.getByText("Loading previous requests…", { exact: true }).waitFor({ state: "hidden", timeout: 20_000 });
  const privacyIsOpenAfterReload = await privacySection.evaluate((element) =>
    element instanceof HTMLDetailsElement && element.open
  );
  if (!privacyIsOpenAfterReload) await privacyDisclosure.click();
  await privacySection.evaluate((element) => {
    if (!(element instanceof HTMLDetailsElement) || !element.open) {
      throw new Error("Privacy settings disclosure must be reopened after reload before checking its contents");
    }
  });
  await privacySection.getByText("Request history", { exact: true }).waitFor({ state: "visible", timeout: 20_000 });
  await privacySection.getByText("You already have an erasure request awaiting review.", { exact: false }).waitFor({ state: "visible" });
  assert.equal(await submitErasure.isDisabled(), true, "an open erasure request must block duplicate UI submission after reload");
  await privacyBrowser.context.close();

  const reviewerToken = process.env.SOLENOS_PRIVACY_REVIEWER_TOKEN;
  const deletionReviewerToken = process.env.SOLENOS_PRIVACY_DELETION_REVIEWER_TOKEN;
  assert.ok(reviewerToken && reviewerToken.length >= 32, "CI primary privacy reviewer must be configured");
  assert.ok(deletionReviewerToken && deletionReviewerToken.length >= 32, "CI independent deletion reviewer must be configured");
  assert.notEqual(reviewerToken, deletionReviewerToken);

  const reviewed = await request(`/api/v1/privacy/requests/${requestId}/review`, {
    method: "POST",
    body: {
      decision: "approve",
      review_basis: "Synthetic test record; authority evidence checked for the CI-only session.",
      authority_evidence_checked: "CI generated the record and verified its synthetic self-authority.",
    },
    extraHeaders: { "X-SolenOS-Privacy-Reviewer-Token": reviewerToken },
  });
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.payload));
  assert.equal(reviewed.payload.status, "approved_pending_fulfilment_assessment");
  assert.equal(reviewed.payload.fulfilment_started, false);

  const fulfilled = await request(`/api/v1/privacy/requests/${requestId}/fulfil-deletion`, {
    method: "POST",
    body: {
      backup_erasure_verified: true,
      backup_retention_evidence: "The CI PostgreSQL service is ephemeral, isolated to this workflow, and destroyed at workflow completion; no external backup is configured.",
    },
    extraHeaders: { "X-SolenOS-Privacy-Deletion-Reviewer-Token": deletionReviewerToken },
  });
  assert.equal(fulfilled.status, 200, JSON.stringify(fulfilled.payload));
  assert.equal(fulfilled.payload.status, "fulfilled");
  assert.equal(fulfilled.payload.fulfilment.operation, "deletion");
  assert.equal(fulfilled.payload.idempotent_replay, false);

  const replay = await request(`/api/v1/privacy/requests/${requestId}/fulfil-deletion`, {
    method: "POST",
    body: {
      backup_erasure_verified: true,
      backup_retention_evidence: "The CI PostgreSQL service is ephemeral, isolated to this workflow, and destroyed at workflow completion; no external backup is configured.",
    },
    extraHeaders: { "X-SolenOS-Privacy-Deletion-Reviewer-Token": deletionReviewerToken },
  });
  assert.equal(replay.status, 200, JSON.stringify(replay.payload));
  assert.equal(replay.payload.idempotent_replay, true);
  assert.equal(replay.payload.fulfilment.receipt_id, fulfilled.payload.fulfilment.receipt_id);

  const revoked = await request(`/api/v1/persons/${encodeURIComponent(personId)}`, { token });
  assert.equal(revoked.status, 401, "the deleted caregiver session must no longer authenticate");

  const verification = JSON.parse(execFileSync("python", ["-c", `
import json, os
from sqlalchemy import create_engine, text
engine = create_engine(os.environ["DATABASE_URL"])
params = {
    "person_id": os.environ["SOLENOS_DELETE_TEST_PERSON_ID"],
    "caregiver_id": os.environ["SOLENOS_DELETE_TEST_CAREGIVER_ID"],
    "evidence_id": os.environ["SOLENOS_DELETE_TEST_EVIDENCE_ID"],
    "request_id": os.environ["SOLENOS_DELETE_TEST_REQUEST_ID"],
    "receipt_id": os.environ["SOLENOS_DELETE_TEST_RECEIPT_ID"],
}
with engine.connect() as connection:
    row = connection.execute(text("""
        SELECT
          (SELECT COUNT(*) FROM persons WHERE id = :person_id) AS persons_remaining,
          (SELECT COUNT(*) FROM caregivers WHERE id = :caregiver_id) AS caregivers_remaining,
          (SELECT COUNT(*) FROM anonymous_sessions WHERE person_id = :person_id OR caregiver_id = :caregiver_id) AS sessions_remaining,
          (SELECT COUNT(*) FROM care_events WHERE person_id = :person_id) AS events_remaining,
          (SELECT COUNT(*) FROM evidence WHERE id = :evidence_id OR person_id = :person_id) AS evidence_remaining,
          (SELECT COUNT(*) FROM evidence_uploads WHERE evidence_id = :evidence_id) AS upload_bytes_remaining,
          (SELECT COUNT(*) FROM data_subject_requests
             WHERE id = :request_id AND request_status = 'fulfilled'
               AND person_id IS NULL AND caregiver_id IS NULL
               AND metadata->'fulfilment'->>'operation' = 'deletion') AS redacted_receipts,
          (SELECT COUNT(*) FROM audit_log_events
             WHERE target_id = :receipt_id AND action = 'privacy_request.deletion_fulfilled') AS deletion_audit_receipts
    """), params).mappings().one()
    print(json.dumps(dict(row)))
`], {
    encoding: "utf8",
    env: {
      ...process.env,
      SOLENOS_DELETE_TEST_PERSON_ID: personId,
      SOLENOS_DELETE_TEST_CAREGIVER_ID: caregiverId,
      SOLENOS_DELETE_TEST_EVIDENCE_ID: evidenceId,
      SOLENOS_DELETE_TEST_REQUEST_ID: requestId,
      SOLENOS_DELETE_TEST_RECEIPT_ID: fulfilled.payload.fulfilment.receipt_id,
    },
  }));
  for (const key of [
    "persons_remaining",
    "caregivers_remaining",
    "sessions_remaining",
    "events_remaining",
    "evidence_remaining",
    "upload_bytes_remaining",
  ]) assert.equal(verification[key], 0, `privacy deletion left ${key}: ${JSON.stringify(verification)}`);
  assert.equal(verification.redacted_receipts, 1, JSON.stringify(verification));
  assert.equal(verification.deletion_audit_receipts, 1, JSON.stringify(verification));
});

await record("16 clearing this device revokes the session and removes SolenOS browser state only", async () => {
  const cleanupSession = await newSession("local device cleanup");
  const cleanupIdentity = auth(cleanupSession);
  const { context, page } = await createBrowserPage(cleanupSession, "/workspace/settings");
  const privacySettings = page.locator("#settings-privacy");
  await privacySettings.waitFor({ state: "visible", timeout: 20_000 });
  const privacySettingsOpen = await privacySettings.evaluate((element) =>
    element instanceof HTMLDetailsElement && element.open
  );
  if (!privacySettingsOpen) await privacySettings.locator(":scope > summary").click();
  await privacySettings.evaluate((element) => {
    if (!(element instanceof HTMLDetailsElement) || !element.open) {
      throw new Error("Privacy settings must be open before checking local device cleanup");
    }
  });
  const clearDeviceButton = privacySettings.getByRole("button", { name: "Clear saved information from this device", exact: true });
  await clearDeviceButton.waitFor({ state: "visible", timeout: 10_000 });
  await page.evaluate(async () => {
    localStorage.setItem("solenos:daily-care:last-opened:synthetic:caregiver", "synthetic");
    localStorage.setItem("unrelated-test-key", "preserve");
    sessionStorage.setItem("temporary-test-key", "clear");
    const database = await new Promise((resolve, reject) => {
      const open = indexedDB.open("solenos-durable-write-queue", 1);
      open.onupgradeneeded = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains("writes")) db.createObjectStore("writes", { keyPath: "id" });
        if (!db.objectStoreNames.contains("keys")) db.createObjectStore("keys", { keyPath: "id" });
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const transaction = database.transaction(["writes", "keys"], "readwrite");
    transaction.objectStore("writes").put({ id: "synthetic-settings-unsent-update" });
    transaction.objectStore("keys").put({ id: "settings-device-encryption-key" });
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();
  });
  await clearDeviceButton.click();
  await privacySettings.getByRole("alert").filter({ hasText: "unsent updates saved only in this browser" }).waitFor({ timeout: 5_000 });
  await privacySettings.getByRole("button", { name: "Clear now", exact: true }).click();
  await page.getByText("Saved SolenOS information, unsent updates and this browser's push subscription were cleared.", { exact: true }).waitFor({ timeout: 10_000 });

  const remaining = await page.evaluate(async () => ({
    solenosKeys: Object.keys(localStorage).filter((key) => key.startsWith("solenos_") || key.startsWith("solenos:")),
    deletionMarker: localStorage.getItem("solenos_anonymous_session_revoked"),
    onboarding: localStorage.getItem("onboarding_complete"),
    unrelated: localStorage.getItem("unrelated-test-key"),
    sessionStorageCount: sessionStorage.length,
    indexedDatabaseNames: (await indexedDB.databases()).map((database) => database.name),
  }));
  assert.deepEqual(remaining.solenosKeys, ["solenos_anonymous_session_revoked"], JSON.stringify(remaining));
  assert.ok(remaining.deletionMarker, "device cleanup must retain a local tombstone that blocks silent record recreation");
  assert.equal(remaining.onboarding, null, JSON.stringify(remaining));
  assert.equal(remaining.unrelated, "preserve", JSON.stringify(remaining));
  assert.equal(remaining.sessionStorageCount, 0, JSON.stringify(remaining));
  assert.ok(!remaining.indexedDatabaseNames.includes("solenos-durable-write-queue"),
    "settings device cleanup must remove queued offline submissions and the encryption key");

  const revoked = await request(`/api/v1/persons/${encodeURIComponent(cleanupIdentity.personId)}`, { token: cleanupIdentity.token });
  assert.equal(revoked.status, 401, "clearing the device must revoke the server-issued anonymous session");
  await page.waitForURL((url) => url.pathname === "/start", { timeout: 10_000 });
  await context.close();
});


await record("17 saved Care History review actions preserve caregiver choice on mobile", async () => {
  const reviewSession = await newSession("suggested detail review UI");
  const { context, page, pageErrors } = await createBrowserPage(
    reviewSession,
    "/workspace/daily-care",
    { width: 390, height: 844 },
  );
  const analysisId = "e2e-review-analysis";
  const candidates = [
    { subject: "sleep", observation: "Mum slept poorly last night.", source_quote: "Mum slept poorly last night.", review_status: "pending_review" },
    { subject: "appetite", observation: "Mum ate very little at lunch.", source_quote: "Mum ate very little at lunch.", review_status: "pending_review" },
    { subject: "mood", observation: "Mum seemed unsettled this morning.", source_quote: "Mum seemed unsettled this morning.", review_status: "pending_review" },
  ];
  const decisions = [];
  await page.route("**/api/v1/care-continuity/current-care**", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ items: [{
      id: "e2e-daily-care-source",
      title: "Daily Care update",
      description: "A saved update is ready for review.",
      source_type: "caregiver_report",
      event_type: "natural_language_update",
    }] }),
  }));
  await page.route("**/api/v1/daily-care/intelligence/history**", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      records: [{
        id: "e2e-daily-care-source",
        source_id: "e2e-daily-care-source",
        source_type: "care_event",
        title: "Daily Care update",
        description: "A saved update is ready for review.",
        event_type: "natural_language_update",
        recorded_at: new Date().toISOString(),
        capture_processing: {
          analysis_id: analysisId,
          extraction_status: "available",
          job_status: "completed",
          review_required: true,
          message: "Your original note is saved. Check these details before adding them to your Care Record.",
        },
      }],
      page: { has_more: false },
    }),
  }));
  await page.route("**/api/v1/open-loops**", (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }),
  }));
  await page.route("**/api/v1/notifications**", (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }),
  }));
  await page.route("**/api/v1/documents/status**", (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }),
  }));
  await page.route(`**/api/v1/capture/analyses/${analysisId}**`, async (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({
        status: 200, contentType: "application/json",
        body: JSON.stringify({ analysis_id: analysisId, extraction_status: "available", candidates: { observations: candidates }, review_required: true }),
      });
    }
    const body = route.request().postDataJSON();
    const candidate = candidates[body.candidate_index];
    assert.ok(candidate, "review action must address an existing candidate");
    assert.equal(body.expected_source_quote, candidate.source_quote ?? "");
    assert.equal(body.expected_subject, candidate.subject ?? "");
    assert.equal(body.expected_observation, candidate.observation ?? "");
    assert.equal(body.expected_corrected_subject, candidate.corrected_subject ?? "");
    assert.equal(body.expected_corrected_observation, candidate.corrected_observation ?? "");
    decisions.push({ ...body });
    if (body.decision === "correct") {
      candidate.corrected_subject = body.corrected_subject;
      candidate.corrected_observation = body.corrected_observation;
      candidate.review_status = "corrected_pending_approval";
    } else if (body.decision === "accept") {
      candidate.review_status = "accepted_by_caregiver";
    } else {
      candidate.review_status = "rejected_by_caregiver";
    }
    return route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({
        analysis_id: analysisId,
        candidate: { ...candidate },
        review_decision: body.decision,
        written_to_lcr: body.decision === "accept",
        message: body.decision === "accept"
          ? "The reviewed detail was added to the care record."
          : body.decision === "correct"
            ? "Correction saved. It still needs approval before it becomes part of the care record."
            : "Suggestion dismissed. No care-record detail was added.",
      }),
    });
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Updates to check", exact: true }).waitFor({ timeout: 20_000 });
  await page.getByRole("button", { name: "Review suggested details", exact: true }).click();
  const review = page.getByRole("region", { name: "Review suggested care details" });
  await review.waitFor({ state: "visible", timeout: 10_000 });
  await review.getByRole("button", { name: "Close review", exact: true }).click();
  await page.goto(new URL("/workspace/timeline", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Care history", exact: true }).waitFor({ timeout: 20_000 });
  await page.locator(".timeline-event-toggle").first().click();
  await page.getByRole("button", { name: "Review suggested details", exact: true }).click();
  await review.waitFor({ state: "visible", timeout: 10_000 });
  await review.getByText("From your note", { exact: true }).first().waitFor();
  await review.getByRole("button", { name: "Accept and add to care record", exact: true }).nth(0).click();
  await review.getByText("Accepted and added to the care record", { exact: true }).waitFor();
  await review.getByRole("button", { name: "Correct", exact: true }).nth(0).click();
  const subject = review.getByRole("textbox", { name: "Suggested detail subject 2", exact: true });
  await subject.fill("Eating");
  await review.getByRole("textbox", { name: "Suggested detail observation 2", exact: true }).fill("Mum ate a small amount at lunch.");
  await review.getByRole("button", { name: "Save correction", exact: true }).click();
  await review.getByText("Correction saved — waiting for approval", { exact: true }).waitFor();
  await review.getByText("Correction saved. It still needs approval before it becomes part of the care record.", { exact: true }).waitFor();
  const thirdCandidate = review.locator("article").nth(2);
  await thirdCandidate.getByRole("button", { name: "Correct", exact: true }).click();
  await thirdCandidate.getByRole("textbox", { name: "Suggested detail subject 3", exact: true }).fill("Unsaved subject change");
  await thirdCandidate.getByRole("textbox", { name: "Suggested detail observation 3", exact: true }).fill("Unsaved observation change.");
  await thirdCandidate.getByRole("button", { name: "Cancel", exact: true }).click();
  await thirdCandidate.getByText("mood", { exact: true }).waitFor();
  await thirdCandidate.getByText("Mum seemed unsettled this morning.", { exact: true }).first().waitFor();
  await thirdCandidate.getByRole("button", { name: "Dismiss", exact: true }).click();
  await thirdCandidate.getByText("Dismissed", { exact: true }).waitFor();
  assert.deepEqual(decisions.map((item) => item.decision), ["accept", "correct", "reject"]);
  assert.equal(decisions[1].corrected_subject, "Eating");
  assert.equal(decisions[1].corrected_observation, "Mum ate a small amount at lunch.");
  assert.equal(candidates[1].review_status, "corrected_pending_approval", "correction must not silently become an accepted LCR item");
  assert.equal(candidates[2].review_status, "rejected_by_caregiver", "dismissal must remain distinct from acceptance");
  await verifyMobile(page);
  assert.deepEqual(pageErrors, [], `suggested-detail review must not throw browser errors: ${JSON.stringify(pageErrors)}`);
  await context.close();
});

await record("Care disagreement with no saved evidence explains the missing choice and blocks partial resolution", async () => {
  const emptyChoiceSession = await newSession("Empty evidence choice");
  const emptyChoiceIdentity = auth(emptyChoiceSession);
  const createdConflict = await request("/api/v1/uncertainty/contradictions", {
    token: emptyChoiceIdentity.token,
    method: "POST",
    body: {
      person_id: emptyChoiceIdentity.personId,
      subject_type: "care_record",
      subject_id: unique("empty-evidence-care-detail"),
      field: "care detail",
      description: "Two saved reports need to be compared.",
    },
  });
  assert.equal(createdConflict.status, 200, JSON.stringify(createdConflict.payload));
  const evidence = await request("/api/v1/care-continuity/evidence?limit=100", { token: emptyChoiceIdentity.token });
  assert.equal(evidence.status, 200, JSON.stringify(evidence.payload));
  assert.ok(Array.isArray(evidence.payload), JSON.stringify(evidence.payload));
  assert.equal(evidence.payload.length, 0, "the isolated care record has no saved notes or documents");

  const { context, page, pageErrors } = await createBrowserPage(emptyChoiceSession, "/workspace/care-continuity", { width: 390, height: 844 });
  await page.getByText("Sources of care information", { exact: true }).click();
  await page.getByText("Check a care detail against the original information", { exact: true }).click();
  await page.getByText("There are no saved care details to review yet. Add a care update first; it will appear here when it is saved to your Care Record.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Add a care update", exact: true }).getAttribute("href"), "/workspace");
  await page.getByRole("link", { name: "What are we unsure about?", exact: true }).click();
  await page.getByRole("heading", { name: "What are we unsure about?", exact: true }).waitFor({ timeout: 15_000 });
  await page.getByRole("heading", { name: "When information differs", exact: true }).waitFor({ timeout: 15_000 });
  await page.getByText("No notes or documents are saved yet. Add one before marking this disagreement as resolved or partly resolved. SolenOS will not create supporting evidence on your behalf.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Open Documents to add a note or document", exact: true }).getAttribute("href"), "/workspace/documents");
  await page.getByRole("button", { name: "Refresh saved items", exact: true }).click();
  await page.getByText("No notes or documents are saved yet. Add one before marking this disagreement as resolved or partly resolved. SolenOS will not create supporting evidence on your behalf.", { exact: true }).waitFor();
  const saveReview = page.getByRole("button", { name: "Save review", exact: true });
  await page.getByLabel("What did you find?").selectOption("resolved");
  assert.equal(await saveReview.isDisabled(), true,
    "a full resolution cannot be saved without supporting evidence");
  await page.getByLabel("What did you find?").selectOption("partially_resolved");
  assert.equal(await saveReview.isDisabled(), true,
    "a partial resolution cannot be saved without supporting evidence");
  assert.deepEqual(pageErrors, [], "an empty evidence list and its recovery action must not throw browser errors");
  await verifyMobile(page);
  await context.close();
});

await record("Claim review with a saved care detail but no source evidence explains the empty choice", async () => {
  const emptyEvidenceSession = await newSession("Claim review without evidence");
  const emptyEvidenceIdentity = auth(emptyEvidenceSession);
  const reportedValue = `Caregiver report ${randomUUID()}`;
  const claim = await request("/api/v1/care-continuity/assertions", {
    token: emptyEvidenceIdentity.token,
    method: "POST",
    body: {
      subject_type: "person",
      subject_id: emptyEvidenceIdentity.personId,
      field: "caregiver_reported_routine",
      assertion_kind: "current_state",
      epistemic_state: "reported",
      asserted_value: reportedValue,
      source_label: "Caregiver report",
      source_text: reportedValue,
      person_id: emptyEvidenceIdentity.personId,
    },
  });
  assert.equal(claim.status, 201, JSON.stringify(claim.payload));
  const evidence = await request("/api/v1/care-continuity/evidence?limit=100", { token: emptyEvidenceIdentity.token });
  assert.equal(evidence.status, 200, JSON.stringify(evidence.payload));
  assert.equal(evidence.payload.length, 0, "the isolated record has a care detail but no supporting notes or documents");

  const { context, page, pageErrors } = await createBrowserPage(emptyEvidenceSession, "/workspace/care-continuity", { width: 390, height: 844 });
  await page.getByText("Sources of care information", { exact: true }).click();
  await page.getByText("Check a care detail against the original information", { exact: true }).click();
  await page.getByRole("heading", { name: "Check the information behind a care detail", exact: true }).waitFor({ timeout: 15_000 });
  await page.getByText("There is no other saved care detail to connect yet.", { exact: false }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Connect these details", exact: true }).isDisabled(), true,
    "a relationship cannot be created when the record contains only one care detail");
  await page.getByText("No saved notes or documents are available to support this review. Add the source first; SolenOS will not create evidence on your behalf.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Open Documents to add a note or document", exact: true }).getAttribute("href"), "/workspace/documents");
  await page.getByRole("button", { name: "Refresh saved items", exact: true }).click();
  await page.getByText("No saved notes or documents are available to support this review. Add the source first; SolenOS will not create evidence on your behalf.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Save review", exact: true }).isDisabled(), true,
    "a claim assessment cannot be submitted without source evidence");
  await verifyMobile(page);
  assert.deepEqual(pageErrors, [], "the claim-review empty state and recovery action must not throw browser errors");
  await context.close();
});

const assertTaskHydrationClean = (result, label) => {
  const hydrationErrors = result.consoleErrors.filter(message => /hydration|server rendered html|text content does not match|did not match/i.test(message));
  assert.deepEqual(result.pageErrors, [], label + ": no browser runtime errors");
  assert.deepEqual(hydrationErrors, [], label + ": no hydration mismatch warnings");
};

{
  const unsavedQuick = await createBrowserPage(
    session,
    "/workspace/daily-care",
    { width: 390, height: 844 },
  );
  try {
    const reporterDetails = unsavedQuick.page.locator("details.natural-daily-update-reporter-details");
    await reporterDetails.waitFor({ state: "visible", timeout: 20_000 });
    assert.equal(await reporterDetails.evaluate(element => element.open), false, "optional reporter metadata stays out of the initial quick-capture view");
    await reporterDetails.locator("summary").click();
    await unsavedQuick.page.getByLabel("Who originally noticed or reported this?").waitFor({ state: "visible" });
    const updateField = unsavedQuick.page.locator("textarea").first();
    await updateField.waitFor({ state: "visible", timeout: 20_000 });
    const unsavedText = "Task-switch guard check " + randomUUID();
    await updateField.fill(unsavedText);
    await unsavedQuick.page.getByLabel("When did this happen?").selectOption("exact");
    await unsavedQuick.page.getByLabel("Date and time it happened").fill("2026-12-27T09:30");
    await unsavedQuick.page.getByText("Switch to another care task", { exact: true }).click();
    const dismissWarning = unsavedQuick.page.waitForEvent("dialog").then(async dialog => {
      assert.match(dialog.message(), /unsaved changes in this task/i);
      await dialog.dismiss();
    });
    await unsavedQuick.page.getByRole("link", { name: "Prepare for an appointment", exact: true }).click();
    await dismissWarning;
    assert.match(unsavedQuick.page.url(), /\/workspace\/daily-care(?:$|\?)/, "cancelling task navigation keeps the caregiver in the current task");
    assert.equal(await updateField.inputValue(), unsavedText, "cancelling task navigation preserves the unsaved text");
    assert.equal(await unsavedQuick.page.getByLabel("Date and time it happened").inputValue(), "2026-12-27T09:30", "cancelling task navigation preserves the event time and its precision");
    const acceptWarning = unsavedQuick.page.waitForEvent("dialog").then(dialog => dialog.accept());
    await unsavedQuick.page.getByRole("link", { name: "Prepare for an appointment", exact: true }).click();
    await acceptWarning;
    await unsavedQuick.page.waitForURL(/\/workspace\/appointments(?:$|\?)/, { timeout: 20_000 });
    await unsavedQuick.page.goBack();
    await unsavedQuick.page.waitForURL(/\/workspace\/daily-care(?:$|\?)/, { timeout: 20_000 });
    const browserBackText = "Browser-back guard check " + randomUUID();
    await unsavedQuick.page.locator("textarea").first().fill(browserBackText);
    const cancelBrowserForward = unsavedQuick.page.waitForEvent("dialog").then(async dialog => {
      assert.match(dialog.message(), /unsaved changes in this task/i);
      await dialog.dismiss();
    });
    await unsavedQuick.page.goForward();
    await cancelBrowserForward;
    await unsavedQuick.page.waitForFunction(() => location.pathname === "/workspace/daily-care", null, { timeout: 20_000 });
    assert.equal(await unsavedQuick.page.locator("textarea").first().inputValue(), browserBackText, "cancelling browser-forward navigation preserves the unsaved care update");
    assert.deepEqual(unsavedQuick.pageErrors, [], "task switching with an unsaved-change warning must not throw browser errors");
  } finally {
    await unsavedQuick.context.close();
  }

  const adaptiveQuick = await createBrowserPage(
    session,
    "/workspace/daily-care",
    { width: 390, height: 844 },
    { taskContext: { quickUpdateMode: "photo", appointmentStage: "during" } },
  );
  try {
    await adaptiveQuick.page.getByRole("heading", { name: "Add a photograph", exact: true }).waitFor({ timeout: 20_000 });
    await adaptiveQuick.page.getByText("Switch to another care task", { exact: true }).click();
    await adaptiveQuick.page.getByRole("link", { name: "Prepare for an appointment", exact: true }).click();
    await adaptiveQuick.page.waitForURL("**/workspace/appointments", { timeout: 20_000 });
    await adaptiveQuick.page.waitForFunction(
      () => document.querySelector(".guided-stages button[aria-pressed='true']")?.textContent?.trim() === "During",
      null,
      { timeout: 20_000 },
    );
    await adaptiveQuick.page.getByText("Switch to another care task", { exact: true }).click();
    await adaptiveQuick.page.getByRole("link", { name: "Add a care update", exact: true }).click();
    await adaptiveQuick.page.waitForURL("**/workspace/daily-care", { timeout: 20_000 });
    await adaptiveQuick.page.getByRole("heading", { name: "Add a photograph", exact: true }).waitFor({ timeout: 20_000 });
    assertTaskHydrationClean(adaptiveQuick, "quick-update and appointment round-trip");
  } finally {
    await adaptiveQuick.context.close();
  }

  const adaptiveEvidence = await createBrowserPage(
    session,
    "/workspace/care-continuity/clarification",
    { width: 390, height: 844 },
    { taskContext: { evidenceOriginalsOpen: true } },
  );
  try {
    const originals = adaptiveEvidence.page.locator("details.lcr-question-view__details");
    await originals.waitFor({ timeout: 20_000 });
    await adaptiveEvidence.page.waitForFunction(() => document.querySelector("details.lcr-question-view__details")?.open === true, null, { timeout: 20_000 });
    assertTaskHydrationClean(adaptiveEvidence, "evidence restoration");
  } finally {
    await adaptiveEvidence.context.close();
  }

  const adaptiveAppointment = await createBrowserPage(
    session,
    "/workspace/appointments",
    { width: 390, height: 844 },
    { taskContext: { appointmentStage: "during" } },
  );
  try {
    await adaptiveAppointment.page.waitForFunction(
      () => document.querySelector(".guided-stages button[aria-pressed='true']")?.textContent?.trim() === "During",
      null,
      { timeout: 20_000 },
    );
    assertTaskHydrationClean(adaptiveAppointment, "appointment restoration");
  } finally {
    await adaptiveAppointment.context.close();
  }

  const adaptiveHandoff = await createBrowserPage(
    session,
    "/workspace/handoffs",
    { width: 390, height: 844 },
    { taskContext: {
      handoffPreparePurpose: "hospital_discharge",
      handoffPrepareAudience: "professional",
      handoffPrepareWindowDays: "60",
    } },
  );
  try {
    await adaptiveHandoff.page.waitForFunction(() => {
      const form = Array.from(document.querySelectorAll("form")).find(item => item.textContent?.includes("Who is this summary for?"));
      const selects = form ? Array.from(form.querySelectorAll("select")) : [];
      return selects[0]?.value === "professional" && selects[1]?.value === "hospital_discharge" && selects[2]?.value === "60";
    }, null, { timeout: 20_000 });
    assertTaskHydrationClean(adaptiveHandoff, "handoff restoration");
  } finally {
    await adaptiveHandoff.context.close();
  }
}


const attentionQueueSession = await newSession("unified daily attention queue pagination");
const attentionQueueIdentity = auth(attentionQueueSession);
const attentionQueueTitles = [];
for (let index = 0; index < 31; index += 1) {
  const title = `Daily queue pagination responsibility ${String(index).padStart(2, "0")}`;
  const created = await request("/api/v1/open-loops", {
    token: attentionQueueIdentity.token,
    method: "POST",
    body: {
      loop_type: "follow_up",
      title,
      description: "A caregiver-recorded follow-up created to verify the unified daily attention queue.",
      uncertainty: "unknown",
      source_type: "caregiver_report",
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.payload));
  attentionQueueTitles.push(title);
}
const attentionQueueReminderTitle = "Daily queue completion test reminder";
const attentionQueueReminder = await request("/api/v1/reminders", {
  token: attentionQueueIdentity.token,
  method: "POST",
  body: {
    person_id: attentionQueueIdentity.personId,
    title: attentionQueueReminderTitle,
    note: "This reminder is assigned to the current caregiver for the daily queue completion journey.",
    due_at: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
    assigned_to_caregiver_id: attentionQueueIdentity.caregiverId,
  },
});
assert.equal(attentionQueueReminder.status, 201, JSON.stringify(attentionQueueReminder.payload));
const attentionQueueReminderId = attentionQueueReminder.payload.id;
const attentionQueueApi = await request("/api/v1/open-loops/attention-queue?limit=100&offset=0", {
  token: attentionQueueIdentity.token,
});
assert.equal(attentionQueueApi.status, 200, JSON.stringify(attentionQueueApi.payload));
assert.ok(attentionQueueTitles.every((title) => attentionQueueApi.payload.items.some((item) => item.title === title)),
  "all persisted responsibilities must be represented in the merged attention queue before browser pagination");

const attentionQueueBrowser = await createBrowserPage(
  attentionQueueSession,
  "/workspace",
  { width: 390, height: 844 },
);
try {
  await attentionQueueBrowser.page.getByRole("heading", { name: "What needs attention" }).waitFor({ timeout: 20_000 });
  await attentionQueueBrowser.page.getByText(new RegExp(`^${attentionQueueApi.payload.count} outstanding items`)).waitFor({ timeout: 20_000 });
  await attentionQueueBrowser.page.getByText(attentionQueueTitles[0], { exact: true }).waitFor({ timeout: 20_000 });
  await attentionQueueBrowser.page.getByRole("button", { name: "Load more" }).waitFor({ timeout: 20_000 });
  assert.equal(await attentionQueueBrowser.page.getByText(attentionQueueTitles[30], { exact: true }).count(), 0,
    "the final persisted responsibility must not appear before the first page is expanded");

  const reminderCard = attentionQueueBrowser.page.locator("li").filter({ hasText: attentionQueueReminderTitle });
  await reminderCard.getByRole("button", { name: "Complete", exact: true }).click();
  await reminderCard.waitFor({ state: "detached", timeout: 20_000 });
  await attentionQueueBrowser.page.getByText(new RegExp("^31 outstanding items")).waitFor({ timeout: 20_000 });
  const savedReminders = await request(`/api/v1/reminders/${attentionQueueIdentity.personId}`, {
    token: attentionQueueIdentity.token,
  });
  assert.equal(savedReminders.status, 200, JSON.stringify(savedReminders.payload));
  assert.equal(savedReminders.payload.find((item) => item.id === attentionQueueReminderId)?.status, "completed",
    "the queue completion action must persist the reminder lifecycle transition in the backend");
  const queueAfterReminderCompletion = await request("/api/v1/open-loops/attention-queue?limit=100&offset=0", {
    token: attentionQueueIdentity.token,
  });
  assert.equal(queueAfterReminderCompletion.status, 200, JSON.stringify(queueAfterReminderCompletion.payload));
  assert.equal(queueAfterReminderCompletion.payload.count, 31);
  assert.ok(!queueAfterReminderCompletion.payload.items.some((item) => item.source === "care_reminder" && item.id === attentionQueueReminderId),
    "completed reminders must disappear from the outstanding attention queue");

  await attentionQueueBrowser.page.getByRole("button", { name: "Load more" }).click();
  await attentionQueueBrowser.page.getByText(attentionQueueTitles[30], { exact: true }).waitFor({ timeout: 20_000 });
  assert.deepEqual(attentionQueueBrowser.pageErrors, [], "daily queue pagination and completion must not produce browser runtime errors");

  let failNextAttentionRefresh = true;
  await attentionQueueBrowser.page.route("**/api/v1/open-loops/attention-queue*", async (route) => {
    if (failNextAttentionRefresh) {
      failNextAttentionRefresh = false;
      await route.abort("failed");
      return;
    }
    await route.fallback();
  });
  await attentionQueueBrowser.page.getByRole("button", { name: "Refresh" }).click();
  await attentionQueueBrowser.page.getByText(/No empty state is being assumed\. Try again\./).waitFor({ timeout: 20_000 });
  await attentionQueueBrowser.page.getByText(attentionQueueTitles[30], { exact: true }).waitFor({ timeout: 20_000 });
  assert.deepEqual(attentionQueueBrowser.pageErrors, [], "a failed queue refresh must preserve loaded responsibilities without browser runtime errors");
  process.stdout.write("✓ Unified daily attention queue: persisted responsibilities, page expansion and failed-refresh preservation.\\n");
} finally {
  await attentionQueueBrowser.context.close();
}

const responsiveViewports = [
  { name: "small phone", width: 320, height: 568 },
  { name: "compact phone", width: 360, height: 640 },
  { name: "standard phone", width: 390, height: 844 },
  { name: "large phone", width: 430, height: 932 },
  { name: "tablet portrait", width: 768, height: 1024 },
  { name: "small desktop", width: 1024, height: 768 },
  { name: "desktop", width: 1440, height: 900 },
  { name: "wide desktop", width: 1920, height: 1080 },
];
const responsiveRoutes = [
  "/workspace",
  "/workspace/daily-care",
  "/workspace/appointments",
  "/workspace/open-loops",
  "/workspace/more",
  "/workspace/timeline",
  "/workspace/companion",
  "/workspace/documents",
  "/workspace/reminders",
  "/workspace/handoffs",
  "/workspace/notifications",
  "/workspace/care-continuity",
  "/workspace/settings",
];
let responsiveChecks = 0;
for (const viewport of responsiveViewports) {
  const responsive = await createBrowserPage(session, "/workspace", {
    width: viewport.width,
    height: viewport.height,
  });
  try {
    for (const route of responsiveRoutes) {
      await responsive.page.goto(new URL(route, frontend).toString(), { waitUntil: "domcontentloaded" });
      await responsive.page.locator("main").first().waitFor({ state: "visible", timeout: 20_000 });
      await responsive.page.waitForTimeout(200);
      const metrics = await responsive.page.evaluate(() => {
        const main = document.querySelector("main");
        const rect = main?.getBoundingClientRect();
        return {
          viewportWidth: window.innerWidth,
          documentWidth: document.documentElement.scrollWidth,
          bodyWidth: document.body?.scrollWidth ?? 0,
          mainPresent: Boolean(main),
          mainLeft: rect?.left ?? null,
          mainRight: rect?.right ?? null,
          mainWidth: rect?.width ?? null,
          title: document.title,
        };
      });
      assert.ok(metrics.mainPresent, `Workspace route has no main content: ${route}`);
      assert.ok(
        metrics.documentWidth <= viewport.width + 1 && metrics.bodyWidth <= viewport.width + 1,
        `Horizontal overflow at ${viewport.name} (${viewport.width}x${viewport.height}) on ${route}: ${JSON.stringify(metrics)}`,
      );
      assert.ok(
        metrics.mainLeft !== null && metrics.mainLeft >= -1 &&
        metrics.mainRight !== null && metrics.mainRight <= viewport.width + 1 &&
        metrics.mainWidth !== null && metrics.mainWidth <= viewport.width + 1,
        `Main content exceeds the viewport at ${viewport.name} on ${route}: ${JSON.stringify(metrics)}`,
      );
      responsiveChecks += 1;
    }
    assert.deepEqual(
      responsive.pageErrors,
      [],
      `Responsive route rendering raised browser errors at ${viewport.name}: ${JSON.stringify(responsive.pageErrors)}`,
    );
  } finally {
    await responsive.context.close();
  }
}
process.stdout.write(
  `✓ Responsive workspace audit: ${responsiveChecks} route/viewport combinations across ${responsiveViewports.length} viewport sizes (320×568 through 1920×1080).\n`,
);

process.stdout.write(`\nCompleted ${results.length} critical journey checks.\n`);
await browser.close();
