import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const frontend = process.env.FRONTEND_URL ?? "http://127.0.0.1:3000";
const backend = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";
const browser = await chromium.launch({ headless: true });
const suffix = randomUUID().slice(0, 8);
const pageErrors = [];
const consoleErrors = [];

async function request(path, { token, method = "GET", body } = {}) {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(new URL(path, backend), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  let payload = null;
  try { payload = raw ? JSON.parse(raw) : null; } catch { payload = raw; }
  return { status: response.status, payload };
}

async function createReviewedMedication(label, medicationName) {
  const session = await request("/api/v1/sessions/anonymous", {
    method: "POST",
    body: { caregiver_name: label },
  });
  assert.equal(session.status, 201, JSON.stringify(session.payload));
  const token = session.payload.access_token;
  const created = await request("/api/v1/care-continuity/medications", {
    token,
    method: "POST",
    body: {
      name: medicationName,
      dose: "5 mg once daily",
      attributes: { strength: "5 mg", route: "by mouth", frequency: "once daily" },
      review_after_days: 30,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.payload));
  const reviewed = await request(`/api/v1/care-continuity/medications/${created.payload.medication_id}/review`, {
    token,
    method: "POST",
    body: {},
  });
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.payload));
  return {
    token,
    personId: session.payload.person.id,
    caregiverId: session.payload.caregiver.id,
    expiresAt: session.payload.expires_at,
    medicationName,
  };
}

async function openCareInformation(identity) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript((session) => {
    if (location.origin === "null" || location.protocol === "about:") return;
    localStorage.setItem("solenos_anonymous_access_token", session.token);
    localStorage.setItem("solenos_backend_person_id", session.personId);
    localStorage.setItem("solenos_backend_caregiver_id", session.caregiverId);
    localStorage.setItem("solenos_anonymous_session_expires_at", session.expiresAt);
  }, identity);
  const page = await context.newPage();
  page.on("pageerror", (error) => pageErrors.push(error.stack || error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.route("**/api/**", async (route) => {
    const source = new URL(route.request().url());
    const target = new URL(source.pathname + source.search, backend);
    const headers = { ...route.request().headers() };
    delete headers.origin;
    const upstream = await route.fetch({ url: target.toString(), headers, timeout: 30000 });
    const body = await upstream.body();
    await route.fulfill({ status: upstream.status(), headers: upstream.headers(), body });
  });
  await page.goto(new URL("/workspace/care-continuity", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Medication information" }).waitFor({ state: "visible", timeout: 30000 });
  return { context, page };
}

try {
  const ownerMedication = `SolenOS E2E medicine ${suffix}`;
  const otherMedication = `Private other-person medicine ${suffix}`;
  const owner = await createReviewedMedication("Medication continuity E2E owner", ownerMedication);
  const other = await createReviewedMedication("Medication continuity E2E other", otherMedication);

  const ownerView = await openCareInformation(owner);
  await ownerView.page.getByRole("heading", { name: ownerMedication }).waitFor({ state: "visible", timeout: 30000 });
  assert.equal(await ownerView.page.getByRole("heading", { name: otherMedication }).count(), 0,
    "the medication panel must not display another person's medication");
  assert.equal(await ownerView.page.getByText("Dose:", { exact: false }).count() > 0, true,
    "the medication panel must show the recorded dose");
  await ownerView.context.close();

  const otherView = await openCareInformation(other);
  await otherView.page.getByRole("heading", { name: otherMedication }).waitFor({ state: "visible", timeout: 30000 });
  assert.equal(await otherView.page.getByRole("heading", { name: ownerMedication }).count(), 0,
    "a second caregiver session must not see the first person's medication");
  await otherView.context.close();

  assert.deepEqual(pageErrors, [], "medication continuity browser journey must not produce uncaught page errors");
  assert.deepEqual(consoleErrors, [], "medication continuity browser journey must not produce browser console errors");
  console.log("Medication continuity real-backend Chromium journey passed.");
} finally {
  await browser.close();
}
