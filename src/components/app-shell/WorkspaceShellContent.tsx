"use client";


import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/app-shell/AppShell";
import { WorkspaceNavigationAccessibility } from "@/components/app-shell/WorkspaceNavigationAccessibility";
import { WorkspaceRouteBreadcrumbs } from "@/components/app-shell/WorkspaceRouteBreadcrumbs";
import { caregiverSafeGeneratedText, caregiverStatusLabel } from "@/lib/caregiver-language";
import { useWorkspace } from "@/lib/workspace-context";
import { getJSON } from "@/api/client";

function formatUpdatedDate(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString();
}

function CareContextBar() {
  const { runtime, recordLoadError, entryReady, hasCareHistory } = useWorkspace();
  const active = runtime.situations.find((s) => s.status === "active");
  const hasSituations = runtime.situations.length > 0;
  const [mounted, setMounted] = useState(false);
  const [recipientName, setRecipientName] = useState<string | null>(null);
  const recipientRequestVersionRef = useRef(0);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    let activeRequest = true;
    const loadRecipientName = async () => {
      const requestVersion = ++recipientRequestVersionRef.current;
      try {
        const profile = await getJSON("/care-profile") as { name?: unknown };
        if (!activeRequest || requestVersion !== recipientRequestVersionRef.current) return;
        setRecipientName(typeof profile.name === "string" && profile.name.trim() ? profile.name.trim() : null);
      } catch {
        if (activeRequest && requestVersion === recipientRequestVersionRef.current) setRecipientName(null);
      }
    };
    const refreshForPersonChange = () => {
      recipientRequestVersionRef.current += 1;
      setRecipientName(null);
      void loadRecipientName();
    };
    void loadRecipientName();
    window.addEventListener("personIdChanged", refreshForPersonChange);
    return () => {
      activeRequest = false;
      recipientRequestVersionRef.current += 1;
      window.removeEventListener("personIdChanged", refreshForPersonChange);
    };
  }, []);

  const updatedLabel = mounted && active ? formatUpdatedDate(active.updatedAt) : "";

  return (
    <section className="care-context-bar" aria-label="Care recipient and record status">
      <div className="care-context-inner">
        <div className="care-context-info" aria-live="polite" aria-atomic="true">
          {recipientName && <span className="care-context-recipient care-context-name">Care for {recipientName}</span>}
          {recordLoadError ? (
            <>
              <span className="care-context-name">Care information unavailable</span>
              <span className="care-context-status care-context-status--paused">Connection needed</span>
            </>
          ) : !entryReady ? (
            <span className="care-context-name" role="status">Checking saved care information…</span>
          ) : active ? (
            <>
              <span className="care-context-name">{caregiverSafeGeneratedText(active.title) || "Care information"}</span>
              <span className={`care-context-status care-context-status--${active.status}`}>
                {caregiverStatusLabel(active.status) || "Status not available"}
              </span>
              {updatedLabel && <span className="care-context-meta">Updated {updatedLabel}</span>}
            </>
          ) : hasSituations ? (
            <>
              <span className="care-context-name">{runtime.situations.length} care areas</span>
              <span className="care-context-status care-context-status--paused">No active care area</span>
            </>
          ) : hasCareHistory ? (
            <>
              <span className="care-context-name">Care information saved</span>
              <Link className="care-context-action" href="/workspace/care-continuity">
                View care information
              </Link>
            </>
          ) : (
            <>
              <span className="care-context-name">No care details yet</span>
              <Link className="care-context-action" href="/workspace/daily-care">
                Add an update
              </Link>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

/**
 * Visual workspace composition only. Session bootstrap and care-record loading
 * remain owned by WorkspaceProvider; navigation accessibility is mounted
 * alongside the shell, while display preferences live in the application top bar.
 */
export function WorkspaceShellContent({ children }: { children: ReactNode }) {
  return (
    <>
      <AppShell brandHref="/workspace" careContext={<CareContextBar />}>
        <WorkspaceRouteBreadcrumbs />
        {children}
      </AppShell>
      <WorkspaceNavigationAccessibility />
    </>
  );
}
