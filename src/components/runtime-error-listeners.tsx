"use client";

import { useEffect } from "react";
import { reportClientRuntimeError } from "@/lib/runtime-error-reporting";

function errorNameFrom(value: unknown, fallback: string): string {
  if (value instanceof Error) return value.name;
  if (value && typeof value === "object" && "name" in value) {
    const name = (value as { name?: unknown }).name;
    if (typeof name === "string") return name;
  }
  return fallback;
}

/** Installs page-lifetime listeners for uncaught browser failures. */
export function RuntimeErrorListeners() {
  useEffect(() => {
    const onWindowError = (event: ErrorEvent) => {
      reportClientRuntimeError({
        errorKind: "window_error",
        errorName: errorNameFrom(event.error, "WindowError"),
        component: "window",
      });
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      reportClientRuntimeError({
        errorKind: "unhandled_rejection",
        errorName: errorNameFrom(event.reason, "UnhandledRejection"),
        component: "promise",
      });
    };

    window.addEventListener("error", onWindowError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      window.removeEventListener("error", onWindowError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, []);

  return null;
}
