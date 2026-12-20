/**
 * API client base resolution.
 *
 * PRODUCTION: the frontend calls the Railway backend directly to avoid
 * Netlify proxy body-limitation for non-GET requests. CORS is configured
 * in backend middleware to allow the Netlify frontend origin.
 *
 * LOCAL DEV: set NEXT_PUBLIC_API_URL to a backend origin (e.g. localhost or
 * ngrok) to bypass the proxy and hit the backend directly. When unset, we fall
 * back to same-origin relative paths.
 */
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "";

export function apiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  // Production browser traffic must stay on this origin so the backend's
  // HttpOnly session cookie is first-party. Only local development may opt
  // into a direct backend origin; server-side callers may still use API_BASE.
  if (typeof window !== "undefined") {
    const hostname = window.location.hostname.toLowerCase();
    const trustedNetlifyOrigin =
      hostname === "solenosai.netlify.app" ||
      /^[a-z0-9-]+--solenosai\\.netlify\\.app$/.test(hostname);
    const pathname = normalized.split(/[?#]/, 1)[0];
    const hasFirstPartyProxy =
      pathname.startsWith("/api/v1/") ||
      pathname === "/api/situation" ||
      pathname === "/api/lcr/orientation" ||
      pathname === "/api/extract";
    if (trustedNetlifyOrigin && hasFirstPartyProxy) return normalized;
  }
  // Consent requests stay same-origin so the browser does not issue a
  // cross-origin Authorization preflight. Netlify forwards this small JSON
  // contract to the canonical Railway backend using the explicit API proxy.
  if (normalized === "/api/v1/consent" || normalized.startsWith("/api/v1/consent?")) {
    return normalized;
  }
  // Keep extraction same-origin: the Next.js handler forwards the bearer token
  // to Railway and uses local OCR only for formats the backend cannot extract.
  if (normalized === "/api/extract" || normalized.startsWith("/api/extract?")) return normalized;
  if (!API_BASE) return normalized;
  return `${API_BASE.replace(/\/$/, "")}${normalized}`;
}

export async function safeJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    throw new Error("SolenOS couldn't read the response. Please try again.");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("SolenOS couldn't read that information. Please try again.");
  }
}


/** Direct backend origin for narrowly scoped large-file upload capabilities. */
export function directApiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const base = (API_BASE || "https://solenosbackend-production.up.railway.app").replace(/\/$/, "");
  return `${base}${normalized}`;
}
