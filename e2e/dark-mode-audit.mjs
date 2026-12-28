import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";

const backend = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";
const targets = [
  { label: "isolated-main", url: process.env.FRONTEND_URL ?? "http://127.0.0.1:3000" },
];
const routes = [
  "/workspace",
  "/workspace/open-loops",
  "/workspace/reminders",
  "/workspace/timeline",
  "/workspace/care-continuity",
  "/workspace/companion",
  "/workspace/appointments",
  "/workspace/settings",
  "/workspace/handoffs",
  "/workspace/daily-care",
  "/workspace/more",
  "/workspace/documents",
  "/workspace/notifications",
];
const viewports = [
  { label: "small-mobile-320x568", width: 320, height: 568 },
  { label: "mobile-360x800", width: 360, height: 800 },
  { label: "mobile-390x844", width: 390, height: 844 },
  { label: "large-mobile-430x932", width: 430, height: 932 },
  { label: "tablet-portrait-768x1024", width: 768, height: 1024 },
  { label: "tablet-landscape-1024x768", width: 1024, height: 768 },
  { label: "laptop-1366x768", width: 1366, height: 768 },
  { label: "desktop-1440x900", width: 1440, height: 900 },
  { label: "large-desktop-1920x1080", width: 1920, height: 1080 },
];
const artifactDir = "artifacts/dark-mode";
fs.mkdirSync(artifactDir, { recursive: true });

async function createSession(label) {
  const response = await fetch(new URL("/api/v1/sessions/anonymous", backend), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: `Dark mode QA ${label}`,
      caregiver_name: "Dark mode rendered verification",
    }),
    signal: AbortSignal.timeout(15000),
  });
  const raw = await response.text();
  const payload = raw ? JSON.parse(raw) : null;
  assert.equal(response.status, 201, JSON.stringify(payload));

  // Seed only this isolated CI identity with real persisted records so the
  // returning-caregiver home and appointment summary are exercised at every
  // responsive viewport. These are test fixtures, never production defaults.
  const eventResponse = await fetch(new URL("/api/v1/events", backend), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Authorization: `Bearer ${payload.access_token}`,
    },
    body: JSON.stringify({
      person_id: payload.person.id,
      event_type: "care_update",
      status: "recorded",
      occurred_at: new Date().toISOString(),
      title: "Responsive audit care update",
      description: "Caregiver-recorded information for isolated responsive testing.",
      created_by_caregiver_id: payload.caregiver.id,
      ingestion_key: `responsive-audit-${label}`,
    }),
    signal: AbortSignal.timeout(15000),
  });
  const eventRaw = await eventResponse.text();
  const eventPayload = eventRaw ? JSON.parse(eventRaw) : null;
  assert.ok([200, 201].includes(eventResponse.status), JSON.stringify(eventPayload));

  const appointmentResponse = await fetch(new URL("/api/v1/appointments", backend), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Authorization: `Bearer ${payload.access_token}`,
    },
    body: JSON.stringify({
      person_id: payload.person.id,
      title: "Responsive audit appointment",
      scheduled_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      provider: "CI test provider",
      status: "scheduled",
      created_by_caregiver_id: payload.caregiver.id,
    }),
    signal: AbortSignal.timeout(15000),
  });
  const appointmentRaw = await appointmentResponse.text();
  const appointmentPayload = appointmentRaw ? JSON.parse(appointmentRaw) : null;
  assert.ok([200, 201].includes(appointmentResponse.status), JSON.stringify(appointmentPayload));

  return payload;
}

function slug(value) {
  return value.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();
}

const browser = await chromium.launch({ headless: true });
const results = [];
const failures = [];

