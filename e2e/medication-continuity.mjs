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

async function addReviewedMedication(token, medicationName) {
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
  return { medicationId: created.payload.medication_id, medicationName };
}

async function createReviewedMedication(label, medicationName) {
  const session = await request("/api/v1/sessions/anonymous", {
    method: "POST",
    body: { caregiver_name: label },
  });
  assert.equal(session.status, 201, JSON.stringify(session.payload));
  const identity = {
    token: session.payload.access_token,
    personId: session.payload.person.id,
    caregiverId: session.payload.caregiver.id,
    expiresAt: session.payload.expires_at,
  };
  return { ...identity, ...(await addReviewedMedication(identity.token, medicationName)) };
}

async function createAppointmentMedicationQuestion(identity, reportText, key, expectedFields = []) {
  const workspace = await request("/api/v1/appointment-workspaces", {
    token: identity.token,
    method: "POST",
    body: {
      status: "outcome_pending",
      payload: {
        visitPurpose: "Synthetic medication follow-up",
        medicationReconciliation: reportText,
      },
      change_reason: "Synthetic browser medication reconciliation",
      idempotency_key: `browser-medication-${key}-${suffix}`,
    },
  });
  assert.equal(workspace.status, 201, JSON.stringify(workspace.payload));
  const recordId = workspace.payload.id;
  const proposals = await request(`/api/v1/appointment-workspaces/${recordId}/outcome-proposals`, {
    token: identity.token,
    method: "POST",
  });
  assert.equal(proposals.status, 200, JSON.stringify(proposals.payload));
  const proposal = proposals.payload.items.find(
    (item) => item.proposed_change?.field === "medication_information",
  );
  assert.ok(proposal, "appointment medication reconciliation must produce a reviewable proposal");
  assert.equal(
    proposal.proposed_change.medication_match_status,
    "unique_current_medication_match",
    "the appointment report must match the exact current medication",
  );
  const accepted = await request(
    `/api/v1/appointment-workspaces/${recordId}/outcome-proposals/${proposal.id}/review`,
    { token: identity.token, method: "POST", body: { decision: "accept", understanding_confirmed: true } },
  );
  assert.equal(accepted.status, 200, JSON.stringify(accepted.payload));

  const intelligence = await request("/api/v1/care-continuity/medications/intelligence", {
    token: identity.token,
  });
  assert.equal(intelligence.status, 200, JSON.stringify(intelligence.payload));
  const question = intelligence.payload.unresolved_treatment_questions.find(
    (item) => item.subject_id === identity.medicationId,
  );
  assert.ok(question, "the appointment change must create a professional confirmation question");
  assert.deepEqual(question.required_fields || [], expectedFields);
  return question;
}

async function recordAdministrationAndSupplyReports(identity, medication) {
  const saved = await request("/api/v1/daily/log", {
    token: identity.token,
    method: "POST",
    body: {
      person_id: identity.personId,
      caregiver_id: identity.caregiverId,
      capture_kind: "medicine",
      capture_idempotency_key: `browser-administration-supply-${suffix}`,
      medications: [
        { medication_id: medication.medicationId, medication_name: medication.medicationName, status: "given", dose: "5 mg", note: "Caregiver reports the morning dose was given." },
        { medication_id: medication.medicationId, medication_name: medication.medicationName, status: "missed", dose: "5 mg", note: "The evening dose was not taken." },
        { medication_id: medication.medicationId, medication_name: medication.medicationName, status: "withheld", dose: "5 mg", note: "The dose was withheld while the caregiver sought professional advice." },
        { medication_id: medication.medicationId, medication_name: medication.medicationName, status: "refused", dose: "5 mg", note: "The person declined the dose." },
        { medication_id: medication.medicationId, medication_name: medication.medicationName, status: "uncertain", dose: "5 mg", note: "The caregiver is unsure whether the dose was taken." },
        { medication_id: medication.medicationId, medication_name: medication.medicationName, status: "scheduled", scheduled_for: new Date(Date.now() + 60 * 60 * 1000).toISOString(), note: "An upcoming dose is planned." },
        { medication_id: medication.medicationId, medication_name: medication.medicationName, status: "out_of_stock", note: "The household has no supply left." },
        { medication_id: medication.medicationId, medication_name: medication.medicationName, status: "running_low", note: "Only two doses remain in the supply." },
        { medication_id: medication.medicationId, medication_name: medication.medicationName, status: "refill_requested", note: "A refill request was submitted to the pharmacy." },
        { medication_id: medication.medicationId, medication_name: medication.medicationName, status: "pharmacy_unavailable", note: "The pharmacy reports that this medicine is unavailable." },
      ],
      vitals: [],
      scales: [],
      notes: "",
    },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.payload));
  const intelligence = await request("/api/v1/care-continuity/medications/intelligence", {
    token: identity.token,
  });
  assert.equal(intelligence.status, 200, JSON.stringify(intelligence.payload));
  assert.equal(intelligence.payload.counts.reported_given_doses, 1);
  assert.equal(intelligence.payload.counts.reported_missed_or_not_taken_doses, 1);
  assert.equal(intelligence.payload.counts.reported_withheld_doses, 1);
  assert.equal(intelligence.payload.counts.reported_refusals, 1);
  assert.equal(intelligence.payload.counts.reported_uncertain_administration, 1);
  assert.equal(intelligence.payload.counts.scheduled_doses_not_confirmed_as_given, 1);
  assert.equal(intelligence.payload.counts.reported_availability_issues, 4);
}

