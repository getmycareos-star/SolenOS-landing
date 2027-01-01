// Use the same-origin API proxy in Next.js and Netlify production.
// Netlify forwards /api/* to the backend, so browser requests do not expose a backend hostname.
import { apiUrl, directApiUrl } from "@/lib/api-url";
import { caregiverSafeApiErrorMessage } from "@/lib/caregiver-language";

const API_BASE = '/api/v1'

function isPlaceholderIdentifier(value: string | null | undefined): boolean {
  if (!value?.trim()) return true
  return /^(?:demo|sample|test|fake|placeholder)(?:[-_:]|$)|^(?:current-user-id|team-moderator)$/i.test(value.trim())
}

export function getPersonId(): string {
  // The server-issued anonymous session is the only identity authority for
  // protected care APIs. A legacy localStorage ID is not proof of ownership
  // and must never override the identity bound to the bearer token.
  const id = localStorage.getItem(ANONYMOUS_PERSON_KEY)?.trim() || '';
  return isPlaceholderIdentifier(id) ? '' : id;
}

export function setPersonId(id: string): void {
  const normalized = id.trim()
  const previous = localStorage.getItem('solenos_person_id')?.trim() || ''
  const next = isPlaceholderIdentifier(normalized) ? '' : normalized
  if (!next) {
    localStorage.removeItem('solenos_person_id')
  } else {
    localStorage.setItem('solenos_person_id', next)
  }
  // Session restoration calls this for every authenticated API consumer.
  // Notify identity subscribers only when the identity actually changes;
  // otherwise a listener that restores the session can recursively trigger
  // itself through another personIdChanged event.
  if (previous !== next) {
    window.dispatchEvent(new Event('personIdChanged'))
  }
}

export function subscribeToPersonId(callback: (id: string) => void): () => void {
  const handler = () => callback(getPersonId())
  window.addEventListener('personIdChanged', handler)
  return () => window.removeEventListener('personIdChanged', handler)
}

function resolveApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`

  // These backend routes live outside the /api/v1 router. Preserve their exact
  // paths and use the shared base resolver so configured Railway deployments
  // and the same-origin Netlify proxy behave consistently.
  if (normalized === '/situation' || normalized.startsWith('/situation?')) {
    return `/api${normalized}`
  }
  if (normalized === '/api/lcr/orientation' || normalized.startsWith('/api/lcr/orientation?')) {
    return apiUrl(normalized)
  }

  return `${API_BASE.replace(/\/$/, '')}${normalized}`
}


const ANONYMOUS_TOKEN_KEY = "solenos_anonymous_access_token";
const ANONYMOUS_COOKIE_MODE_KEY = "solenos_http_only_session";
const COOKIE_AUTH_SENTINEL = "cookie-session";
const ANONYMOUS_PERSON_KEY = "solenos_backend_person_id";
const ANONYMOUS_CAREGIVER_KEY = "solenos_backend_caregiver_id";
const ANONYMOUS_EXPIRY_KEY = "solenos_anonymous_session_expires_at";
const ANONYMOUS_SESSION_REVOKED_KEY = "solenos_anonymous_session_revoked";
export const ACCOUNT_SIGNED_IN_NOTICE_STORAGE = "solenos_account_signed_in_notice";
if (typeof window !== "undefined") {
  // Storage events fire once per changed key. Compare the combined scope so
  // a person-and-caregiver switch produces one notification, not two reloads.
  let lastObservedStorageCareIdentity = [
    localStorage.getItem(ANONYMOUS_PERSON_KEY) || "",
    localStorage.getItem(ANONYMOUS_CAREGIVER_KEY) || "",
  ].join("|");
  window.addEventListener("storage", (event: StorageEvent) => {
    if (
      (event.key === ANONYMOUS_PERSON_KEY || event.key === ANONYMOUS_CAREGIVER_KEY)
      && event.oldValue !== event.newValue
    ) {
      const nextIdentity = [
        localStorage.getItem(ANONYMOUS_PERSON_KEY) || "",
        localStorage.getItem(ANONYMOUS_CAREGIVER_KEY) || "",
      ].join("|");
      if (nextIdentity === lastObservedStorageCareIdentity) return;
      lastObservedStorageCareIdentity = nextIdentity;
      window.dispatchEvent(new Event("personIdChanged"));
    }
  });
}

/** Persist both backend identities and notify scoped views on either change. */
export function setCareIdentity(personId: string, caregiverId: string): void {
  const nextPerson = isPlaceholderIdentifier(personId.trim()) ? "" : personId.trim();
  const nextCaregiver = isPlaceholderIdentifier(caregiverId.trim()) ? "" : caregiverId.trim();
  const previousPerson = localStorage.getItem(ANONYMOUS_PERSON_KEY)?.trim() || "";
  const previousCaregiver = localStorage.getItem(ANONYMOUS_CAREGIVER_KEY)?.trim() || "";
  const previousDurablePerson = localStorage.getItem("solenos_person_id")?.trim() || "";
  const backendIdentityChanged = previousPerson !== nextPerson || previousCaregiver !== nextCaregiver;

  if (nextPerson) localStorage.setItem(ANONYMOUS_PERSON_KEY, nextPerson);
  else localStorage.removeItem(ANONYMOUS_PERSON_KEY);
  if (nextCaregiver) localStorage.setItem(ANONYMOUS_CAREGIVER_KEY, nextCaregiver);
  else localStorage.removeItem(ANONYMOUS_CAREGIVER_KEY);

  // A person change is announced by setPersonId; this covers caregiver-only changes.
  setPersonId(nextPerson);
  if (backendIdentityChanged && previousDurablePerson === nextPerson) {
    window.dispatchEvent(new Event("personIdChanged"));
  }
}

/**
 * A local deletion revokes this browser's ability to silently create another
 * identity. Explicit /workspace?enter=1 is the only replacement path.
 *
 * Capture the marker before the first network await. Comparing its value after
 * the request detects a revoke from another tab while the request was pending.
 */
function captureSessionBootstrapRevocation(): string | null {
  if (typeof window === "undefined") return null;
  const marker = window.localStorage.getItem(ANONYMOUS_SESSION_REVOKED_KEY);
  if (marker === null) return null;

  const url = new URL(window.location.href);
  const explicitNewRecordIntent =
    url.pathname === "/workspace" && url.searchParams.get("enter") === "1";
  if (!explicitNewRecordIntent) {
    throw new Error("This workspace was deleted from this device. Choose Care Record to start a new record.");
  }

  return marker;
}

function assertSessionBootstrapNotRevoked(markerAtStart: string | null): void {
  if (typeof window !== "undefined" &&
      window.localStorage.getItem(ANONYMOUS_SESSION_REVOKED_KEY) !== markerAtStart) {
    throw new Error("This workspace was deleted while access was being restored. Choose Care Record to start a new record.");
  }
}

function completeExplicitSessionBootstrap(markerAtStart: string | null): void {
  assertSessionBootstrapNotRevoked(markerAtStart);
  if (markerAtStart !== null) {
    window.localStorage.removeItem(ANONYMOUS_SESSION_REVOKED_KEY);
  }
}

function createSessionRevocationMarker(): string {
  // This is a cross-tab race version, not an authentication secret.
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export type AnonymousSession = {
  session_id?: string;
  person: { id: string; name: string; date_of_birth: string | null };
  caregiver: { id: string; name: string; relationship: string };
  access_token?: string;
  token_type: "Bearer";
  auth_mode?: "bearer" | "http_only_cookie";
  expires_at: string;
  expires_in_seconds: number;
};

async function revokeUnusableBrowserBearer(token: string | undefined): Promise<void> {
  if (!token) return;
  try {
    await fetchWithTimeout("/api/v1/sessions/revoke", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // The token is never persisted; revocation is best-effort if the API is
    // temporarily unavailable. The browser must still fail closed.
  }
}

function shouldUseHttpOnlyBrowserSession(): boolean {
  if (
    typeof window === "undefined" ||
    !window.location ||
    window.location.protocol !== "https:"
  ) return false;
  const hostname = window.location.hostname.toLowerCase();
  // Only the canonical production origin receives ambient HttpOnly session cookies.
  // Deploy previews use explicit bearer credentials and synthetic test data.
  return hostname === "solenosai.netlify.app";
}

export function getAnonymousAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  if (shouldUseHttpOnlyBrowserSession() && window.localStorage.getItem(ANONYMOUS_COOKIE_MODE_KEY) === "1") {
    return COOKIE_AUTH_SENTINEL;
  }
  return window.localStorage.getItem(ANONYMOUS_TOKEN_KEY);
}

function authorizationHeaders(): Record<string, string> {
  const token = getAnonymousAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function verifyHttpOnlyCookieSession(expected: {
  session_id: string;
  person_id: string;
  caregiver_id: string;
}): Promise<void> {
  const response = await fetchWithTimeout("/api/v1/sessions/current", {
    method: "GET",
    headers: authorizationHeaders(),
  });
  if (!response.ok) {
    throw new Error(
      "SolenOS received a cookie-session response but could not verify the browser session. No bearer fallback is permitted.",
    );
  }
  const current = await response.json() as {
    auth_mode?: string;
    session_id?: string;
    person?: { id?: string };
    caregiver?: { id?: string };
  };
  if (
    current.auth_mode !== "http_only_cookie" ||
    current.session_id !== expected.session_id ||
    current.person?.id !== expected.person_id ||
    current.caregiver?.id !== expected.caregiver_id
  ) {
    throw new Error("SolenOS could not verify the exact first-party HttpOnly browser session.");
  }
}

/** Record coarse API outcomes only; never send request bodies, URLs with IDs, or care text. */
function workflowForUsagePath(path: string): string | null {
  const normalized = (path.split("?")[0] || "").replace(/^\/api\/v1/, "").toLowerCase();
  if (normalized.includes("/learning/")) return null;
  if (normalized.includes("capture") || normalized.includes("situation") || normalized.includes("daily-care")) return "daily_care";
  if (normalized.includes("document") || normalized.includes("upload")) return "documents";
  if (normalized.includes("companion") || normalized.includes("/conversation/") || normalized.includes("/assistant/")) return "companion";
  if (normalized.includes("appointment")) return "appointments";
  if (normalized.includes("handoff")) return "handoffs";
  if (normalized.includes("continuity") || normalized.includes("/lcr")) return "lcr";
  if (normalized.includes("preference") || normalized.includes("settings") || normalized.includes("consent")) return "settings";
  return null;
}

function recordApiWriteOutcome(path: string, status: number): void {
  if (typeof window === "undefined") return;
  const workflow = workflowForUsagePath(path);
  const token = getAnonymousAccessToken();
  if (!workflow || !token) return;
  const successful = status >= 200 && status < 400;
  const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const event = {
    idempotency_key: idempotencyKey,
    event_name: successful ? "api_write_succeeded" : "api_write_failed",
    workflow,
    outcome: successful ? "success" : "failure",
    occurred_at: new Date().toISOString(),
    properties: {
      surface: "browser_api",
      ...(!successful ? { failure_code: status >= 500 ? "http_5xx" : "http_4xx" } : {}),
    },
  };
  // Telemetry is best-effort and never delays or changes the result of a care write.
  void fetch(resolveApiUrl("/learning/usage-events"), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ events: [event] }),
    cache: "no-store",
    keepalive: true,
  }).catch(() => undefined);
}

/**
 * Record a coarse workflow event only. Never pass care text, record IDs,
 * URLs, query strings, or free-form metadata to this product-learning stream.
 * The backend independently enforces explicit improvement consent.
 */
export function recordProductUsageEvent(
  eventName: "workflow_started" | "workflow_completed" | "workflow_abandoned" | "navigation_repeated" | "duplicate_entry_detected" | "duplicate_entry_candidate" | "repeated_information_requested" | "history_reexplained" | "unnecessary_clarification" | "manual_reconciliation_required" | "context_reuse_succeeded" | "context_reuse_failed" | "ai_suggestion_accepted" | "ai_suggestion_corrected" | "ai_suggestion_rejected" | "document_review_corrected" | "document_extraction_failed" | "retrieval_empty" | "appointment_created" | "handoff_shared" | "validation_failed" | "save_failed",
  workflow: "daily_care" | "documents" | "companion" | "lcr" | "appointments" | "handoffs" | "onboarding" | "settings",
  properties: Record<string, string | number | boolean> = {},
): void {
  if (typeof window === "undefined") return;
  const token = getAnonymousAccessToken();
  if (!token) return;
  const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const event = {
    idempotency_key: idempotencyKey,
    event_name: eventName,
    workflow,
    outcome: eventName === "workflow_completed" || eventName === "ai_suggestion_accepted" || eventName === "appointment_created" || eventName === "handoff_shared" || eventName === "context_reuse_succeeded" ? "success" : eventName === "ai_suggestion_corrected" || eventName === "ai_suggestion_rejected" || eventName === "document_review_corrected" || eventName === "document_extraction_failed" || eventName === "retrieval_empty" || eventName === "validation_failed" || eventName === "save_failed" || eventName === "duplicate_entry_detected" || eventName === "duplicate_entry_candidate" || eventName === "repeated_information_requested" || eventName === "history_reexplained" || eventName === "unnecessary_clarification" || eventName === "manual_reconciliation_required" || eventName === "context_reuse_failed" ? "partial" : eventName === "workflow_abandoned" ? "abandoned" : "neutral",
    occurred_at: new Date().toISOString(),
    properties,
  };
  void fetch(resolveApiUrl("/learning/usage-events"), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ events: [event] }),
    cache: "no-store",
    keepalive: true,
  }).catch(() => undefined);
}

/** Resolve the scoped bearer capability before protected API calls.
 * Concurrent first-use requests share ensureAnonymousSession's in-flight promise.
 * A complete, unexpired session is reused rather than refreshed on every request.
 * Public time utilities remain available before a caregiver enters a care record.
 */
async function requestAuthorizationHeaders(path: string): Promise<Record<string, string>> {
  if (typeof window === "undefined") {
    throw new Error("Care-record API requests require a browser-scoped SolenOS session.");
  }

  const normalized = path.startsWith("/") ? path : `/${path}`;
  const isPublicTimeUtility = /^\/time\/(?:now|ago|until)(?:\?|$)/.test(normalized);
  if (isPublicTimeUtility) return authorizationHeaders();

  // The deletion marker is shared across tabs. Check it before reusing an
  // otherwise-valid cached token so a second tab cannot keep using a record
  // after this browser has been cleared. Explicit new-record entry bootstraps
  // a fresh server-issued identity before any protected request is sent.
  if (window.localStorage.getItem(ANONYMOUS_SESSION_REVOKED_KEY) !== null) {
    const url = new URL(window.location.href);
    const explicitNewRecordIntent =
      url.pathname === "/workspace" && url.searchParams.get("enter") === "1";
    if (!explicitNewRecordIntent) {
      throw new Error("This workspace was deleted from this device. Choose Care Record to start a new record.");
    }
    await ensureAnonymousSession();
  }

  const token = getAnonymousAccessToken();
  const personId = window.localStorage.getItem(ANONYMOUS_PERSON_KEY);
  const caregiverId = window.localStorage.getItem(ANONYMOUS_CAREGIVER_KEY);
  const expiresAt = window.localStorage.getItem(ANONYMOUS_EXPIRY_KEY);
  const expiry = expiresAt ? Date.parse(expiresAt) : Number.NaN;
  const hasUsableSession =
    Boolean(token && personId && caregiverId) &&
    Number.isFinite(expiry) &&
    expiry > Date.now() + 60_000;

  const needsCookieMigration =
    shouldUseHttpOnlyBrowserSession() && token !== COOKIE_AUTH_SENTINEL;
  if (!hasUsableSession || needsCookieMigration) await ensureAnonymousSession();

  const headers = authorizationHeaders();
  if (!headers.Authorization) {
    throw new Error("A valid SolenOS care session is required before accessing this record.");
  }
  return headers;
}

/** Create or refresh a scoped anonymous session without account registration. */
async function ensureAnonymousSessionInternal(): Promise<AnonymousSession> {
  if (typeof window === "undefined") {
    throw new Error("Anonymous care sessions can only be created in the browser.");
  }

  const revocationMarkerAtStart = captureSessionBootstrapRevocation();
  if (revocationMarkerAtStart !== null) {
    // The caregiver explicitly chose a new record. Do not reuse stale
    // browser credentials, identifiers, or cookie-mode state.
    window.localStorage.removeItem(ANONYMOUS_TOKEN_KEY);
    window.localStorage.removeItem(ANONYMOUS_COOKIE_MODE_KEY);
    window.localStorage.removeItem(ANONYMOUS_PERSON_KEY);
    window.localStorage.removeItem(ANONYMOUS_CAREGIVER_KEY);
    window.localStorage.removeItem(ANONYMOUS_EXPIRY_KEY);
  }

  const storedCookieMode = window.localStorage.getItem(ANONYMOUS_COOKIE_MODE_KEY) === "1";
  if (storedCookieMode && !shouldUseHttpOnlyBrowserSession()) {
    window.localStorage.removeItem(ANONYMOUS_COOKIE_MODE_KEY);
    throw new Error("This preview or development origin cannot reuse a production HttpOnly session. Open the canonical SolenOS site to continue.");
  }
  const cookieMode = storedCookieMode && shouldUseHttpOnlyBrowserSession();
  const token = window.localStorage.getItem(ANONYMOUS_TOKEN_KEY);
  const personId = window.localStorage.getItem(ANONYMOUS_PERSON_KEY);
  const caregiverId = window.localStorage.getItem(ANONYMOUS_CAREGIVER_KEY);
  const expiresAt = window.localStorage.getItem(ANONYMOUS_EXPIRY_KEY);

  if (cookieMode) {
    // The browser stores only non-secret identity metadata. The HttpOnly
    // cookie is the sole reusable credential and is never read by JavaScript.
    const currentResponse = await fetchWithTimeout("/api/v1/sessions/current", {
      headers: { Authorization: `Bearer ${COOKIE_AUTH_SENTINEL}` },
      cache: "no-store",
    });
    const current = await handleResponse(currentResponse) as {
      session_id: string;
      person: AnonymousSession["person"];
      caregiver: AnonymousSession["caregiver"];
      expires_at: string;
      expires_in_seconds: number;
      auth_mode: "http_only_cookie";
    };
    if (current.auth_mode !== "http_only_cookie") {
      throw new Error("The browser session could not be confirmed as an HttpOnly session.");
    }
    assertSessionBootstrapNotRevoked(revocationMarkerAtStart);
    let sessionInfo = current;
    if (Date.parse(current.expires_at) <= Date.now() + 5 * 60 * 1000) {
      const refreshResponse = await fetchWithTimeout("/api/v1/sessions/refresh", {
        method: "POST",
        headers: { Authorization: `Bearer ${COOKIE_AUTH_SENTINEL}` },
      });
      const refreshed = await handleResponse(refreshResponse) as {
        session_id: string;
        person_id: string;
        caregiver_id: string;
        expires_at: string;
        expires_in_seconds: number;
        auth_mode: "http_only_cookie" | "bearer";
        access_token?: string;
      };
      if (refreshed.auth_mode !== "http_only_cookie") {
        await revokeUnusableBrowserBearer(refreshed.access_token);
        throw new Error("The HttpOnly browser session could not be rotated safely.");
      }
      sessionInfo = {
        ...current,
        session_id: refreshed.session_id,
        expires_at: refreshed.expires_at,
        expires_in_seconds: refreshed.expires_in_seconds,
      };
    }
    assertSessionBootstrapNotRevoked(revocationMarkerAtStart);
    window.localStorage.removeItem(ANONYMOUS_TOKEN_KEY);
    window.localStorage.setItem(ANONYMOUS_EXPIRY_KEY, sessionInfo.expires_at);
    completeExplicitSessionBootstrap(revocationMarkerAtStart);
    setCareIdentity(current.person.id, current.caregiver.id);
    return {
      session_id: sessionInfo.session_id,
      person: current.person,
      caregiver: current.caregiver,
      access_token: COOKIE_AUTH_SENTINEL,
      token_type: "Bearer",
      expires_at: sessionInfo.expires_at,
      expires_in_seconds: sessionInfo.expires_in_seconds,
      auth_mode: "http_only_cookie",
    };
  }

  if (token) {
    if (
      !shouldUseHttpOnlyBrowserSession() &&
      expiresAt &&
      Date.parse(expiresAt) > Date.now() + 5 * 60 * 1000
    ) {
      // Local development and non-production preview hosts retain the
      // explicit bearer path until their same-origin proxy is configured.
      return {
        person: { id: personId || "", name: "Care recipient", date_of_birth: null },
        caregiver: { id: caregiverId || "", name: "Caregiver", relationship: "Family" },
        access_token: token,
        token_type: "Bearer",
        expires_at: expiresAt,
        expires_in_seconds: Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000)),
        auth_mode: "bearer",
      };
    }
    if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
      throw new Error(
        "This anonymous session has expired. SolenOS will not silently create a different care record."
      );
    }

    // Exchange every legacy localStorage bearer for a rotated HttpOnly cookie.
    // If the current origin is not trusted for cookies (local/direct API mode),
    // the backend returns a bearer and the compatibility path remains active.
    const refreshResponse = await fetchWithTimeout("/api/v1/sessions/refresh", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const refreshed = await handleResponse(refreshResponse) as {
      session_id: string;
      person_id: string;
      caregiver_id: string;
      access_token?: string;
      token_type: "Bearer";
      expires_at: string;
      expires_in_seconds: number;
      auth_mode?: "bearer" | "http_only_cookie";
    };
    assertSessionBootstrapNotRevoked(revocationMarkerAtStart);
    const cookieIssued = refreshed.auth_mode === "http_only_cookie";
    if (cookieIssued) {
      window.localStorage.removeItem(ANONYMOUS_TOKEN_KEY);
      window.localStorage.setItem(ANONYMOUS_COOKIE_MODE_KEY, "1");
    } else {
      if (shouldUseHttpOnlyBrowserSession()) {
        await revokeUnusableBrowserBearer(refreshed.access_token);
        window.localStorage.removeItem(ANONYMOUS_TOKEN_KEY);
        throw new Error("SolenOS could not establish a secure browser session. No bearer credential was stored.");
      }
      if (!refreshed.access_token) {
        throw new Error("Session refresh did not return a usable browser credential.");
      }
      window.localStorage.setItem(ANONYMOUS_TOKEN_KEY, refreshed.access_token);
      window.localStorage.removeItem(ANONYMOUS_COOKIE_MODE_KEY);
    }
    window.localStorage.setItem(ANONYMOUS_EXPIRY_KEY, refreshed.expires_at);
    if (cookieIssued) await verifyHttpOnlyCookieSession({ session_id: refreshed.session_id, person_id: refreshed.person_id, caregiver_id: refreshed.caregiver_id });
    completeExplicitSessionBootstrap(revocationMarkerAtStart);
    setCareIdentity(refreshed.person_id, refreshed.caregiver_id);
    return {
      session_id: refreshed.session_id,
      person: { id: refreshed.person_id, name: "Care recipient", date_of_birth: null },
      caregiver: { id: refreshed.caregiver_id, name: "Caregiver", relationship: "Family" },
      access_token: cookieIssued ? COOKIE_AUTH_SENTINEL : refreshed.access_token!,
      token_type: "Bearer",
      expires_at: refreshed.expires_at,
      expires_in_seconds: refreshed.expires_in_seconds,
      auth_mode: cookieIssued ? "http_only_cookie" : "bearer",
    };
  }

  if (revocationMarkerAtStart === null && !cookieMode && shouldUseHttpOnlyBrowserSession()) {
    // Recover a first-party HttpOnly session even if localStorage was cleared
    // or the browser restarted before the non-secret identity marker persisted.
    const currentResponse = await fetchWithTimeout("/api/v1/sessions/current", {
      headers: { Authorization: `Bearer ${COOKIE_AUTH_SENTINEL}` },
      cache: "no-store",
    });
    if (currentResponse.ok) {
      const current = await handleResponse(currentResponse) as {
        session_id: string;
        person: AnonymousSession["person"];
        caregiver: AnonymousSession["caregiver"];
        expires_at: string;
        expires_in_seconds: number;
        auth_mode: "http_only_cookie";
      };
      if (current.auth_mode !== "http_only_cookie") {
        throw new Error("The existing browser session could not be confirmed safely.");
      }
      assertSessionBootstrapNotRevoked(revocationMarkerAtStart);
      window.localStorage.removeItem(ANONYMOUS_TOKEN_KEY);
      window.localStorage.setItem(ANONYMOUS_COOKIE_MODE_KEY, "1");
      window.localStorage.setItem(ANONYMOUS_EXPIRY_KEY, current.expires_at);
      completeExplicitSessionBootstrap(revocationMarkerAtStart);
      setCareIdentity(current.person.id, current.caregiver.id);
      return {
        session_id: current.session_id,
        person: current.person,
        caregiver: current.caregiver,
        access_token: COOKIE_AUTH_SENTINEL,
        token_type: "Bearer",
        expires_at: current.expires_at,
        expires_in_seconds: current.expires_in_seconds,
        auth_mode: "http_only_cookie",
      };
    }
    if (
      currentResponse.status === 401 &&
      currentResponse.headers.get("X-SolenOS-Session-State") === "invalid"
    ) {
      throw new Error(
        "This browser's saved session is no longer valid. SolenOS will not silently create a replacement care record."
      );
    }
    if (currentResponse.status !== 401) {
      await handleResponse(currentResponse);
    }
  }

  // Existing record IDs without a bearer or confirmed HttpOnly cookie are
  // not proof of ownership. Never create a replacement record silently.
  const legacyPersonId = window.localStorage.getItem("solenos_person_id")?.trim() || "";
  if (personId || caregiverId || (legacyPersonId && !isPlaceholderIdentifier(legacyPersonId))) {
    throw new Error(
      "This browser has a care-record ID but no session credential. SolenOS cannot safely restore that record automatically."
    );
  }

  const response = await fetchWithTimeout("/api/v1/sessions/anonymous", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ caregiver_name: "Caregiver" }),
  });
  const created = (await handleResponse(response)) as AnonymousSession;
  assertSessionBootstrapNotRevoked(revocationMarkerAtStart);
  const cookieIssued = created.auth_mode === "http_only_cookie";
  if (cookieIssued) {
    window.localStorage.removeItem(ANONYMOUS_TOKEN_KEY);
    window.localStorage.setItem(ANONYMOUS_COOKIE_MODE_KEY, "1");
  } else {
    if (shouldUseHttpOnlyBrowserSession()) {
      await revokeUnusableBrowserBearer(created.access_token);
      window.localStorage.removeItem(ANONYMOUS_TOKEN_KEY);
      throw new Error("SolenOS could not establish a secure browser session. No bearer credential was stored.");
    }
    if (!created.access_token) {
      throw new Error("Session creation did not return a usable browser credential.");
    }
    window.localStorage.setItem(ANONYMOUS_TOKEN_KEY, created.access_token);
    window.localStorage.removeItem(ANONYMOUS_COOKIE_MODE_KEY);
  }
  window.localStorage.setItem(ANONYMOUS_EXPIRY_KEY, created.expires_at);
  if (cookieIssued) {
    if (!created.session_id) throw new Error("SolenOS could not verify the server-issued browser session ID. No bearer fallback is permitted.");
    await verifyHttpOnlyCookieSession({ session_id: created.session_id, person_id: created.person.id, caregiver_id: created.caregiver.id });
  }
  completeExplicitSessionBootstrap(revocationMarkerAtStart);
  setCareIdentity(created.person.id, created.caregiver.id);
  return {
    ...created,
    access_token: cookieIssued ? COOKIE_AUTH_SENTINEL : created.access_token,
  };
}

let anonymousSessionPromise: Promise<AnonymousSession> | null = null;
let sessionTimingSequence = 0;

/** Share one in-flight bootstrap/refresh across concurrent components. */
export function ensureAnonymousSession(): Promise<AnonymousSession> {
  if (!anonymousSessionPromise) {
    const timingEnabled = typeof performance !== "undefined" && typeof performance.mark === "function";
    const sequence = ++sessionTimingSequence;
    const startMark = `solenos-session-start-${sequence}`;
    const endMark = `solenos-session-end-${sequence}`;
    if (timingEnabled) {
      try { performance.mark(startMark); } catch { /* Performance API is optional. */ }
    }
    anonymousSessionPromise = ensureAnonymousSessionInternal().finally(() => {
      if (timingEnabled && typeof performance.measure === "function") {
        try {
          performance.mark(endMark);
          performance.measure("solenos.session.bootstrap", { start: startMark, end: endMark });
        } catch {
          // Instrumentation must never interfere with session restoration.
        } finally {
          performance.clearMarks(startMark);
          performance.clearMarks(endMark);
        }
      }
      anonymousSessionPromise = null;
    });
  }
  return anonymousSessionPromise;
}

const API_REQUEST_TIMEOUT_MS = 15_000;
const RETRYABLE_GET_STATUSES = new Set([502, 503, 504]);

let apiTimingSequence = 0;

/** Keep browser performance entries content-free: no query strings, IDs, tokens, or payloads. */
function apiTimingLabel(input: RequestInfo | URL): string {
  try {
    const raw = typeof input === "string"
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
    const pathname = new URL(raw, window.location.origin).pathname;
    const segments = pathname.split("/").filter(Boolean);
    // The first three route segments identify an API family without recording
    // person, caregiver, document, conversation, or other record identifiers.
    return segments.slice(0, 3).join("-").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "unknown";
  } catch {
    return "unknown";
  }
}

function apiRequestTimeoutMs(input: RequestInfo | URL, method: string): number {
  try {
    const raw = typeof input === "string"
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
    const pathname = new URL(raw, "http://solenos.local").pathname;
    if (pathname.endsWith("/sessions/revoke") && method === "POST") return 30_000;
    if (pathname.endsWith("/assistant/assist") && method === "POST") return 210_000;
    if (pathname.endsWith("/assistant/claim-extraction") && method === "POST") return 360_000;
    if (pathname.endsWith("/assistant/care-understanding") && method === "POST") return 210_000;
    if (pathname.endsWith("/handoff-drafts/prepare") && method === "POST") return 210_000;
    if (pathname.endsWith("/conversation/message") && method === "POST") return 25_000;
    if (pathname.endsWith("/lcr/orientation") && method === "POST") return 210_000;
    if (pathname.includes("/documents/") && pathname.endsWith("/extract") && method === "POST") return 180_000;
    if (pathname.includes("/documents/") && pathname.endsWith("/intelligence") && method === "POST") return 210_000;
    if (pathname.includes("/documents/") && pathname.endsWith("/intelligence") && method === "POST") return 210_000;
    if (pathname.endsWith("/upload") && method === "POST") return 120_000;
    if (pathname.includes("/upload/") && method === "GET") return 120_000;
  } catch {
    // Use the conservative default when a URL cannot be classified.
  }
  return API_REQUEST_TIMEOUT_MS;
}

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs?: number): Promise<Response> {
  const controller = new AbortController();
  const callerSignal = init.signal ?? undefined;
  const abortFromCaller = () => controller.abort(callerSignal?.reason);
  if (callerSignal?.aborted) abortFromCaller();
  else callerSignal?.addEventListener("abort", abortFromCaller, { once: true });
  const method = (init.method || (typeof Request !== "undefined" && input instanceof Request ? input.method : "GET")).toUpperCase();
  const effectiveTimeoutMs = timeoutMs ?? apiRequestTimeoutMs(input, method);
  const timeout = setTimeout(() => controller.abort(), effectiveTimeoutMs);
  const timingEnabled = typeof performance !== "undefined" && typeof performance.mark === "function";
  const sequence = ++apiTimingSequence;
  const startMark = `solenos-api-start-${sequence}`;
  const endMark = `solenos-api-end-${sequence}`;
  let outcome = "network-error";
  if (timingEnabled) {
    try { performance.mark(startMark); } catch { /* Performance API is optional. */ }
  }
  try {
    const response = await fetch(input, { ...init, credentials: init?.credentials ?? "same-origin", signal: controller.signal });
    outcome = String(response.status);
    return response;
  } catch (error) {
    if (callerSignal?.aborted) {
      outcome = "caller-abort";
      throw error;
    }
    if (controller.signal.aborted) {
      outcome = "timeout";
      throw new Error("The SolenOS API request timed out. Check your connection and try again.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    callerSignal?.removeEventListener("abort", abortFromCaller);
    if (timingEnabled && typeof performance.measure === "function") {
      try {
        performance.mark(endMark);
        performance.measure(
          `solenos.api.${method}.${apiTimingLabel(input)}.${outcome}`,
          { start: startMark, end: endMark },
        );
      } catch {
        // Instrumentation must never interfere with a care-record request.
      } finally {
        performance.clearMarks(startMark);
        performance.clearMarks(endMark);
      }
    }
  }
}

// Only idempotent reads are retried. Never replay writes after an ambiguous network failure.
async function fetchGetWithRetry(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs?: number): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetchWithTimeout(input, { ...init, method: "GET" }, timeoutMs);
      if (attempt === 0 && RETRYABLE_GET_STATUSES.has(response.status)) continue;
      return response;
    } catch (error) {
      if (attempt === 1) throw error;
    }
  }
  throw new Error("The SolenOS API read could not be completed.");
}

export class ApiResponseError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly detail: unknown = null,
    readonly requestId: string | null = null,
  ) {
    super(message)
    this.name = 'ApiResponseError'
  }
}

async function handleResponse(res: Response) {
  if (res.status === 204) return null;
  const contentType = res.headers.get('content-type') || ''
  const isJson = contentType.includes('application/json')

  if (!res.ok) {
    let detail: unknown = null
    let explicitCaregiverMessage: unknown = null
    if (isJson) {
      try {
        const err = await res.json()
        detail = err.detail ?? null
        explicitCaregiverMessage = {
          user_message: err.user_message,
          caregiver_message: err.caregiver_message,
        }
      } catch {
        // Keep the status-based caregiver message when the response is not valid JSON.
      }
    } else {
      detail = await res.text()
    }
    // Keep the original detail for programmatic status/conflict handling, but
    // never copy raw API detail or provider text into Error.message.
    const message = caregiverSafeApiErrorMessage(res.status, explicitCaregiverMessage)
    throw new ApiResponseError(res.status, message, detail, res.headers.get('x-request-id'))
  }

  if (!isJson) {
    throw new Error(`Expected JSON but received ${contentType || 'empty response'}`)
  }

  const text = await res.text()
  if (!text) {
    throw new Error('Empty response from server')
  }

  try {
    return JSON.parse(text)
  } catch {
    throw new Error('Invalid JSON response from server')
  }
}

let anonymousSessionRefreshPromise: Promise<string> | null = null;

/** Recover one rejected read without changing the care-record identity. */
async function refreshSessionAfterUnauthorized(previousToken: string): Promise<string> {
  const personId = window.localStorage.getItem(ANONYMOUS_PERSON_KEY);
  const caregiverId = window.localStorage.getItem(ANONYMOUS_CAREGIVER_KEY);
  const currentToken = getAnonymousAccessToken();
  const identityStillMatches = () =>
    window.localStorage.getItem(ANONYMOUS_PERSON_KEY) === personId &&
    window.localStorage.getItem(ANONYMOUS_CAREGIVER_KEY) === caregiverId;
  if (!personId || !caregiverId || !identityStillMatches()) {
    throw new Error("The care-record session identity is incomplete or changed. No replacement record was created.");
  }
  if (currentToken && currentToken !== previousToken) return currentToken;

  if (!anonymousSessionRefreshPromise) {
    anonymousSessionRefreshPromise = (async () => {
      const response = await fetchWithTimeout("/api/v1/sessions/refresh", {
        method: "POST",
        headers: { Authorization: `Bearer ${currentToken || previousToken}` },
      });
      const refreshed = await handleResponse(response) as {
        session_id?: string; person_id: string; caregiver_id: string; access_token?: string; expires_at: string;
        auth_mode?: "bearer" | "http_only_cookie";
      };
      if (refreshed.person_id !== personId || refreshed.caregiver_id !== caregiverId ||
          !refreshed.expires_at) {
        throw new Error("Session refresh returned a different care-record identity. No identity was changed.");
      }
      if (!identityStillMatches()) {
        throw new Error("The active care-record identity changed during session refresh. The refreshed credential was not applied.");
      }
      if (refreshed.auth_mode === "http_only_cookie") {
        window.localStorage.removeItem(ANONYMOUS_TOKEN_KEY);
        window.localStorage.setItem(ANONYMOUS_COOKIE_MODE_KEY, "1");
        window.localStorage.setItem(ANONYMOUS_EXPIRY_KEY, refreshed.expires_at);
        if (!refreshed.session_id) throw new Error("SolenOS could not verify the refreshed browser session ID. No bearer fallback is permitted.");
        await verifyHttpOnlyCookieSession({ session_id: refreshed.session_id, person_id: refreshed.person_id, caregiver_id: refreshed.caregiver_id });
        return COOKIE_AUTH_SENTINEL;
      }
      if (!refreshed.access_token) {
        throw new Error("Session refresh did not return a usable credential.");
      }
      window.localStorage.setItem(ANONYMOUS_TOKEN_KEY, refreshed.access_token);
      window.localStorage.removeItem(ANONYMOUS_COOKIE_MODE_KEY);
      window.localStorage.setItem(ANONYMOUS_EXPIRY_KEY, refreshed.expires_at);
      return refreshed.access_token;
    })().finally(() => { anonymousSessionRefreshPromise = null; });
  }
  try {
    return await anonymousSessionRefreshPromise;
  } catch (error) {
    const latestToken = getAnonymousAccessToken();
    if (latestToken && latestToken !== previousToken &&
        identityStillMatches()) {
      return latestToken;
    }
    throw error;
  }
}

async function authorizedRead(path: string): Promise<Response> {
  const headers = await requestAuthorizationHeaders(path);
  let response = await fetchGetWithRetry(resolveApiUrl(path), { headers, cache: "no-store" });
  if (response.status === 401 && headers.Authorization) {
    const previousToken = headers.Authorization.replace(/^Bearer\s+/i, "");
    const nextToken = await refreshSessionAfterUnauthorized(previousToken);
    response = await fetchGetWithRetry(resolveApiUrl(path), {
      headers: { ...headers, Authorization: `Bearer ${nextToken}` },
      cache: "no-store",
    });
  }
  return response;
}

export async function getJSON(path: string) {
  return handleResponse(await authorizedRead(path));
}

// Downloads a binary response, e.g. the care summary PDF.
export async function getBlob(path: string): Promise<Blob> {
  const res = await authorizedRead(path);
  if (!res.ok) throw new Error(`Request failed: ${res.status}`);
  return res.blob()
}

function notifyCareDataChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("solenos:care-data-changed"));
  }
}

function hasStableIdempotencyKey(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const value = body as Record<string, unknown>;
  return [value.ingestion_key, value.idempotency_key, value.capture_idempotency_key].some(
    (key) => typeof key === "string" && key.trim().length > 0,
  );
}

export async function postJSON(path: string, body: unknown, extraHeaders: Record<string, string> = {}, requestOptions: { signal?: AbortSignal } = {}) {
  const authHeaders = await requestAuthorizationHeaders(path);
  const url = resolveApiUrl(path);
  const requestBody = JSON.stringify(body);
  let res = await fetchWithTimeout(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders, ...extraHeaders },
    body: requestBody,
    signal: requestOptions.signal,
  });
  // Retry a rejected bearer only when the write carries a stable server-side
  // idempotency key. Never replay an arbitrary POST after an ambiguous outcome.
  if (res.status === 401 && authHeaders.Authorization && hasStableIdempotencyKey(body)) {
    const previousToken = authHeaders.Authorization.replace(/^Bearer\s+/i, "");
    const nextToken = await refreshSessionAfterUnauthorized(previousToken);
    res = await fetchWithTimeout(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders, ...extraHeaders, Authorization: `Bearer ${nextToken}` },
      body: requestBody,
      signal: requestOptions.signal,
    });
  }
  recordApiWriteOutcome(path, res.status);
  const result = await handleResponse(res);
  notifyCareDataChanged();
  return result;
}

export async function patchJSON(path: string, body: unknown) {
  const authHeaders = await requestAuthorizationHeaders(path);
  const res = await fetchWithTimeout(resolveApiUrl(path), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify(body),
  })
  recordApiWriteOutcome(path, res.status);
  const result = await handleResponse(res);
  notifyCareDataChanged();
  return result;
}


export async function deleteJSON(path: string, body?: unknown) {
  const authHeaders = await requestAuthorizationHeaders(path);
  const res = await fetchWithTimeout(resolveApiUrl(path), {
    method: "DELETE",
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...authHeaders },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  recordApiWriteOutcome(path, res.status);
  const result = await handleResponse(res);
  notifyCareDataChanged();
  return result;
}

export type AccountLoginResponse = {
  account: { id: string; email: string; created_at: string | null };
  session_id: string;
  person_id: string;
  caregiver_id: string;
  access_token?: string;
  token_type: "Bearer";
  expires_at: string;
  expires_in_seconds: number;
  auth_mode?: "bearer" | "http_only_cookie";
};

export type AccountCreateResponse = {
  account: { id: string; email: string; created_at: string | null };
  caregiver_profile_id: string;
  recovery_code: string;
  message: string;
};

/** Create an account against the current anonymous session so its existing care record is retained. */
export async function createAccount(email: string, password: string): Promise<AccountCreateResponse> {
  await ensureAnonymousSession();
  return await postJSON("/accounts", { email, password }) as AccountCreateResponse;
}

/** Sign in through the backend and replace the local anonymous capability with the account's scoped session. */
export type CaregiverInvitationAcceptResponse = {
  accepted: true;
  person_id: string;
  caregiver_id: string;
  caregiver_profile_id: string;
  session_id: string;
  access_token?: string;
  token_type: "Bearer";
  expires_at: string;
  access_scope: string;
  auth_mode?: "bearer" | "http_only_cookie";
};

/** Accept a pre-authorised caregiver invitation and bind the returned session to this browser. */
export async function acceptCaregiverInvitation(input: {
  token: string;
  email: string;
  password: string;
  name: string;
}): Promise<CaregiverInvitationAcceptResponse> {
  const response = await fetchWithTimeout("/api/v1/caregiver-access/invitations/accept", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const result = await handleResponse(response) as CaregiverInvitationAcceptResponse;
  if (result.auth_mode === "http_only_cookie") {
    window.localStorage.removeItem(ANONYMOUS_TOKEN_KEY);
    window.localStorage.setItem(ANONYMOUS_COOKIE_MODE_KEY, "1");
  } else {
    if (shouldUseHttpOnlyBrowserSession()) {
      await revokeUnusableBrowserBearer(result.access_token);
      throw new Error("SolenOS could not establish a secure browser session. No bearer credential was stored.");
    }
    if (!result.access_token) throw new Error("Invitation acceptance did not return a usable session credential.");
    window.localStorage.setItem(ANONYMOUS_TOKEN_KEY, result.access_token);
    window.localStorage.removeItem(ANONYMOUS_COOKIE_MODE_KEY);
  }
  window.localStorage.setItem(ANONYMOUS_EXPIRY_KEY, result.expires_at);
  if (result.auth_mode === "http_only_cookie") await verifyHttpOnlyCookieSession({ session_id: result.session_id, person_id: result.person_id, caregiver_id: result.caregiver_id });
  // Preserve a one-time success notice if the person-scope event remounts
  // Settings before the submitting component can update its local state.
  try { window.sessionStorage.setItem(ACCOUNT_SIGNED_IN_NOTICE_STORAGE, "1"); } catch {}
  setCareIdentity(result.person_id, result.caregiver_id);
  return result;
}

export async function signInToAccount(email: string, password: string): Promise<AccountLoginResponse> {
  const res = await fetchWithTimeout("/api/v1/accounts/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const result = await handleResponse(res) as AccountLoginResponse;
  if (result.auth_mode === "http_only_cookie") {
    window.localStorage.removeItem(ANONYMOUS_TOKEN_KEY);
    window.localStorage.setItem(ANONYMOUS_COOKIE_MODE_KEY, "1");
  } else {
    if (shouldUseHttpOnlyBrowserSession()) {
      await revokeUnusableBrowserBearer(result.access_token);
      throw new Error("SolenOS could not establish a secure browser session. No bearer credential was stored.");
    }
    if (!result.access_token) throw new Error("Account sign-in did not return a usable session credential.");
    window.localStorage.setItem(ANONYMOUS_TOKEN_KEY, result.access_token);
    window.localStorage.removeItem(ANONYMOUS_COOKIE_MODE_KEY);
  }
  window.localStorage.setItem(ANONYMOUS_EXPIRY_KEY, result.expires_at);
  if (result.auth_mode === "http_only_cookie") await verifyHttpOnlyCookieSession({ session_id: result.session_id, person_id: result.person_id, caregiver_id: result.caregiver_id });
  // Clear the revocation tombstone only after the browser has confirmed the
  // newly issued cookie session, or a permitted non-browser bearer was stored.
  window.localStorage.removeItem(ANONYMOUS_SESSION_REVOKED_KEY);
  // Preserve the success notice before the identity-change event can remount
  // Settings and discard AccountCard's local React state.
  try { window.sessionStorage.setItem(ACCOUNT_SIGNED_IN_NOTICE_STORAGE, "1"); } catch {}
  setCareIdentity(result.person_id, result.caregiver_id);
  return result;
}

export async function putJSON(path: string, body: unknown) {
  const authHeaders = await requestAuthorizationHeaders(path);
  const res = await fetchWithTimeout(resolveApiUrl(path), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify(body),
  })
  recordApiWriteOutcome(path, res.status);
  const result = await handleResponse(res);
  notifyCareDataChanged();
  return result;
}

/** Revoke the current server-issued bearer session; never silently replace it. */
/** Preserve the local deletion boundary even when the server cannot be reached. */
export function markAnonymousSessionRevokedLocally(): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(ANONYMOUS_SESSION_REVOKED_KEY, createSessionRevocationMarker());
  anonymousSessionPromise = null;
  window.localStorage.removeItem(ANONYMOUS_TOKEN_KEY);
  window.localStorage.removeItem(ANONYMOUS_COOKIE_MODE_KEY);
  window.localStorage.removeItem(ANONYMOUS_PERSON_KEY);
  window.localStorage.removeItem(ANONYMOUS_CAREGIVER_KEY);
  window.localStorage.removeItem(ANONYMOUS_EXPIRY_KEY);
  window.dispatchEvent(new Event("personIdChanged"));
}

export async function revokeAnonymousSession(): Promise<void> {
  const token = getAnonymousAccessToken();
  if (!token) {
    // localStorage may have been cleared while the HttpOnly cookie remains.
    // Probe revocation with the non-secret sentinel; this request never
    // bootstraps or replaces a session.
    try {
      await fetchWithTimeout("/api/v1/sessions/revoke", {
        method: "POST",
        headers: { Authorization: `Bearer ${COOKIE_AUTH_SENTINEL}` },
      });
    } catch {
      // Preserve the local deletion boundary even when the network is down.
    }
    markAnonymousSessionRevokedLocally();
    return;
  }
  await postJSON("/sessions/revoke", {});
  markAnonymousSessionRevokedLocally();
}

// Multipart uploads use the same-origin Netlify API proxy so the HttpOnly
// session cookie is first-party. Do not set Content-Type manually: the browser
// must add the multipart boundary.
type UploadProgressHandler = (loaded: number, total: number) => void;

function uploadFormDataWithProgress(
  url: string,
  headers: Record<string, string>,
  body: FormData,
  onProgress: UploadProgressHandler,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.timeout = 120_000;
    for (const [name, value] of Object.entries(headers)) {
      xhr.setRequestHeader(name, value);
    }
    xhr.upload.addEventListener("progress", (event) => {
      if (!event.lengthComputable || event.total <= 0) return;
      try { onProgress(event.loaded, event.total); } catch { /* UI progress must not interrupt an upload. */ }
    });
    xhr.addEventListener("load", () => {
      const responseHeaders = new Headers();
      for (const line of xhr.getAllResponseHeaders().trim().split(/[\r\n]+/)) {
        const separator = line.indexOf(":");
        if (separator > 0) {
          responseHeaders.append(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
        }
      }
      resolve(new Response(xhr.responseText || "", {
        status: xhr.status,
        statusText: xhr.statusText,
        headers: responseHeaders,
      }));
    });
    xhr.addEventListener("error", () => reject(new Error("Network error while uploading the file.")));
    xhr.addEventListener("timeout", () => reject(new Error("The file upload timed out. Keep the original selected and try again.")));
    xhr.addEventListener("abort", () => reject(new Error("The file upload was interrupted. Keep the original selected and try again.")));
    xhr.send(body);
  });
}

async function issueDocumentUploadCapability(): Promise<string> {
  const response = await fetchWithTimeout("/api/v1/sessions/document-upload-capability", {
    method: "POST",
    headers: authorizationHeaders(),
  });
  const result = await handleResponse(response) as {
    upload_token?: string;
    expires_in_seconds?: number;
    purpose?: string;
  };
  if (
    !result.upload_token ||
    result.purpose !== "single_document_upload" ||
    !result.expires_in_seconds ||
    result.expires_in_seconds > 120
  ) {
    throw new Error("SolenOS could not issue a valid short-lived document upload capability.");
  }
  return result.upload_token;
}

export async function postFormData(path: string, body: FormData, onUploadProgress?: UploadProgressHandler) {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const backendPath = normalized.startsWith("/api/v1/")
    ? normalized
    : `/api/v1${normalized}`;
  const headers = await requestAuthorizationHeaders(backendPath);
  const isDocumentUpload = backendPath === "/api/v1/upload";
  const cookieMode = window.localStorage.getItem(ANONYMOUS_COOKIE_MODE_KEY) === "1";
  if (isDocumentUpload && shouldUseHttpOnlyBrowserSession() && !cookieMode) {
    throw new Error("SolenOS could not establish a first-party secure session. The document was not uploaded.");
  }

  let url = apiUrl(backendPath);
  let transferHeaders = headers;
  const usesUploadCapability = isDocumentUpload && cookieMode;
  if (usesUploadCapability) {
    const uploadToken = await issueDocumentUploadCapability();
    // The Netlify proxy buffers request bodies (8 MiB ceiling). Send the
    // original file directly to Railway with a one-use, 120-second capability
    // restricted by backend middleware to POST /api/v1/upload.
    url = directApiUrl(backendPath);
    transferHeaders = { Authorization: `Bearer ${uploadToken}` };
  }

  const send = (requestHeaders: Record<string, string>) => onUploadProgress
    ? uploadFormDataWithProgress(url, requestHeaders, body, onUploadProgress)
    : fetchWithTimeout(url, { method: "POST", headers: requestHeaders, body });
  let res = await send(transferHeaders);
  const ingestionKey = body.get("ingestion_key");
  if (res.status === 401 && typeof ingestionKey === "string" && ingestionKey.trim()) {
    if (usesUploadCapability) {
      transferHeaders = { Authorization: `Bearer ${await issueDocumentUploadCapability()}` };
      res = await send(transferHeaders);
    } else if (headers.Authorization) {
      const previousToken = headers.Authorization.replace(/^Bearer\s+/i, "");
      const nextToken = await refreshSessionAfterUnauthorized(previousToken);
      res = await send({ ...headers, Authorization: `Bearer ${nextToken}` });
    }
  }
  recordApiWriteOutcome(backendPath, res.status);
  return handleResponse(res);
}

// Caregiver identity is only accepted when explicitly stored by the current
// frontend session. Never fabricate a caregiver ID for a care record.
export function getCaregiverId(): string | null {
  // Only the backend-issued caregiver ID is suitable for API attribution.
  // The durable client care key is a separate continuity key, not identity.
  const id = localStorage.getItem(ANONYMOUS_CAREGIVER_KEY)?.trim() || ''
  return isPlaceholderIdentifier(id) ? null : id
}

// Account authentication is still separate. The anonymous bearer capability
// authorizes one care record; it does not establish an account or professional role.
export interface AuthSessionInfo {
  authenticated: boolean
  account_id: string | null
  session_type: string
  authorized_person_ids: string[]
  caregiver_roles: Record<string, string>
  professional_roles: Record<string, string>
  anonymous_session_id: string | null
  expires_at: string
  mfa_verified: boolean
}

export async function checkAuthState(): Promise<{ authenticated: boolean; sessionInfo: AuthSessionInfo | null }> {
  if (typeof window === "undefined") return { authenticated: false, sessionInfo: null };

  // In production the backend deliberately removes the readable bearer
  // after issuing its first-party HttpOnly cookie. getAnonymousAccessToken()
  // returns the non-secret cookie-session sentinel in that mode; the browser
  // sends the actual cookie through fetchWithTimeout's same-origin credentials.
  // Reading ANONYMOUS_TOKEN_KEY directly incorrectly marked every cookie-mode
  // account as signed out.
  const token = getAnonymousAccessToken();
  const personId = window.localStorage.getItem(ANONYMOUS_PERSON_KEY);
  const caregiverId = window.localStorage.getItem(ANONYMOUS_CAREGIVER_KEY);
  const expiresAt = window.localStorage.getItem(ANONYMOUS_EXPIRY_KEY);
  const expiry = expiresAt ? Date.parse(expiresAt) : Number.NaN;
  if (!token || !personId || !caregiverId || !Number.isFinite(expiry) || expiry <= Date.now()) {
    return { authenticated: false, sessionInfo: null };
  }

  // Validate the current capability without calling getJSON(): that helper may
  // bootstrap a new anonymous record when no token exists. Auth checks must
  // never create or silently switch a care record. In cookie mode the sentinel
  // tells the backend to resolve the HttpOnly cookie, never a fake bearer.
  const response = await fetchWithTimeout("/api/v1/accounts/me", {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (response.status === 401 || response.status === 403) {
    return { authenticated: false, sessionInfo: null };
  }
  const result = await handleResponse(response) as {
    account: { id: string; email: string; created_at: string | null } | null;
  };
  if (!result.account) return { authenticated: false, sessionInfo: null };

  return {
    authenticated: true,
    sessionInfo: {
      authenticated: true,
      account_id: result.account.id,
      session_type: "account",
      authorized_person_ids: [personId],
      caregiver_roles: {},
      professional_roles: {},
      anonymous_session_id: null,
      expires_at: expiresAt,
      mfa_verified: false,
    },
  };
}

export function subscribeToAuthState(
  callback: (authenticated: boolean, sessionInfo: AuthSessionInfo | null) => void,
): () => void {
  if (typeof window === "undefined") return () => undefined;
  let active = true;
  const refresh = () => {
    void checkAuthState()
      .then(({ authenticated, sessionInfo }) => {
        if (active) callback(authenticated, sessionInfo);
      })
      .catch(() => {
        if (active) callback(false, null);
      });
  };
  window.addEventListener("personIdChanged", refresh);
  window.addEventListener("storage", refresh);
  return () => {
    active = false;
    window.removeEventListener("personIdChanged", refresh);
    window.removeEventListener("storage", refresh);
  };
}

export function startTokenRefresh(): void {
  // No backend-issued token exists to refresh until authentication is implemented.
}

export function stopTokenRefresh(): void {
  // No active token-refresh task exists.
}
