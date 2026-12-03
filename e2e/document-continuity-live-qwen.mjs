import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const frontend = process.env.FRONTEND_URL ?? "http://127.0.0.1:3000";
const backend = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";
const timeoutMs = Number(process.env.DOCUMENT_QWEN_TIMEOUT_MS ?? 360_000);
const browser = await chromium.launch({ headless: true });
const activeContexts = new Set();

async function closeContext(context) {
  for (const page of context.pages()) {
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
  await context.close().catch(() => {});
  activeContexts.delete(context);
}
const sourceText = [
  "Discharge note.",
  "Patient walked 20 metres with a frame on 12 October during the physiotherapy session.",
  "The patient ate half of lunch during the observation period.",
  "The caregiver reported that the patient slept poorly last night.",
].join("\n");
const filename = "synthetic-document-continuity-" + randomUUID() + ".pdf";
function pdfEscape(value) {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}
function createTextPdf(text) {
  const lines = text.split(/\r?\n/);
  const pdfStream = [
    "BT /F1 12 Tf 72 740 Td",
    ...lines.map((line, index) => (index ? "0 -18 Td " : "") + "(" + pdfEscape(line) + ") Tj"),
    "ET",
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + Buffer.byteLength(pdfStream, "binary") + " >>\nstream\n" + pdfStream + "\nendstream",
  ];
  let source = "%PDF-1.4\n";
  const offsets = [];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(source, "binary"));
    source += (index + 1) + " 0 obj\n" + objects[index] + "\nendobj\n";
  }
  const xrefOffset = Buffer.byteLength(source, "binary");
  source += "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  for (const offset of offsets) source += String(offset).padStart(10, "0") + " 00000 n \n";
  source += "trailer\n<< /Size " + (objects.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xrefOffset + "\n%%EOF\n";
  return Buffer.from(source, "binary");
}
const pdfBytes = createTextPdf(sourceText);

async function request(path, { token, method = "GET", body, form } = {}) {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const attempts = method === "GET" ? 5 : 1;
  let result = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const response = await fetch(new URL(path, backend), {
      method,
      headers,
      body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const raw = await response.text();
    let payload = null;
    try { payload = raw ? JSON.parse(raw) : null; } catch { payload = raw; }
    result = { status: response.status, payload, response };
    if (![429, 502, 503, 504].includes(response.status) || attempt === attempts) return result;
    await new Promise((resolve) => setTimeout(resolve, Math.min(1_000 * attempt, 5_000)));
  }
  return result;
}

async function newSession() {
  let created = null;
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    created = await request("/api/v1/sessions/anonymous", {
      method: "POST",
      body: { caregiver_name: "Synthetic document continuity browser test" },
    });
    if (created.status === 201) return created.payload;
    if (![429, 502, 503, 504].includes(created.status) || attempt === 6) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(2_000 * attempt, 10_000)));
  }
  assert.equal(created?.status, 201, JSON.stringify(created?.payload));
  return created.payload;
}

async function openDocuments(session) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  activeContexts.add(context);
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
  page.setDefaultTimeout(20_000);
  await page.route("**/api/**", async (route) => {
    const source = new URL(route.request().url());
    const target = new URL(source.pathname + source.search, backend);
    const headers = { ...route.request().headers() };
    delete headers.origin;
    const response = await route.fetch({ url: target.toString(), headers, timeout: 210_000 });
    await route.fulfill({ response });
  });
  await page.goto(new URL("/workspace/documents", frontend).toString(), { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: /documents/i }).first().waitFor();
  return { context, page };
}