async function createUnmatchedMedicationReport(identity, medicationName) {
  const saved = await request("/api/v1/daily/log", {
    token: identity.token,
    method: "POST",
    body: {
      person_id: identity.personId,
      caregiver_id: identity.caregiverId,
      capture_kind: "medicine",
      capture_idempotency_key: `browser-unmatched-medication-${suffix}`,
      medications: [{
        medication_name: medicationName,
        status: "discontinued",
        note: "The hospital discharge paperwork reportedly says this medicine was discontinued. Current instructions need confirmation.",
      }],
      vitals: [],
      scales: [],
      notes: "",
    },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.payload));
  const intelligence = await request("/api/v1/care-continuity/medications/intelligence", {
    token: identity.token,
  });
  assert.equal(intelligence.status, 200, JSON.stringify(intelligence.payload));
  const question = intelligence.payload.unresolved_treatment_questions.find(
    (item) => item.subject_type === "medication_report" && item.reported_medication_name === medicationName,
  );
  assert.ok(question, "a medicine report without an existing medication ID must remain visible as unmatched");
  return question;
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
  await page.getByRole("heading", { name: "Medicine information" }).waitFor({ state: "visible", timeout: 30000 });
  return { context, page };
}

try {
  const ownerMedication = `SolenOS E2E medicine ${suffix}`;
  const ownerDoseMedication = `SolenOS E2E dose medicine ${suffix}`;
  const otherMedication = `Private other-person medicine ${suffix}`;
  const owner = await createReviewedMedication("Medication continuity E2E owner", ownerMedication);
  const other = await createReviewedMedication("Medication continuity E2E other", otherMedication);
  const doseMedication = await addReviewedMedication(owner.token, ownerDoseMedication);
  const genericMedication = await addReviewedMedication(owner.token, `SolenOS E2E generic medicine ${suffix}`);
  await recordAdministrationAndSupplyReports(owner, owner);
  const unmatchedMedicationName = `SolenOS E2E unmatched medicine ${suffix}`;
  const unmatchedQuestion = await createUnmatchedMedicationReport(owner, unmatchedMedicationName);
  const unmatchedMedication = await request("/api/v1/care-continuity/medications", {
    token: owner.token,
    method: "POST",
    body: { name: unmatchedMedicationName },
  });
  assert.equal(unmatchedMedication.status, 201, JSON.stringify(unmatchedMedication.payload));
  const stopQuestion = await createAppointmentMedicationQuestion(
    owner,
    `The prescriber discontinued ${ownerMedication}. Please confirm the current instructions.`,
    "discontinuation",
  );
  const doseQuestion = await createAppointmentMedicationQuestion(
    { ...owner, ...doseMedication },
    `Dose changed to 10 mg once daily for ${ownerDoseMedication}.`,
    "dose-change",
    ["dose"],
  );
  const genericInstructionQuestion = await createAppointmentMedicationQuestion(
    { ...owner, ...genericMedication },
    `A new prescription was issued for ${genericMedication.medicationName}. Please confirm the exact instructions.`,
    "generic-instruction",
  );

  const ownerView = await openCareInformation(owner);
  const stopCard = ownerView.page.locator(".medication-continuity-panel__item").filter({ hasText: ownerMedication });
  await stopCard.getByRole("heading", { name: ownerMedication }).waitFor({ state: "visible", timeout: 30000 });
  await ownerView.page.getByRole("heading", { name: "Doses reported as given" }).waitFor({ state: "visible", timeout: 30000 });
  await ownerView.page.getByRole("heading", { name: "Doses reported as not taken" }).waitFor({ state: "visible", timeout: 30000 });
  await ownerView.page.getByRole("heading", { name: "Doses not given on purpose" }).waitFor({ state: "visible", timeout: 30000 });
  await ownerView.page.getByRole("heading", { name: "Doses the person did not want to take" }).waitFor({ state: "visible", timeout: 30000 });
  await ownerView.page.getByRole("heading", { name: "Not sure whether the dose was taken" }).waitFor({ state: "visible", timeout: 30000 });
  await ownerView.page.getByRole("heading", { name: "Planned doses (not confirmed as taken)" }).waitFor({ state: "visible", timeout: 30000 });
  await ownerView.page.getByRole("heading", { name: "Problems getting this medicine" }).waitFor({ state: "visible", timeout: 30000 });
  const appointmentNotes = ownerView.page.locator(".medication-continuity-panel__section").filter({
    has: ownerView.page.getByRole("heading", { name: "Medicine notes from appointments" }),
  });
  await appointmentNotes.getByText("Added by Medication continuity E2E owner", { exact: false }).first().waitFor({ state: "visible", timeout: 30000 });
  await appointmentNotes.getByText("The prescriber discontinued", { exact: false }).first().waitFor({ state: "visible", timeout: 30000 });
  await ownerView.page.getByText("Only two doses remain in the supply.", { exact: false }).waitFor({ state: "visible", timeout: 30000 });
  await ownerView.page.getByText("The pharmacy reports that this medicine is unavailable.", { exact: false }).waitFor({ state: "visible", timeout: 30000 });
  await stopCard.getByText("Check this medicine change", { exact: true }).click();
  await stopCard.getByLabel("Medicine status the doctor or pharmacist confirmed").selectOption("discontinued");
  await stopCard.getByLabel("Who confirmed this?").selectOption("prescriber");
  await stopCard.getByLabel("What did they confirm?").fill(
    "The prescriber confirmed this medicine was discontinued at the appointment.",
  );
  await stopCard.getByRole("button", { name: "Save confirmed information" }).click();
  await ownerView.page.getByText(
    "Your update was saved. It records what you said the doctor or pharmacist confirmed. SolenOS has not checked the prescription itself.",
    { exact: true },
  ).waitFor({ state: "visible", timeout: 30000 });
  await stopCard.getByText("Reported status: discontinued", { exact: true }).waitFor({ state: "visible", timeout: 30000 });
  await stopCard.getByText("5 mg once daily", { exact: true }).waitFor({ state: "visible", timeout: 30000 });

  const doseCard = ownerView.page.locator(".medication-continuity-panel__item").filter({ hasText: ownerDoseMedication });
  await doseCard.getByText("Check this medicine change", { exact: true }).click();
  assert.equal(await doseCard.getByLabel("Medicine status the doctor or pharmacist confirmed").count(), 0,
    "instruction-only reviews must not ask the caregiver to confirm medication status");
  await doseCard.getByLabel("Who confirmed this?").selectOption("prescriber");
  await doseCard.getByLabel("New dose (required)").fill("10 mg once daily");
  await doseCard.getByLabel("What did they confirm?").fill(
    "The prescriber confirmed the new dose is 10 mg once daily.",
  );
  await doseCard.getByRole("button", { name: "Save confirmed information" }).click();
  await doseCard.getByText("Dose:", { exact: false }).waitFor({ state: "visible", timeout: 30000 });
  await doseCard.getByText("10 mg once daily", { exact: true }).waitFor({ state: "visible", timeout: 30000 });
  await doseCard.getByText("Reported status: active", { exact: true }).waitFor({ state: "visible", timeout: 30000 });

  const genericCard = ownerView.page.locator(".medication-continuity-panel__item").filter({ hasText: genericMedication.medicationName });
  await genericCard.getByText("Check this medicine change", { exact: true }).click();
  assert.equal(await genericCard.getByLabel("Medicine status the doctor or pharmacist confirmed").count(), 0,
    "a generic instruction-only report must not ask for medicine status");
  await genericCard.getByLabel("Which medicine instruction did they confirm?").selectOption("dose");
  await genericCard.getByLabel("New dose confirmed").fill("10 mg once daily");
  await genericCard.getByLabel("Who confirmed this?").selectOption("prescriber");
  await genericCard.getByLabel("What did they confirm?").fill(
    "The prescriber confirmed the new prescription uses 10 mg once daily.",
  );
  await genericCard.getByRole("button", { name: "Save confirmed information" }).click();
  await genericCard.getByText("10 mg once daily", { exact: true }).waitFor({ state: "visible", timeout: 30000 });
  await genericCard.getByText("Reported status: active", { exact: true }).waitFor({ state: "visible", timeout: 30000 });

  const unmatchedSection = ownerView.page.getByRole("region", { name: "Medicine changes not linked to a medicine record" });
  await unmatchedSection.getByText(unmatchedMedicationName, { exact: true }).waitFor({ state: "visible", timeout: 30000 });
  await unmatchedSection.getByLabel("Choose the matching medicine record").selectOption(unmatchedMedication.payload.medication_id);
  await unmatchedSection.getByRole("button", { name: "Link this report" }).click();
  await ownerView.page.getByText(
    "The report is linked to the medicine record you chose. The reported change still needs to be checked with a doctor or pharmacist.",
    { exact: true },
  ).waitFor({ state: "visible", timeout: 30000 });
  const unmatchedCard = ownerView.page.locator(".medication-continuity-panel__item").filter({ hasText: unmatchedMedicationName });
  await unmatchedCard.getByText("Check this medicine change", { exact: true }).click();
  await unmatchedCard.getByLabel("Medicine status the doctor or pharmacist confirmed").selectOption("discontinued");
  await unmatchedCard.getByLabel("Who confirmed this?").selectOption("prescriber");
  await unmatchedCard.getByLabel("What did they confirm?").fill(
    "The prescriber confirmed this medicine was discontinued in the discharge plan.",
  );
  await unmatchedCard.getByRole("button", { name: "Save confirmed information" }).click();
  await unmatchedCard.getByText("Different instructions are recorded.", { exact: false }).waitFor({ state: "visible", timeout: 30000 });

  // A full reload must reconstruct the medication changes from PostgreSQL,
  // not from component state left over after the save response.
  await ownerView.page.reload({ waitUntil: "domcontentloaded" });
  await ownerView.page.getByRole("heading", { name: "Medicine information" }).waitFor({ state: "visible", timeout: 30000 });
  await ownerView.page.getByText("Reported status: discontinued", { exact: true }).waitFor({ state: "visible", timeout: 30000 });
  await ownerView.page.getByText("10 mg once daily", { exact: true }).waitFor({ state: "visible", timeout: 30000 });

  assert.equal(await ownerView.page.getByText("Check this medicine change", { exact: true }).count(), 0,
    "completed medication reviews must leave the unresolved review queue");
  assert.ok(stopQuestion.question.includes(ownerMedication));
  assert.ok(doseQuestion.question.includes(ownerDoseMedication));
  assert.ok(genericInstructionQuestion.question.includes(genericMedication.medicationName));
  assert.ok(unmatchedQuestion.question.includes(unmatchedMedicationName));
  assert.equal(await ownerView.page.getByRole("heading", { name: otherMedication }).count(), 0,
    "the medication panel must not display another person's medication");
  await ownerView.context.close();

  const otherView = await openCareInformation(other);
  await otherView.page.getByRole("heading", { name: otherMedication }).waitFor({ state: "visible", timeout: 30000 });
  assert.equal(await otherView.page.getByRole("heading", { name: ownerMedication }).count(), 0,
    "a second caregiver session must not see the first person's medication");
  assert.equal(await otherView.page.getByRole("heading", { name: ownerDoseMedication }).count(), 0,
    "a second caregiver session must not see another person's medication changes");
  assert.equal(await otherView.page.getByText("Check this medicine change", { exact: true }).count(), 0,
    "a second caregiver session must not see another person's medication review question");
  await otherView.context.close();

  assert.deepEqual(pageErrors, [], "medication continuity browser journey must not produce uncaught page errors");
  assert.deepEqual(consoleErrors, [], "medication continuity browser journey must not produce browser console errors");
  console.log("Medication continuity appointment-to-discontinuation-and-dose-review Chromium journey passed.");
} finally {
  await browser.close();
}
