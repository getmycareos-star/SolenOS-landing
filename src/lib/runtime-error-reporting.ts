"use client";

import { getAnonymousAccessToken } from "@/api/client";

type RuntimeErrorKind =
  | "react_boundary"
  | "global_error"
  | "unhandled_rejection"
  | "window_error";

type RuntimeErrorInput = {
  errorKind: RuntimeErrorKind;
  errorName?: string | null;
  component: string;
  digest?: string | null;
};

type RuntimeErrorRoute =
  | "root"
  | "workspace"
  | "daily_care"
  | "documents"
  | "appointments"
  | "handoffs"
  | "other";

const reported = new Set<string>();

function routeBucket(pathname: string): RuntimeErrorRoute {
  const path = pathname.toLowerCase();
  if (path === "/") return "root";
  if (path.includes("daily-care") || path.includes("daily_care")) return "daily_care";
  if (path.includes("documents")) return "documents";
  if (path.includes("appointments")) return "appointments";
  if (path.includes("handoff")) return "handoffs";
  if (path.startsWith("/workspace")) return "workspace";
  return "other";
}

function safeToken(value: string | null | undefined, fallback: string, maxLength: number): string {
  const candidate = (value ?? "").trim();
  if (!candidate || !/^[A-Za-z0-9_.-]+$/.test(candidate)) return fallback;
  return candidate.slice(0, maxLength);
}

function createEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    return (character === "x" ? random : (random & 0x3) | 0x8).toString(16);
  });
}

/**
 * Send only bounded diagnostic metadata. Never send exception text, stack,
 * current URL/query, request/response bodies, bearer identity, or care content.
 */
export function reportClientRuntimeError(input: RuntimeErrorInput): void {
  if (typeof window === "undefined") return;

  const token = getAnonymousAccessToken();
  if (!token) return;

  const errorName = safeToken(input.errorName, "Error", 64);
  const component = safeToken(input.component, "unknown", 64);
  const route = routeBucket(window.location.pathname);
  const digest = safeToken(input.digest, "", 96) || null;
  const dedupeKey = [input.errorKind, errorName, component, route, digest ?? ""].join("|");
  if (reported.has(dedupeKey)) return;
  reported.add(dedupeKey);
  if (reported.size > 256) {
    const oldest = reported.values().next().value;
    if (oldest) reported.delete(oldest);
  }

  const payload = {
    client_event_id: createEventId(),
    error_kind: input.errorKind,
    error_name: errorName,
    component,
    route,
    digest,
  };

  void fetch("/api/v1/client-errors", {
    method: "POST",
    credentials: "same-origin",
    keepalive: true,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  }).catch(() => {
    // Reporting is best-effort and must never create a second UI failure.
  });
}