try {
  for (const target of targets) {
    const session = await createSession(target.label);
    for (const viewport of viewports) {
      for (const routePath of routes) {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          colorScheme: "dark",
        });
        await context.addInitScript((identity) => {
          localStorage.setItem("solenos_anonymous_access_token", identity.token);
          localStorage.setItem("solenos_backend_person_id", identity.personId);
          localStorage.setItem("solenos_backend_caregiver_id", identity.caregiverId);
          localStorage.setItem("solenos_anonymous_session_expires_at", identity.expiresAt);
          localStorage.setItem(
            "solenos_display_preferences_v1",
            JSON.stringify({ theme: "dark", scale: "100" }),
          );
        }, {
          token: session.access_token,
          personId: session.person.id,
          caregiverId: session.caregiver.id,
          expiresAt: session.expires_at,
        });

        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        page.setDefaultNavigationTimeout(15000);
        const apiFailures = [];
        const expectedProviderOutages = [];
        const responseCaptureTasks = [];
        const pageErrors = [];
        const consoleErrors = [];
        page.on("pageerror", (error) => pageErrors.push(String(error)));
        page.on("console", (message) => {
          if (message.type() === "error") consoleErrors.push(message.text());
        });
        page.on("response", (response) => {
          responseCaptureTasks.push((async () => {
            const url = new URL(response.url());
            if (!url.pathname.startsWith("/api/") || response.status() < 400) return;
            const body = await response.text().catch(() => "");
            const optionalCalendarUnavailable =
              response.status() === 503
              && url.pathname.startsWith("/api/v1/calendar-intelligence/appointments/")
              && url.pathname.endsWith("/external-events")
              && /Google Calendar is temporarily unavailable/i.test(body);
            const failure = { path: url.pathname, status: response.status(), body: body.slice(0, 500) };
            if (optionalCalendarUnavailable) expectedProviderOutages.push(failure);
            else apiFailures.push(failure);
          })());
        });
        await page.route("**/api/**", async (route) => {
          const source = new URL(route.request().url());
          const destination = new URL(source.pathname + source.search, backend);
          const headers = { ...route.request().headers() };
          delete headers.origin;
          const response = await route.fetch({
            url: destination.toString(),
            headers,
            timeout: 12000,
          });
          await route.fulfill({ response });
        });

        const url = new URL(routePath, target.url).toString();
        let navigationStatus = null;
        let themeApplied = false;
        try {
          const navigationResponse = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
          navigationStatus = navigationResponse?.status() ?? null;
          await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
          await Promise.all(responseCaptureTasks);
          await page.waitForFunction(
            () => document.body && document.body.innerText.trim().length > 0,
            null,
            { timeout: 8000 },
          );
          themeApplied = await page.waitForFunction(
            () => document.documentElement.dataset.solenosTheme === "dark",
            null,
            { timeout: 8000 },
          ).then(() => true).catch(() => false);

          if (routePath === "/workspace/settings") {
            for (const label of ["Profile", "Notifications"]) {
              const control = page.getByRole("button", { name: new RegExp(label, "i") }).first();
              if (await control.count()) {
                await control.click().catch(() => {});
                await page.waitForTimeout(250);
              }
            }
          }

          await page.evaluate(async () => {
            const step = Math.max(400, Math.floor(window.innerHeight * 0.8));
            const max = Math.min(document.body.scrollHeight, window.innerHeight * 10);
            for (let y = 0; y < max; y += step) {
              window.scrollTo(0, y);
              await new Promise((resolve) => setTimeout(resolve, 35));
            }
            window.scrollTo(0, 0);
          });

          const rendered = await page.evaluate(() => {
            function parseColor(value) {
              if (!value || value === "transparent" || value === "none") return null;
              const match = value.match(/rgba?\(([^)]+)\)/i);
              if (!match) return null;
              const parts = match[1].split(",").map((part) => Number.parseFloat(part.trim()));
              if (parts.length < 3 || parts.some((part) => !Number.isFinite(part))) return null;
              return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
            }
            function blend(top, bottom) {
              const alpha = top.a + bottom.a * (1 - top.a);
              if (!alpha) return { r: 255, g: 255, b: 255, a: 1 };
              return {
                r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / alpha,
                g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / alpha,
                b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / alpha,
                a: alpha,
              };
            }
            function backgroundFor(element) {
              const chain = [];
              for (let node = element; node; node = node.parentElement) chain.push(node);
              let background = { r: 255, g: 255, b: 255, a: 1 };
              for (const node of chain.reverse()) {
                const color = parseColor(getComputedStyle(node).backgroundColor);
                if (color && color.a > 0) background = blend(color, background);
              }
              return background;
            }
            function luminance(color) {
              const channel = (value) => {
                const normalized = value / 255;
                return normalized <= 0.04045
                  ? normalized / 12.92
                  : ((normalized + 0.055) / 1.055) ** 2.4;
              };
              return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
            }
            function ratio(foreground, background) {
              const fg = foreground.a < 1 ? blend(foreground, background) : foreground;
              const a = luminance(fg);
              const b = luminance(background);
              return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            }
            function selectorFor(element) {
              const parts = [];
              let node = element;
              while (node && node !== document.body && parts.length < 4) {
                let part = node.tagName.toLowerCase();
                if (node.id) part += `#${node.id}`;
                else if (node.classList?.length) part += "." + [...node.classList].slice(0, 2).join(".");
                parts.unshift(part);
                node = node.parentElement;
              }
              return parts.join(" > ");
            }
            function visible(element) {
              const style = getComputedStyle(element);
              const rect = element.getBoundingClientRect();
              return style.display !== "none" && style.visibility !== "hidden" &&
                Number.parseFloat(style.opacity || "1") > 0.02 && rect.width > 0 && rect.height > 0;
            }

            const issues = [];
            const elements = [...document.querySelectorAll("body *")];
            for (const element of elements) {
              if (!visible(element)) continue;
              const style = getComputedStyle(element);
              const directText = [...element.childNodes]
                .filter((node) => node.nodeType === Node.TEXT_NODE)
                .map((node) => node.textContent || "")
                .join(" ")
                .replace(/\s+/g, " ")
                .trim();
              if (!directText) continue;
              const foreground = parseColor(style.color);
              if (!foreground || foreground.a < 0.05) continue;
              const background = backgroundFor(element);
              const fontSize = Number.parseFloat(style.fontSize || "16");
              const fontWeight = Number.parseInt(style.fontWeight || "400", 10);
              const largeText = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
              const threshold = largeText ? 3 : 4.5;
              const contrast = ratio(foreground, background);
              if (contrast < threshold) {
                issues.push({
                  kind: "text",
                  selector: selectorFor(element),
                  text: directText.slice(0, 100),
                  foreground: style.color,
                  background: `rgb(${Math.round(background.r)}, ${Math.round(background.g)}, ${Math.round(background.b)})`,
                  contrast: Number(contrast.toFixed(2)),
                  threshold,
                });
              }
            }

            for (const element of [...document.querySelectorAll("input, select, textarea")]) {
              if (!visible(element) || element.disabled) continue;
              const style = getComputedStyle(element);
              const foreground = parseColor(style.color);
              if (foreground && foreground.a >= 0.05) {
                const background = backgroundFor(element);
                const contrast = ratio(foreground, background);
                if (contrast < 4.5) {
                  issues.push({
                    kind: "form_control",
                    selector: selectorFor(element),
                    text: element.getAttribute("aria-label") || element.getAttribute("placeholder") || element.tagName.toLowerCase(),
                    foreground: style.color,
                    background: "rgb(" + Math.round(background.r) + ", " + Math.round(background.g) + ", " + Math.round(background.b) + ")",
                    contrast: Number(contrast.toFixed(2)),
                    threshold: 4.5,
                  });
                }
              }
              if (element.matches("input, textarea") && element.getAttribute("placeholder")) {
                const placeholderStyle = getComputedStyle(element, "::placeholder");
                const placeholderForeground = parseColor(placeholderStyle.color);
                if (placeholderForeground && placeholderForeground.a >= 0.05) {
                  const background = backgroundFor(element);
                  const contrast = ratio(placeholderForeground, background);
                  if (contrast < 4.5) {
                    issues.push({
                      kind: "placeholder",
                      selector: selectorFor(element),
                      text: element.getAttribute("placeholder") || "",
                      foreground: placeholderStyle.color,
                      background: "rgb(" + Math.round(background.r) + ", " + Math.round(background.g) + ", " + Math.round(background.b) + ")",
                      contrast: Number(contrast.toFixed(2)),
                      threshold: 4.5,
                    });
                  }
                }
              }
            }

            for (const element of [...document.querySelectorAll("svg")]) {
              if (!visible(element)) continue;
              const style = getComputedStyle(element);
              const foreground = parseColor(style.color);
              if (!foreground || foreground.a < 0.05) continue;
              const background = backgroundFor(element);
              const contrast = ratio(foreground, background);
              if (contrast < 3) {
                issues.push({
                  kind: "icon",
                  selector: selectorFor(element),
                  text: element.getAttribute("aria-label") || element.getAttribute("data-testid") || "",
                  foreground: style.color,
                  background: `rgb(${Math.round(background.r)}, ${Math.round(background.g)}, ${Math.round(background.b)})`,
                  contrast: Number(contrast.toFixed(2)),
                  threshold: 3,
                });
              }
            }

            const bodyText = document.body?.innerText?.trim() ?? "";
            const accessibilityText = [...document.querySelectorAll(
              "[alt], [aria-label], [aria-description], [aria-placeholder], [aria-roledescription], [aria-valuetext], [title], [placeholder]",
            )].map((element) => [
              element.getAttribute("alt"),
              element.getAttribute("aria-label"),
              element.getAttribute("aria-description"),
              element.getAttribute("aria-placeholder"),
              element.getAttribute("aria-roledescription"),
              element.getAttribute("aria-valuetext"),
              element.getAttribute("title"),
              element.getAttribute("placeholder"),
            ].filter(Boolean).join(" ")).join(" ");
            const caregiverCopy = bodyText + " " + accessibilityText;
            const internalLanguage = /\b(?:system prompt|hidden reasoning|model instructions?|ai companion|solenos companion|ask solenos|companion (?:chat|conversation|feature|page)|lcr|backend|frontend|endpoint|payload|schema|database|postgres(?:ql)?|sqlite|qwen|fastapi|sqlalchemy|alembic|tika|tesseract|telemetry|inference pipeline|retrieval pipeline|extraction pipeline|migration|idempotent|epistemic(?: status| state)?|provenance|reconciliation|assertion(?: record| candidate)?|source[_ -]?id|record[_ -]?id|evidence[_ -]?id|claim[_ -]?id|person[_ -]?id|caregiver[_ -]?id|document[_ -]?id|appointment[_ -]?id|handoff[_ -]?id|request[_ -]?id|confidence score|audit trail|diagnostic trace|machine-readable metadata|metadata|session token|anonymous session|care session|assessment coverage|source attribution|handoff history|data integrity|care continuity|longitudinal|open loops|\bapi\b|\bjson\b|\bocr\b|\buuid\b|sha-?256|http\s*\d{3}|(?:awaiting|pending|processing|failed|unavailable|partial|rejected|accepted|verified|unverified|conflicting|missing|withdrawn|superseded)_[a-z0-9_]+)\b/gi;
            const caregiverLanguageLeaks = [...new Set(caregiverCopy.match(internalLanguage) || [])];
            const horizontalOverflowPx = Math.max(
              document.documentElement.scrollWidth,
              document.body?.scrollWidth ?? 0,
            ) - window.innerWidth;
            const clippedPrimaryActions = [...document.querySelectorAll(
              "main button:not(:disabled), main a.solenos-care-primary-action, main button[type='submit']:not(:disabled)",
            )].filter((element) => {
              if (!visible(element)) return false;
              const rect = element.getBoundingClientRect();
              return rect.width > 0 && (rect.left < -1 || rect.right > window.innerWidth + 1);
            }).map(selectorFor);
            return {
              theme: document.documentElement.dataset.solenosTheme || null,
              horizontalOverflowPx: Math.max(0, horizontalOverflowPx),
              clippedPrimaryActions,
              pathname: window.location.pathname,
              title: document.title,
              bodyTextLength: bodyText.length,
              bodyTextPreview: bodyText.slice(0, 240),
              caregiverLanguageLeaks,
              isNotFound: /\b404\b|page not found|not found/i.test(bodyText),
              hasWorkspaceMain: Boolean(document.querySelector("main,[role='main']")),
              hasWorkspaceNav: Boolean(document.querySelector("nav[aria-label='Primary navigation']")),
              hasAppointmentSummary: Boolean(document.querySelector(".solenos-upcoming-appointment")),
              appointmentSummaryText: document.querySelector(".solenos-upcoming-appointment")?.innerText ?? "",
              handoffsHeading: document.querySelector("#care-handoffs-title")?.textContent?.trim() ?? null,
              issues,
            };
          });

          const navigationIssue = rendered.pathname !== routePath
            ? { kind: "navigation", expected: routePath, actual: rendered.pathname }
            : null;
          const routeLoaded = Boolean(
            navigationStatus !== null &&
            navigationStatus < 400 &&
            !navigationIssue &&
            rendered.bodyTextLength > 0 &&
            rendered.hasWorkspaceMain &&
            rendered.hasWorkspaceNav &&
            !rendered.isNotFound
          );
          const calendarUnavailableNoticeVisible = expectedProviderOutages.length > 0
            ? await page.getByText(/Linked calendar details could not be checked/i).isVisible().catch(() => false)
            : false;
          const unexpectedConsoleErrors = consoleErrors.filter((error) => !(
            calendarUnavailableNoticeVisible
            && apiFailures.length === 0
            && error.includes("503 (Service Unavailable)")
          ));
          const routeIssues = [
            ...(navigationStatus === null || navigationStatus >= 400
              ? [{ kind: "route_http_status", status: navigationStatus }]
              : []),
            ...(navigationIssue ? [navigationIssue] : []),
            ...(rendered.bodyTextLength === 0 ? [{ kind: "empty_body" }] : []),
            ...(!rendered.hasWorkspaceMain ? [{ kind: "missing_workspace_main" }] : []),
            ...(!rendered.hasWorkspaceNav ? [{ kind: "missing_workspace_navigation" }] : []),
            ...(rendered.isNotFound ? [{ kind: "not_found_content" }] : []),
            ...(routePath === "/workspace" && !rendered.hasAppointmentSummary ? [{ kind: "appointment_summary_missing" }] : []),
            ...(routePath === "/workspace" && !rendered.appointmentSummaryText.includes("Responsive audit appointment") ? [{ kind: "appointment_summary_data_missing" }] : []),
            ...(rendered.horizontalOverflowPx > 1 ? [{ kind: "horizontal_overflow", pixels: rendered.horizontalOverflowPx }] : []),
            ...rendered.clippedPrimaryActions.map((selector) => ({ kind: "clipped_primary_action", selector })),
            ...(rendered.caregiverLanguageLeaks.length
              ? [{ kind: "caregiver_language_leak", terms: rendered.caregiverLanguageLeaks }]
              : []),
            ...(routePath === "/workspace/handoffs" && rendered.handoffsHeading !== "Handoffs"
              ? [{ kind: "missing_handoffs_heading", actual: rendered.handoffsHeading }]
              : []),
            ...(expectedProviderOutages.length > 0 && !calendarUnavailableNoticeVisible
              ? [{ kind: "missing_calendar_unavailable_notice" }]
              : []),
            ...apiFailures.map((item) => ({ kind: "api_error", ...item })),
            ...pageErrors.map((error) => ({ kind: "page_error", error })),
            ...unexpectedConsoleErrors.map((error) => ({ kind: "console_error", error })),
          ];
          const result = {
            target: target.label,
            url,
            route: routePath,
            viewport: viewport.label,
            routeLoaded,
            themeApplied,
            theme: rendered.theme,
            finalPath: rendered.pathname,
            title: rendered.title,
            bodyTextLength: rendered.bodyTextLength,
            bodyTextPreview: rendered.bodyTextPreview,
            caregiverLanguageLeaks: rendered.caregiverLanguageLeaks,
            hasWorkspaceMain: rendered.hasWorkspaceMain,
            hasWorkspaceNav: rendered.hasWorkspaceNav,
            hasAppointmentSummary: rendered.hasAppointmentSummary,
            appointmentSummaryText: rendered.appointmentSummaryText,
            horizontalOverflowPx: rendered.horizontalOverflowPx,
            clippedPrimaryActions: rendered.clippedPrimaryActions,
            consoleErrors: unexpectedConsoleErrors,
            expectedProviderOutages,
            calendarUnavailableNoticeVisible,
            pageErrors,
            contrastIssues: rendered.issues,
            routeIssues,
          };
          results.push(result);
          if (!routeLoaded || rendered.issues.length || routeIssues.length || !themeApplied) failures.push(result);

          {
            const screenshotPath = `${artifactDir}/${slug(target.label)}-${slug(routePath)}-${viewport.label}.png`;
            await page.screenshot({ path: screenshotPath, fullPage: true });
          }
          process.stdout.write(
            `${failures.includes(result) ? "FAIL" : "PASS"} ${target.label} ${routePath} ${viewport.label}: ${routeLoaded ? "route loaded" : "route not loaded"}, ${themeApplied ? "dark theme applied" : "dark theme missing"}, ${rendered.issues.length} contrast, ${routeIssues.length} route/API issues ${JSON.stringify(routeIssues)}\n`,
          );
        } catch (error) {
          const result = {
            target: target.label,
            url,
            route: routePath,
            viewport: viewport.label,
            routeLoaded: false,
            themeApplied: false,
            navigationStatus,
            error: String(error),
            apiFailures,
            pageErrors,
            consoleErrors,
          };
          results.push(result);
          failures.push(result);
          process.stdout.write(`FAIL ${target.label} ${routePath} ${viewport.label}: ${String(error)}\n`);
        } finally {
          await context.close();
        }
      }
    }
  }
} finally {
  await browser.close();
}