async function pollDocument(session, evidenceId) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeoutMs) {
    const result = await request("/api/v1/documents/intelligence", { token: session.access_token });
    if ([429, 502, 503, 504].includes(result.status)) {
      last = result.payload;
      await new Promise((resolve) => setTimeout(resolve, 2500));
      continue;
    }
    assert.equal(result.status, 200, JSON.stringify(result.payload));
    last = result.payload;
    const analysis = (last.items || []).find((item) => item.source_evidence_id === evidenceId);
    if (analysis?.intelligence_status === "available") return analysis;
    const job = (last.processing_jobs || []).find((item) => item.evidence_id === evidenceId);
    if (job?.status === "failed") {
      throw new Error(`Live Qwen document job failed: ${job.error_code || "no error code"}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2500));
  }
  throw new Error(`Live Qwen document analysis timed out. Last response: ${JSON.stringify(last).slice(0, 1800)}`);
}

try {
  const session = await newSession();
  const consent = await request("/api/v1/consent", {
    token: session.access_token,
    method: "POST",
    body: {
      person_id: session.person.id,
      caregiver_id: session.caregiver.id,
      medical_disclaimer_acknowledged: true,
      privacy_model_acknowledged: true,
      multi_caregiver_acknowledged: true,
      no_advertising_acknowledged: true,
      accepted_terms_version: "2026-10",
    },
  });
  assert.equal(consent.status, 200, JSON.stringify(consent.payload));
  assert.equal(consent.payload.verified, true, JSON.stringify(consent.payload));
  // data_improvement_consent is intentionally omitted: optional product-improvement
  // feedback must remain opt-in even in synthetic acceptance fixtures.

  // Exercise live Qwen handoff generation before creating background document
  // jobs. This isolates the interactive model path from worker queue contention.
  const appointment = await request("/api/v1/appointments", {
    token: session.access_token,
    method: "POST",
    body: {
      person_id: session.person.id,
      title: "Live Qwen continuity appointment",
      scheduled_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      provider: "Primary care clinician",
      healthcare_org: "Synthetic continuity clinic",
      preparation_notes: "Review the caregiver's recorded follow-up.",
      status: "scheduled",
      created_by_caregiver_id: session.caregiver.id,
    },
  });
  assert.ok([200, 201].includes(appointment.status), JSON.stringify(appointment.payload));
  assert.ok(appointment.payload?.id, "live Qwen handoff test requires a persisted appointment");

  const handoffStartedAt = Date.now();
  const handoff = await request("/api/v1/handoff-drafts/prepare", {
    token: session.access_token,
    method: "POST",
    body: {
      purpose: "professional_appointment",
      audience: "professional",
      window_days: 30,
      appointment_id: appointment.payload.id,
    },
  });
  assert.equal(handoff.status, 200, JSON.stringify(handoff.payload));
  assert.equal(handoff.payload.source_of_truth, "living_care_record", JSON.stringify(handoff.payload));
  assert.equal(handoff.payload.appointment_id, appointment.payload.id, JSON.stringify(handoff.payload));
  assert.ok(handoff.payload.source_snapshot_id && handoff.payload.source_snapshot_sha256, JSON.stringify(handoff.payload));
  assert.equal(handoff.payload.source_freshness?.status, "current", JSON.stringify(handoff.payload));
  assert.equal(handoff.payload.generation_status, "generated", JSON.stringify(handoff.payload));
  assert.equal(handoff.payload.generation?.provider, "ollama", JSON.stringify(handoff.payload.generation));
  assert.match(String(handoff.payload.generation?.model || ""), /qwen/i, JSON.stringify(handoff.payload.generation));
  assert.equal(handoff.payload.validation_status, "exact_quote_reference_validation_passed", JSON.stringify(handoff.payload));
  assert.equal(handoff.payload.read_only, true, JSON.stringify(handoff.payload));
  assert.equal(handoff.payload.creates_handoff, false, JSON.stringify(handoff.payload));
  assert.equal(handoff.payload.updates_lcr, false, JSON.stringify(handoff.payload));
  assert.equal(handoff.payload.requires_caregiver_review, true, JSON.stringify(handoff.payload));
  assert.equal(handoff.payload.source_statuses?.allergies?.status, "unavailable", JSON.stringify(handoff.payload));
  assert.equal(handoff.payload.retrieval_complete, false, JSON.stringify(handoff.payload));
  console.log("LIVE_QWEN_HANDOFF", JSON.stringify({
    generation_status: handoff.payload.generation_status,
    provider: handoff.payload.generation?.provider,
    model: handoff.payload.generation?.model,
    duration_ms: Date.now() - handoffStartedAt,
    retrieval_complete: handoff.payload.retrieval_complete,
    allergy_source_status: handoff.payload.source_statuses?.allergies?.status,
    read_only: handoff.payload.read_only,
    creates_handoff: handoff.payload.creates_handoff,
    updates_lcr: handoff.payload.updates_lcr,
  }));

  const { context, page } = await openDocuments(session);

  // Open the caregiver-facing picker so its active-record selection guard
  // is exercised exactly as it is in the real browser workflow.
  const [documentChooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Upload files", exact: true }).click(),
  ]);
  await documentChooser.setFiles({
    name: filename,
    mimeType: "application/pdf",
    buffer: pdfBytes,
  });
  await page.getByRole("heading", { name: "Save your files", exact: true }).waitFor();
  await page.getByRole("button", { name: "Save files", exact: true }).click();

  let evidence = null;
  const uploadStarted = Date.now();
  while (Date.now() - uploadStarted < 30_000) {
    const listed = await request(`/api/v1/evidence/${encodeURIComponent(session.person.id)}`, {
      token: session.access_token,
    });
    if ([429, 502, 503, 504].includes(listed.status)) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      continue;
    }
    assert.equal(listed.status, 200, JSON.stringify(listed.payload));
    evidence = listed.payload.find((item) => {
      let metadata = item.extra_metadata;
      if (typeof metadata === "string") { try { metadata = JSON.parse(metadata); } catch { metadata = {}; } }
      return metadata?.filename === filename;
    });
    if (evidence?.id) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.ok(evidence?.id, "the actual browser upload must create a persisted original document");
  const evidenceId = evidence.id;

  // Reload so the Documents page and review panel receive the persisted upload.
  // The backend may already have queued background reading; otherwise the caregiver
  // starts it from the review panel. Both are valid real-user paths.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: /documents/i }).first().waitFor();
  await page.getByText(filename, { exact: true }).first().waitFor({ timeout: 30_000 });

  const readButton = page.getByRole("button", { name: "Read document", exact: true });
  const readButtonVisible = await readButton.isVisible().catch(() => false);
  if (readButtonVisible) {
    await readButton.click();
  } else {
    await page.getByText(/SolenOS is reading this document in the background/).waitFor({ timeout: 30_000 });
  }

  const analysis = await pollDocument(session, evidenceId);
  assert.equal(analysis.extraction_status, "available");
  assert.equal(analysis.intelligence_status, "available");
  assert.equal(analysis.review_required, true, "new model candidates must require caregiver review");
  assert.equal(analysis.written_to_lcr, false, "model output must not write care facts before caregiver acceptance");
  assert.equal(analysis.model_provenance?.provider, "private_ollama", "the saved analysis must identify the real private Ollama provider");
  assert.equal(analysis.model_provenance?.model_tag, process.env.OLLAMA_MODEL ?? "qwen3.5:4b", "the saved analysis must identify the configured Qwen model");
  assert.ok(Array.isArray(analysis.observations) && analysis.observations.length > 0,
    "real Qwen inference must produce at least one reviewable source-grounded candidate");

  const candidate = analysis.observations.find((item) =>
    typeof item.source_quote === "string" &&
    item.source_quote.includes("walked 20 metres") &&
    item.source_quote.length > 0 &&
    item.observation && item.source_quote.includes(item.observation) &&
    item.subject && item.source_quote.toLowerCase().includes(item.subject.toLowerCase()),
  );
  assert.ok(candidate, `Qwen must return a verbatim, attributable mobility observation. Candidates: ${JSON.stringify(analysis.observations).slice(0, 2400)}`);

  const beforeReviewAssertions = await request(
    `/api/v1/care-continuity/assertions/${encodeURIComponent(session.person.id)}`,
    { token: session.access_token },
  );
  assert.equal(beforeReviewAssertions.status, 200, JSON.stringify(beforeReviewAssertions.payload));
  assert.ok(
    !beforeReviewAssertions.payload.some((item) =>
      item.asserted_value === candidate.observation ||
      item.source_quote === candidate.source_quote ||
      JSON.stringify(item).includes(candidate.source_quote)
    ),
    "a Qwen-extracted document candidate must not become an LCR assertion before caregiver review",
  );

  const extracted = await request(`/api/v1/documents/analyses/${encodeURIComponent(analysis.analysis_id)}`, {
    token: session.access_token,
  });
  assert.equal(extracted.status, 200, JSON.stringify(extracted.payload));
  assert.ok(extracted.payload.extracted_text.includes(candidate.source_quote),
    "the candidate quotation must be present in the persisted extraction");

  // The candidate is now shown by the real review component. Accept it through the browser.
  await page.getByText(candidate.source_quote, { exact: true }).first().waitFor({ timeout: 30_000 });
  const candidateIndex = typeof candidate.candidate_index === "number"
    ? candidate.candidate_index
    : analysis.observations.indexOf(candidate);
  assert.ok(candidateIndex >= 0, "the selected source-grounded candidate must retain its persisted candidate index");
  await page.getByTestId(`accept-document-candidate-${candidateIndex}`).click();
  await page.getByText("Added to Care Record", { exact: true }).waitFor({ timeout: 30_000 });

  const history = await request(
    `/api/v1/documents/intelligence/${encodeURIComponent(analysis.analysis_id)}/review-history`,
    { token: session.access_token },
  );
  assert.equal(history.status, 200, JSON.stringify(history.payload));
  const acceptedEvent = (history.payload.items || []).find((item) =>
    item.decision === "accept" && item.after?.source_quote === candidate.source_quote,
  );
  assert.ok(acceptedEvent?.resulting_assertion_id,
    "browser acceptance must append a durable review event linked to the resulting LCR assertion");

  const assertions = await request(
    `/api/v1/care-continuity/assertions/${encodeURIComponent(session.person.id)}`,
    { token: session.access_token },
  );
  assert.equal(assertions.status, 200, JSON.stringify(assertions.payload));
  const assertion = assertions.payload.find((item) => item.id === acceptedEvent.resulting_assertion_id);
  assert.ok(assertion, "the accepted assertion must be retrievable from the Living Care Record");
  assert.ok((assertion.evidence_ids || []).includes(evidenceId),
    "the accepted assertion must retain the exact original document evidence ID");

  const originalResponse = await fetch(new URL(`/api/v1/upload/${encodeURIComponent(evidenceId)}`, backend), {
    headers: { authorization: `Bearer ${session.access_token}` },
  });
  assert.equal(originalResponse.status, 200, "the original uploaded document must remain retrievable");
  const originalBytes = Buffer.from(await originalResponse.arrayBuffer());
  assert.deepEqual(originalBytes, pdfBytes, "the original PDF bytes must remain byte-for-byte unchanged");

  // A new browser context proves that the decision survives beyond the upload/review page state.
  await closeContext(context);
  const reopened = await openDocuments(session);
  await reopened.page.getByText("Added to Care Record", { exact: true }).waitFor({ timeout: 30_000 });
  const reloadedHistory = await request(
    `/api/v1/documents/intelligence/${encodeURIComponent(analysis.analysis_id)}/review-history`,
    { token: session.access_token },
  );
  assert.equal(reloadedHistory.status, 200, JSON.stringify(reloadedHistory.payload));
  assert.ok(reloadedHistory.payload.items.some((item) =>
    item.decision === "accept" && item.resulting_assertion_id === acceptedEvent.resulting_assertion_id,
  ), "the accepted decision must still be present after a fresh browser session");

  await closeContext(reopened.context);

  // Follow the accepted document assertion through the actual Companion UI.
  // Use a fresh browser context so the answer cannot reuse the review response.
  const companionContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  activeContexts.add(companionContext);
  await companionContext.addInitScript((identity) => {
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
  const companionPage = await companionContext.newPage();
  companionPage.setDefaultTimeout(timeoutMs);
  await companionPage.route("**/api/**", async (route) => {
    const source = new URL(route.request().url());
    const target = new URL(source.pathname + source.search, backend);
    const headers = { ...route.request().headers() };
    delete headers.origin;
    const response = await route.fetch({ url: target.toString(), headers, timeout: timeoutMs });
    await route.fulfill({ response });
  });
  await companionPage.goto(new URL("/workspace/companion", frontend).toString(), { waitUntil: "domcontentloaded" });
  await companionPage.getByRole("heading", { name: "Care Assistant", exact: true }).waitFor();
  const composer = companionPage.getByLabel("Your message");
  await companionPage.waitForFunction(() => {
    const input = document.querySelector("#companion-message-input");
    return Boolean(input && !input.disabled);
  }, null, { timeout: timeoutMs });
  await composer.fill("How far did the person walk, and what support did the document mention?");
  await companionPage.getByRole("button", { name: "Send", exact: true }).click();
  const companionReply = companionPage.locator(".companion-message.is-assistant .companion-bubble p").last();
  await companionReply.waitFor({ state: "visible", timeout: timeoutMs });
  const companionReplyText = (await companionReply.textContent()) || "";
  assert.match(companionReplyText, /20\s*(?:metres?|meters?)/i,
    "a fresh Companion question must retrieve the accepted document-backed mobility detail");
  assert.match(companionReplyText, /frame/i,
    "the Companion must preserve the support detail from the accepted source");
  await companionPage.getByRole("region", { name: "What this answer is based on" }).waitFor({ timeout: timeoutMs });
  await companionPage.getByText("Caregiver report", { exact: true }).first().waitFor({ timeout: timeoutMs });
  await closeContext(companionContext);
  process.stdout.write("PASS real Qwen extraction, browser caregiver acceptance, PostgreSQL LCR persistence, original-source retrieval, and fresh Companion answer with source attribution\n");
} finally {
  for (const context of [...activeContexts]) await closeContext(context);
  await browser.close();
}
