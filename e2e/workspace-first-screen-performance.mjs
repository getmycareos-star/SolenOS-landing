import assert from "node:assert/strict";
import { chromium } from "playwright";

const frontend = process.env.FRONTEND_URL ?? "http://127.0.0.1:3000";
const backend = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";
const performanceSessionResponse = await fetch(new URL("/api/v1/sessions/anonymous", backend), {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    name: "Synthetic first-screen performance caregiver",
    caregiver_name: "Synthetic performance test caregiver",
  }),
});
assert.equal(performanceSessionResponse.status, 201, "the performance run needs a fresh server-issued session");
const performanceSession = await performanceSessionResponse.json();
const seedEventResponse = await fetch(new URL("/api/v1/daily/log", backend), {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${performanceSession.access_token}`,
  },
  body: JSON.stringify({
    person_id: performanceSession.person.id,
    caregiver_id: performanceSession.caregiver.id,
    medications: [],
    vitals: [],
    scales: [],
    notes: "Synthetic performance fixture: the caregiver recorded one routine update.",
    capture_idempotency_key: `first-screen-performance-${Date.now()}`,
  }),
});
const seedEventBody = await seedEventResponse.text();
assert.ok(
  [200, 201].includes(seedEventResponse.status),
  `the returning-caregiver fixture must persist before timing begins (status=${seedEventResponse.status} body=${seedEventBody})`,
);
const seedEvent = JSON.parse(seedEventBody);
assert.equal(seedEvent.success, true, "the returning-caregiver fixture must be accepted as a Daily Care report");
assert.ok(seedEvent.id, "the returning-caregiver fixture must return its persisted CareEvent ID");
assert.ok(
  Array.isArray(seedEvent.evidence_ids) && seedEvent.evidence_ids.length === 1,
  "the returning-caregiver fixture must return its persisted source evidence ID",
);

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
});
await context.addInitScript(() => {
  // Native browser metrics only; no third-party analytics code is loaded.
  // INP is a diagnostic proxy: p98 of max Event Timing duration per interaction.
  window.__solenosPerformanceVitals = { lcp: null, interactions: new Map() };
  if (typeof PerformanceObserver === "undefined") return;
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__solenosPerformanceVitals.lcp = entry.startTime;
      }
    });
    observer.observe({ type: "largest-contentful-paint", buffered: true });
  } catch {}
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.interactionId) continue;
        const current = window.__solenosPerformanceVitals.interactions.get(entry.interactionId) ?? 0;
        window.__solenosPerformanceVitals.interactions.set(entry.interactionId, Math.max(current, entry.duration));
      }
    });
    observer.observe({ type: "event", buffered: true, durationThreshold: 16 });
  } catch {}
});
await context.addInitScript((identity) => {
  localStorage.setItem("solenos_anonymous_access_token", identity.token);
  localStorage.setItem("solenos_backend_person_id", identity.personId);
  localStorage.setItem("solenos_backend_caregiver_id", identity.caregiverId);
  localStorage.setItem("solenos_anonymous_session_expires_at", identity.expiresAt);
}, {
  token: performanceSession.access_token,
  personId: performanceSession.person.id,
  caregiverId: performanceSession.caregiver.id,
  expiresAt: performanceSession.expires_at,
});
const page = await context.newPage();
const apiResponses = [];
const apiRequests = [];
const apiRequestStarts = new Map();
const currentCareDurations = [];

try {
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: 200_000,
    uploadThroughput: 93_750,
    connectionType: "cellular4g",
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

  // Route same-origin frontend requests to the isolated FastAPI + PostgreSQL
  // service. A single synthetic care event is seeded before timing so the
  // browser measures the returning-caregiver current-care screen. The browser
  // journey itself performs no care-record writes.
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const requestUrl = new URL(request.url());
    const target = new URL(requestUrl.pathname + requestUrl.search, backend);
    const headers = { ...request.headers() };
    delete headers.origin;
    delete headers.host;
    const response = await route.fetch({ url: target.toString(), headers });
    await route.fulfill({ response });
  });

  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) {
      apiRequestStarts.set(request.url(), Date.now());
      apiRequests.push({ method: request.method(), path: url.pathname });
    }
  });
  page.on("response", (response) => {
    const request = response.request();
    const url = new URL(response.url());
    if (!url.pathname.startsWith("/api/")) return;
    apiResponses.push({ method: request.method(), path: url.pathname, status: response.status() });
    const started = apiRequestStarts.get(request.url());
    if (started && url.pathname.endsWith("/care-continuity/current-care")) {
      currentCareDurations.push(Date.now() - started);
    }
  });

  const firstCareReady = async () => {
    await page.waitForFunction(
      () => performance.getEntriesByName("solenos.workspace.first-care-ready", "measure").length > 0,
      null,
      { timeout: 30_000 },
    );
    await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    }));
    return page.evaluate(() => {
      const entries = performance.getEntriesByName("solenos.workspace.first-care-ready", "measure");
      const navigation = performance.getEntriesByType("navigation")[0];
      const vitals = window.__solenosPerformanceVitals ?? { lcp: null, interactions: new Map() };
      const durations = [...vitals.interactions.values()].sort((a, b) => a - b);
      const index = durations.length ? Math.min(durations.length - 1, Math.ceil(durations.length * 0.98) - 1) : -1;
      return {
        component_load_ms: entries[entries.length - 1]?.duration ?? null,
        navigation_to_first_care_ms: navigation ? performance.now() - navigation.startTime : null,
        lcp_ms: vitals.lcp,
        inp_proxy_ms: index >= 0 ? durations[index] : null,
        inp_interaction_count: durations.length,
      };
    });
  };

  await page.goto(new URL("/workspace?enter=1", frontend).toString(), { waitUntil: "domcontentloaded" });
  const coldMetrics = await firstCareReady();

  // Reload in the same browser context: this retains the server-issued session
  // and browser cache, giving a returning-session measurement.
  await page.reload({ waitUntil: "domcontentloaded" });
  const returningMetrics = await firstCareReady();

  const menuButton = page.getByRole("button", { name: "Open navigation" });
  const menuStartedAt = Date.now();
  await menuButton.click();
  await page.getByRole("navigation", { name: "Primary navigation" }).waitFor({ state: "visible" });
  const mobileMenuOpenMs = Date.now() - menuStartedAt;

  const careInformationExpand = page.getByRole("button", { name: "Expand Care information sections", exact: true });
  await careInformationExpand.click();
  const careInformationLink = page.locator("#solenos-navigation")
    .getByRole("link", { name: "Living Care Record", exact: true });
  await careInformationLink.click();
  await page.waitForURL(/\/workspace\/care-continuity(?:\?|$)/);
  await page.locator(".care-information-more-tools > summary").first().click();
  const documentsLink = page.locator(".care-information-directory")
    .getByRole("link", { name: "Documents", exact: true });
  assert.equal(await documentsLink.getAttribute("aria-describedby"), "care-information-documents-description",
    "Documents navigation must retain its explanatory accessible description");
  try {
    await page.getByRole("heading", { name: "Living Care Record", exact: true })
      .waitFor({ state: "visible", timeout: 30_000 });
    await documentsLink.waitFor({ state: "visible", timeout: 10_000 });
  } catch (error) {
    const diagnostics = await page.evaluate(() => ({
      url: location.href,
      title: document.title,
      headings: [...document.querySelectorAll("h1,h2,h3")].map((node) => node.textContent?.trim()).filter(Boolean),
      visibleText: document.body.innerText.slice(0, 2500),
      workspaceRoot: Boolean(document.querySelector(".solenos-chat-app")),
      directoryExists: Boolean(document.querySelector(".care-information-directory")),
      archivedFlag: localStorage.getItem("solenos_workspace_archived"),
    }));
    await page.screenshot({ path: "/tmp/solenos-care-information-navigation-failure.png", fullPage: true });
    throw new Error(`Care information directory did not become visible: ${JSON.stringify(diagnostics)}; ${String(error)}`);
  }
  const routeStartedAt = Date.now();
  await documentsLink.click();
  await page.waitForURL(/\/workspace\/documents(?:\?|$)/);
  await page.waitForFunction(
    () => performance.getEntriesByName("solenos.workspace.navigation-to-route-mounted", "measure").length > 0,
    null,
    { timeout: 15_000 },
  );
  const navigationToDocumentsMs = await page.evaluate(() => {
    const entries = performance.getEntriesByName("solenos.workspace.navigation-to-route-mounted", "measure");
    return entries[entries.length - 1]?.duration ?? null;
  });

  const currentCareReads = apiResponses.filter((item) => item.path.endsWith("/care-continuity/current-care"));
  assert.ok(coldMetrics.component_load_ms !== null && coldMetrics.component_load_ms >= 0, "cold first-care readiness mark must be emitted");
  assert.ok(coldMetrics.navigation_to_first_care_ms !== null && coldMetrics.navigation_to_first_care_ms >= 0, "cold navigation-to-care readiness must be measured");
  assert.ok(returningMetrics.component_load_ms !== null && returningMetrics.component_load_ms >= 0, "returning first-care readiness mark must be emitted");
  assert.ok(returningMetrics.navigation_to_first_care_ms !== null && returningMetrics.navigation_to_first_care_ms >= 0, "returning navigation-to-care readiness must be measured");
  assert.ok(currentCareReads.length >= 2, "cold and returning sessions must each retrieve the person-scoped current-care projection");
  assert.ok(currentCareReads.every((item) => item.status === 200), JSON.stringify(currentCareReads));
  assert.ok(currentCareDurations.length >= 2, "both current-care API request durations must be measured");
  assert.ok(mobileMenuOpenMs >= 0, "mobile menu interaction must be measured");
  assert.ok(navigationToDocumentsMs !== null && navigationToDocumentsMs >= 0, "navigation-to-route mount must be measured");

  const returningInteractionMetrics = await page.evaluate(() => {
    const durations = [...(window.__solenosPerformanceVitals?.interactions.values() ?? [])].sort((a, b) => a - b);
    const index = durations.length ? Math.min(durations.length - 1, Math.ceil(durations.length * 0.98) - 1) : -1;
    return { inp_proxy_ms: index >= 0 ? durations[index] : null, inp_interaction_count: durations.length };
  });

  const nonSessionWrites = apiRequests.filter((item) =>
    item.method !== "GET" &&
    !item.path.endsWith("/sessions/anonymous") &&
    !item.path.endsWith("/sessions/refresh")
  );
  // First-use orientation acknowledgement is profile metadata, not a care
  // record mutation. No Daily Care, document, LCR, appointment or handoff write
  // is permitted during this read-only performance measurement.
  const careRecordWrites = nonSessionWrites.filter((item) =>
    !item.path.endsWith("/care-profile/orientation-complete")
  );
  assert.deepEqual(careRecordWrites, [], "first-screen performance test must not write care records");
  assert.ok(nonSessionWrites.every((item) => item.path.endsWith("/care-profile/orientation-complete")),
    "only the non-care-record first-use orientation acknowledgement may be written");

  console.log("WORKSPACE_FIRST_SCREEN_PERFORMANCE=" + JSON.stringify({
    viewport: "390x844",
    network: "4G emulation, 150ms RTT, 1.6Mbps down, 750Kbps up",
    cpuThrottle: "4x",
    cold_component_load_ms: Math.round(coldMetrics.component_load_ms),
    cold_navigation_to_first_care_ms: Math.round(coldMetrics.navigation_to_first_care_ms),
    returning_component_load_ms: Math.round(returningMetrics.component_load_ms),
    returning_navigation_to_first_care_ms: Math.round(returningMetrics.navigation_to_first_care_ms),
    cold_lcp_ms: coldMetrics.lcp_ms === null ? null : Math.round(coldMetrics.lcp_ms),
    returning_lcp_ms: returningMetrics.lcp_ms === null ? null : Math.round(returningMetrics.lcp_ms),
    returning_inp_proxy_ms: returningInteractionMetrics.inp_proxy_ms === null ? null : Math.round(returningInteractionMetrics.inp_proxy_ms),
    returning_inp_interaction_count: returningInteractionMetrics.inp_interaction_count,
    inp_measurement_note: "p98 of max Event Timing duration per interaction; diagnostic proxy, not field INP",
    current_care_api_request_ms: currentCareDurations,
    mobile_menu_open_ms: mobileMenuOpenMs,
    navigation_to_documents_route_ms: Math.round(navigationToDocumentsMs),
    api_statuses: apiResponses,
    care_record_writes: 0,
    database_scope: "disposable_postgresql_ci_only",
  }));
} finally {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await context.close();
  await browser.close();
}