fs.writeFileSync(
  `${artifactDir}/results.json`,
  JSON.stringify({ results, failures }, null, 2),
);

const contrastIssueGroups = new Map();
for (const result of results) {
  for (const issue of result.contrastIssues ?? []) {
    const key = JSON.stringify({
      kind: issue.kind,
      selector: issue.selector,
      text: issue.text,
      foreground: issue.foreground,
      background: issue.background,
      contrast: issue.contrast,
      threshold: issue.threshold,
    });
    const group = contrastIssueGroups.get(key) ?? {
      ...issue,
      occurrences: 0,
      affected_routes: [],
    };
    group.occurrences += 1;
    const routeViewport = `${result.route} @ ${result.viewport}`;
    if (!group.affected_routes.includes(routeViewport)) group.affected_routes.push(routeViewport);
    contrastIssueGroups.set(key, group);
  }
}
const uniqueContrastIssues = [...contrastIssueGroups.values()]
  .sort((a, b) => b.occurrences - a.occurrences);
if (uniqueContrastIssues.length > 0) {
  process.stdout.write(
    `DARK_MODE_CONTRAST_DETAILS=${JSON.stringify(uniqueContrastIssues)}\\n`,
  );
}
const routeLoadFailures = results.filter((result) => result.routeLoaded === false).length;
const themeFailures = results.filter((result) => result.themeApplied === false).length;
const expectedProviderOutageCount = results.reduce(
  (total, result) => total + (result.expectedProviderOutages?.length ?? 0),
  0,
);
process.stdout.write(
  `DARK_MODE_AUDIT total=${results.length} failed=${failures.length} route_load_failures=${routeLoadFailures} theme_failures=${themeFailures} expected_provider_outages=${expectedProviderOutageCount}\n`,
);
if (failures.length) process.exitCode = 1;
