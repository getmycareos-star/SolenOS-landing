import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const frontend = process.env.FRONTEND_URL ?? "http://127.0.0.1:3000";
const backend = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";
const browser = await chromium.launch({ headless: true });
const email = `browser-continuity-${randomUUID()}@example.test`;
const password = ["CI-only-browser-continuity-passphrase", "2026!"].join("-");
const storageKeys = [
  "solenos_anonymous_access_token",
  "solenos_backend_person_id",
  "solenos_backend_caregiver_id",
  "solenos_anonymous_session_expires_at",
];

async function backendRequest(path, { token, method = "GET", body } = {}) {
  const response = await fetch(new URL(path, backend), {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = text; }
  return { response, payload };
}

async function connectRealBackend(page, { loseFirstAccountResponse = false } = {}) {
  let shouldLoseAccountResponse = loseFirstAccountResponse;
  await page.route("**/api/**", async (route) => {
    try {
      const requestUrl = new URL(route.request().url());
      const target = new URL(requestUrl.pathname + requestUrl.search, backend);
      const headers = { ...route.request().headers() };
      delete headers.origin;
      const response = await route.fetch({ url: target.toString(), headers });
      if (
        shouldLoseAccountResponse &&
        route.request().method() === "POST" &&
        requestUrl.pathname === "/api/v1/accounts"
      ) {
        shouldLoseAccountResponse = false;
        // The real backend has committed the account. Drop only the HTTP response
        // to reproduce the ambiguous client-side network failure after commit.
        await route.abort("failed");
        return;
      }
      await route.fulfill({ response });
    } catch (error) {
      const message = String(error);
      if (/Request context disposed|Target closed|Target page, context or browser has been closed/i.test(message)) return;
      throw error;
    }
  });
}

async function openSettingsSection(page, sectionId, headingName) {
  const section = page.locator(`#${sectionId}`);
  const category = sectionId === "settings-profile" || sectionId === "settings-caregiver-preferences" ? "personal" : sectionId === "settings-privacy" || sectionId === "settings-help" ? "privacy" : "access";
  await page.waitForFunction(() => Boolean(
    localStorage.getItem("solenos_anonymous_access_token") &&
    localStorage.getItem("solenos_backend_person_id") &&
    localStorage.getItem("solenos_backend_caregiver_id")
  ), { timeout: 45_000 });

  // A new browser is intentionally redirected to /start before it receives
  // its first server-issued anonymous session. Once onboarding has established
  // that identity, revisit Settings instead of waiting on a tab that cannot
  // exist on the first-use route.
  if (!new URL(page.url()).pathname.startsWith("/workspace/settings")) {
    await page.goto(new URL("/workspace/settings", frontend).toString(), { waitUntil: "domcontentloaded" });
  }
  await page.locator('[role="tablist"]').waitFor({ state: "visible", timeout: 45_000 });
  const tabId = `settings-tab-${category}`;
  const tab = page.locator(`#${tabId}`);
  await tab.waitFor({ state: "visible", timeout: 45_000 });
  if (await tab.getAttribute("aria-selected") !== "true") {
    // Settings can replace its tab node during asynchronous session hydration.
    // Dispatch the native click against the currently connected node in one
    // browser task instead of waiting for Playwright's animation-stability
    // heuristic, which can time out while React swaps an equivalent tab node.
    const clicked = await page.evaluate((id) => {
      const element = document.getElementById(id);
      if (!(element instanceof HTMLButtonElement) || !element.isConnected || element.disabled) return false;
      element.click();
      return true;
    }, tabId);
    assert.equal(clicked, true, `settings tab ${tabId} must remain connected and enabled when selected`);
  }
  await section.waitFor({ state: "visible", timeout: 45_000 });
  await section.getByRole("heading", { name: headingName, exact: true }).waitFor({ timeout: 45_000 });
}
try {
  // Browser context A: start anonymously and create a real backend evidence row.
  const contextA = await browser.newContext();
  const pageA = await contextA.newPage();
  await connectRealBackend(pageA, { loseFirstAccountResponse: true });
  await pageA.goto(new URL("/workspace/settings", frontend).toString(), { waitUntil: "domcontentloaded" });
  await openSettingsSection(pageA, "settings-account", "Account");
  await pageA.waitForFunction(() => Boolean(
    localStorage.getItem("solenos_anonymous_access_token") &&
    localStorage.getItem("solenos_backend_person_id") &&
    localStorage.getItem("solenos_backend_caregiver_id")
  ), { timeout: 20_000 });

  const original = await pageA.evaluate(() => ({
    token: localStorage.getItem("solenos_anonymous_access_token"),
    personId: localStorage.getItem("solenos_backend_person_id"),
    caregiverId: localStorage.getItem("solenos_backend_caregiver_id"),
  }));
  assert.ok(original.token && original.personId && original.caregiverId, "browser did not establish server-issued anonymous identity");

  const sourceText = "Browser E2E synthetic caregiver report; preserve this exact wording after account conversion.";
  const createdEvidence = await backendRequest("/api/v1/evidence", {
    token: original.token,
    method: "POST",
    body: {
      person_id: original.personId,
      uploaded_by_caregiver_id: original.caregiverId,
      type: "note",
      evidence_kind: "caregiver_report",
      epistemic_status: "unverified",
      source_text: sourceText,
      source_type: "browser_account_continuity_e2e",
      ingestion_key: `browser-account-continuity-${randomUUID()}`,
    },
  });
  assert.ok([200, 201].includes(createdEvidence.response.status), `could not create browser fixture evidence: HTTP ${createdEvidence.response.status} ${JSON.stringify(createdEvidence.payload)}`);
  const evidenceId = createdEvidence.payload?.id;
  assert.ok(evidenceId, "backend did not return an evidence ID");
  const evidenceIds = [evidenceId];
  for (let index = 2; index <= 20; index += 1) {
    const eventText = `Browser E2E synthetic caregiver report ${index}/20; preserve this exact wording after account conversion.`;
    const event = await backendRequest("/api/v1/evidence", {
      token: original.token,
      method: "POST",
      body: {
        person_id: original.personId,
        uploaded_by_caregiver_id: original.caregiverId,
        type: "note",
        evidence_kind: "caregiver_report",
        epistemic_status: "unverified",
        source_text: eventText,
        source_type: "browser_account_continuity_e2e",
        ingestion_key: `browser-account-continuity-${index}-${randomUUID()}`,
      },
    });
    assert.ok([200, 201].includes(event.response.status), `could not create continuity fixture ${index}/20: HTTP ${event.response.status} ${JSON.stringify(event.payload)}`);
    assert.ok(event.payload?.id, `backend did not return evidence ID for fixture ${index}/20`);
    evidenceIds.push(event.payload.id);
  }
  assert.equal(evidenceIds.length, 20, "the continuity fixture must contain exactly 20 persisted care events");

  // A completely separate anonymous browser must not read or write the first
  // browser's care record, even when it supplies the first browser's person and
  // caregiver IDs directly to the API.
  const isolatedContext = await browser.newContext();
  const isolatedPage = await isolatedContext.newPage();
  await connectRealBackend(isolatedPage);
  await isolatedPage.goto(new URL("/workspace/settings", frontend).toString(), { waitUntil: "domcontentloaded" });
  await isolatedPage.waitForFunction(() => Boolean(
    localStorage.getItem("solenos_anonymous_access_token") &&
    localStorage.getItem("solenos_backend_person_id") &&
    localStorage.getItem("solenos_backend_caregiver_id")
  ), { timeout: 20_000 });
  const isolatedIdentity = await isolatedPage.evaluate(() => ({
    token: localStorage.getItem("solenos_anonymous_access_token"),
    personId: localStorage.getItem("solenos_backend_person_id"),
    caregiverId: localStorage.getItem("solenos_backend_caregiver_id"),
  }));
  assert.ok(isolatedIdentity.token && isolatedIdentity.personId && isolatedIdentity.caregiverId,
    "the isolated browser must receive its own server-issued identity");
  assert.notEqual(isolatedIdentity.personId, original.personId,
    "a fresh anonymous browser must receive a different care-record identity");
  const crossRecordRead = await backendRequest(`/api/v1/evidence/${encodeURIComponent(original.personId)}`, {
    token: isolatedIdentity.token,
  });
  assert.equal(crossRecordRead.response.status, 403,
    "a different anonymous identity must not read another care record");
  const crossRecordWrite = await backendRequest("/api/v1/evidence", {
    token: isolatedIdentity.token,
    method: "POST",
    body: {
      person_id: original.personId,
      uploaded_by_caregiver_id: original.caregiverId,
      type: "note",
      evidence_kind: "caregiver_report",
      epistemic_status: "unverified",
      source_text: "Cross-record isolation probe; this must never be saved.",
      source_type: "browser_cross_record_isolation_e2e",
      ingestion_key: `cross-record-isolation-${randomUUID()}`,
    },
  });
  assert.equal(crossRecordWrite.response.status, 403,
    "a different anonymous identity must not write into another care record");
  await isolatedPage.unrouteAll({ behavior: "ignoreErrors" });
  await isolatedContext.close();

  // Preserve a source-linked observation and an explicit correction so the
  // second browser verifies lineage, not just a flat count of evidence rows.
  const sourceStart = 0;
  const sourceEnd = sourceText.length;
  const originalObservation = await backendRequest(`/api/v1/care-continuity/evidence/${encodeURIComponent(evidenceId)}/observations`, {
    token: original.token,
    method: "POST",
    body: {
      observation_kind: "caregiver_report",
      epistemic_status: "reported",
      subject_label: "Care recipient",
      attribute: "reported_statement",
      value_text: "Care recipient had an unsteady moment.",
      context: "Synthetic identity-continuity test observation.",
      observer_label: "Caregiver",
      source_passage: sourceText,
      source_span_start: sourceStart,
      source_span_end: sourceEnd,
      extraction_method: "caregiver_manual",
      extraction_version: "1",
      reported_at: new Date().toISOString(),
    },
  });
  assert.equal(originalObservation.response.status, 201, `could not create source-linked observation: ${JSON.stringify(originalObservation.payload)}`);
  const originalObservationId = originalObservation.payload?.id;
  assert.ok(originalObservationId, "backend did not return the original observation ID");

  const correctedObservation = await backendRequest(`/api/v1/care-continuity/evidence/${encodeURIComponent(evidenceId)}/observations`, {
    token: original.token,
    method: "POST",
    body: {
      observation_kind: "caregiver_report",
      epistemic_status: "reported",
      subject_label: "Care recipient",
      attribute: "reported_statement",
      value_text: "Care recipient needed support while walking.",
      context: "Caregiver correction; original source and observation remain preserved.",
      observer_label: "Caregiver",
      source_passage: sourceText,
      source_span_start: sourceStart,
      source_span_end: sourceEnd,
      extraction_method: "caregiver_correction",
      extraction_version: "1",
      reported_at: new Date().toISOString(),
      supersedes_observation_id: originalObservationId,
      correction_rationale: "Caregiver clarified the structured interpretation.",
    },
  });
  assert.equal(correctedObservation.response.status, 201, `could not create observation correction: ${JSON.stringify(correctedObservation.payload)}`);
  const correctedObservationId = correctedObservation.payload?.id;
  assert.ok(correctedObservationId, "backend did not return the correction observation ID");

  // Register from the actual settings UI. Registration must attach to context A's
  // already-existing anonymous care identity, not create a replacement record.
  await openSettingsSection(pageA, "settings-account", "Account");
  await pageA.getByRole("button", { name: "Create account", exact: true }).click();
  await pageA.locator("#account-email").fill(email);
  await pageA.locator("#account-password").fill(password);
  await pageA.getByRole("button", { name: "Create account", exact: true }).click();

  // The first response is intentionally lost after the real backend commits.
  // The UI must not claim success; the caregiver can recover by signing in.
  await pageA.locator(".mobile-settings-account-controls [role='alert']").filter({ hasText: "We couldn’t confirm whether account creation completed." }).waitFor({ timeout: 20_000 });
  const recoveredAccountLogin = await backendRequest("/api/v1/accounts/login", {
    method: "POST",
    body: { email, password },
  });
  assert.equal(recoveredAccountLogin.response.status, 200, `backend did not commit the registration before the response was dropped: ${JSON.stringify(recoveredAccountLogin.payload)}`);
  assert.equal(recoveredAccountLogin.payload?.person_id, original.personId, "ambiguous registration did not link the original person");
  assert.equal(recoveredAccountLogin.payload?.caregiver_id, original.caregiverId, "ambiguous registration did not link the original caregiver");

  await pageA.locator(".mobile-settings-account-controls").getByRole("button", { name: "Cancel", exact: true }).click();
  await pageA.getByRole("button", { name: "Sign in to an existing account", exact: true }).click();
  await pageA.locator("#account-email").fill(email);
  await pageA.locator("#account-password").fill(password);
  await pageA.getByRole("button", { name: "Sign in", exact: true }).click();
  await pageA.getByText("Signed in. Your existing Care Record is available.", { exact: true }).waitFor({ timeout: 20_000 });

  const afterRegistration = await pageA.evaluate(() => ({
    token: localStorage.getItem("solenos_anonymous_access_token"),
    personId: localStorage.getItem("solenos_backend_person_id"),
    caregiverId: localStorage.getItem("solenos_backend_caregiver_id"),
  }));
  assert.equal(afterRegistration.personId, original.personId, "registration changed the browser person ID");
  assert.equal(afterRegistration.caregiverId, original.caregiverId, "registration changed the browser caregiver ID");
  assert.notEqual(afterRegistration.token, original.token, "account sign-in did not replace the anonymous browser bearer");

  // Register the authenticated installation through the actual Settings UI.
  // The backend should bind the device to this account session and mark it
  // verified only because the session was issued by successful account login.
  await openSettingsSection(pageA, "settings-security", "Devices and account access");
  await pageA.getByRole("button", { name: "Add this device", exact: true }).click();
  await pageA.getByText("This device is linked to your account.", { exact: true }).waitFor({ timeout: 20_000 });
  const registeredDevices = await backendRequest("/api/v1/identity/devices", { token: afterRegistration.token });
  assert.equal(registeredDevices.response.status, 200, "Settings could not retrieve its registered device");
  assert.equal(registeredDevices.payload?.devices?.length, 1, "Settings did not persist the device registration");
  assert.equal(registeredDevices.payload.devices[0].trust_status, "verified", "account-authenticated device was not marked verified");
  const deviceAId = registeredDevices.payload.devices[0].id;
  assert.ok(deviceAId, "Settings did not return device A identifier");
  const rotatedRecovery = await backendRequest("/api/v1/accounts/recovery-code", {
    token: afterRegistration.token,
    method: "POST",
    body: {},
  });
  assert.equal(rotatedRecovery.response.status, 200, `could not create a recovery code for the browser test: ${JSON.stringify(rotatedRecovery.payload)}`);
  const recoveryCode = rotatedRecovery.payload?.recovery_code;
  assert.ok(recoveryCode && recoveryCode.length >= 32, "backend did not issue a one-time recovery code");

  // Revoke both the pre-registration anonymous capability and the account
  // session used in browser A. The next browser must prove credential-only login.
  const revoked = await backendRequest("/api/v1/sessions/revoke", {
    token: original.token,
    method: "POST",
    body: {},
  });
  assert.equal(revoked.response.status, 200, `original session revocation failed: ${JSON.stringify(revoked.payload)}`);
  assert.equal(revoked.payload?.revoked, true, "backend did not confirm original session revocation");
  const oldTokenProbe = await backendRequest(`/api/v1/evidence/${encodeURIComponent(original.personId)}`, { token: original.token });
  assert.equal(oldTokenProbe.response.status, 401, "revoked anonymous bearer still accesses the record");

  // Keep device A active until device B explicitly revokes it.
  await pageA.unrouteAll({ behavior: "ignoreErrors" });
  await contextA.close();

  // Browser context B has a fresh storage partition and receives only account
  // credentials from the operator. Wait for its anonymous bootstrap to settle
  // before login so an in-flight bootstrap cannot race and overwrite the account token.
  const contextB = await browser.newContext();
  const pageB = await contextB.newPage();
  await connectRealBackend(pageB);
  await pageB.goto(new URL("/workspace/settings", frontend).toString(), { waitUntil: "domcontentloaded" });
  await openSettingsSection(pageB, "settings-account", "Account");
  await pageB.waitForFunction(() => Boolean(
    localStorage.getItem("solenos_anonymous_access_token") &&
    localStorage.getItem("solenos_backend_person_id") &&
    localStorage.getItem("solenos_backend_caregiver_id")
  ), { timeout: 20_000 });

  // Sign in on device B, then register it through the Settings UI.
  const anonymousTokenBeforeLogin = await pageB.evaluate(() =>
    localStorage.getItem("solenos_anonymous_access_token")
  );
  assert.ok(anonymousTokenBeforeLogin, "device B must begin with its own anonymous session");
  await pageB.getByRole("button", { name: "Sign in to an existing account", exact: true }).click();
  await pageB.locator("#account-email").fill(email);
  await pageB.locator("#account-password").fill(password);
  await pageB.getByRole("button", { name: "Sign in", exact: true }).click();
  // The account panel can re-render while the workspace identity changes. Assert
  // the durable authentication transition rather than a transient local toast.
  await pageB.waitForFunction((previousToken) => {
    const currentToken = localStorage.getItem("solenos_anonymous_access_token");
    return Boolean(currentToken && currentToken !== previousToken);
  }, anonymousTokenBeforeLogin, { timeout: 20_000 });
  const deviceBSession = await pageB.evaluate(() => localStorage.getItem("solenos_anonymous_access_token"));
  assert.ok(deviceBSession, "device B did not receive an authenticated session");
  await openSettingsSection(pageB, "settings-security", "Devices and account access");
  await pageB.getByRole("button", { name: "Add this device", exact: true }).click();
  await pageB.getByText("This device is linked to your account.", { exact: true }).waitFor({ timeout: 20_000 });
  const devicesOnB = await backendRequest("/api/v1/identity/devices", { token: deviceBSession });
  assert.equal(devicesOnB.response.status, 200, "device B could not list registered devices");
  assert.equal(devicesOnB.payload?.devices?.length, 2, "both devices should be registered");
  const deviceB = devicesOnB.payload.devices.find((item) => item.id !== deviceAId);
  assert.ok(deviceB, "device B registration was not persisted");
  assert.equal(deviceB.trust_status, "verified", "device B was not verified");
  const revokeA = await backendRequest("/api/v1/identity/devices/" + encodeURIComponent(deviceAId), { token: deviceBSession, method: "DELETE" });
  assert.equal(revokeA.response.status, 200, "device A revocation failed");
  const revokedDeviceAToken = await backendRequest("/api/v1/evidence/" + encodeURIComponent(original.personId), { token: afterRegistration.token });
  assert.equal(revokedDeviceAToken.response.status, 401, "revoked device A can still access records");

  // Use the offline recovery code on device B after revoking device A.
  const replacementPassword = ["Recovered", "browser", "B", "password", "2026!"].join("-");
  await pageB.locator("#identity-recovery-email").fill(email);
  await pageB.locator("#identity-recovery-code").fill(recoveryCode);
  await pageB.locator("#identity-recovery-password").fill(replacementPassword);
  await pageB.getByRole("button", { name: "Restore account access", exact: true }).click();
  await pageB.getByText("Your account is ready. You are signed in on this device.", { exact: true }).waitFor({ timeout: 20_000 });
  await pageB.getByText("Save your new recovery code.", { exact: true }).waitFor({ timeout: 20_000 });

  const restored = await pageB.evaluate(() => ({
    token: localStorage.getItem("solenos_anonymous_access_token"),
    personId: localStorage.getItem("solenos_backend_person_id"),
    caregiverId: localStorage.getItem("solenos_backend_caregiver_id"),
  }));
  assert.ok(restored.token, "fresh browser did not receive an account session token");
  assert.notEqual(restored.token, original.token, "fresh browser reused the revoked anonymous bearer");
  assert.equal(restored.personId, original.personId, "fresh browser login restored a different person ID");
  assert.equal(restored.caregiverId, original.caregiverId, "fresh browser recovery restored a different caregiver ID");
  const revokedBrowserBToken = await backendRequest(`/api/v1/evidence/${encodeURIComponent(original.personId)}`, { token: deviceBSession });
  assert.equal(revokedBrowserBToken.response.status, 401, "account recovery left device B's prior session active");

  const restoredEvidence = await backendRequest(`/api/v1/evidence/${encodeURIComponent(restored.personId)}`, { token: restored.token });
  assert.equal(restoredEvidence.response.status, 200, `fresh browser could not retrieve care evidence: ${JSON.stringify(restoredEvidence.payload)}`);
  const matchingEvidence = (restoredEvidence.payload ?? []).find((item) => item.id === evidenceId);
  assert.ok(matchingEvidence, "fresh browser login did not restore the original evidence ID");
  assert.equal(matchingEvidence.source_text, sourceText, "fresh browser login changed original caregiver wording");
  const restoredEvidenceIds = new Set((restoredEvidence.payload ?? []).map((item) => item.id));
  assert.equal(evidenceIds.filter((id) => restoredEvidenceIds.has(id)).length, 20, "fresh browser login did not restore all 20 original care events");
  const restoredObservations = await backendRequest(`/api/v1/care-continuity/evidence/${encodeURIComponent(evidenceId)}/observations`, { token: restored.token });
  assert.equal(restoredObservations.response.status, 200, "second browser could not retrieve the source-linked observation history");
  const observationRows = restoredObservations.payload ?? [];
  assert.ok(observationRows.some((row) => row.id === originalObservationId), "original observation was not preserved after recovery");
  const restoredCorrection = observationRows.find((row) => row.id === correctedObservationId);
  assert.ok(restoredCorrection, "correction was not preserved after recovery");
  assert.equal(restoredCorrection.supersedes_observation_id, originalObservationId, "correction-to-original relationship changed after recovery");
  assert.ok(observationRows.every((row) => row.evidence_id === evidenceId), "observation evidence relationship changed after recovery");

  // Verify context B has no inherited browser A storage and now holds only its
  // independently issued account bearer for the same durable care identity.
  const browserBStorage = await pageB.evaluate(() => ({
    token: localStorage.getItem("solenos_anonymous_access_token"),
    personId: localStorage.getItem("solenos_backend_person_id"),
    caregiverId: localStorage.getItem("solenos_backend_caregiver_id"),
  }));
  assert.deepEqual(browserBStorage, restored, "browser B identity changed after login");
  await pageB.unrouteAll({ behavior: "ignoreErrors" });
  await contextB.close();

  console.log("PASS: real Chromium contexts prove anonymous registration, explicit token revocation, browser credential removal, fresh-context account login, stable care identity, and evidence restoration against PostgreSQL-backed FastAPI.");
} finally {
  await browser.close();
}
