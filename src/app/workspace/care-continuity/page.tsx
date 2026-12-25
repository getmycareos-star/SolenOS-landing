"use client";

import { Suspense, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/Button";

import { BrandLoading } from "@/components/brand";
import { useWorkspace } from "@/lib/workspace-context";
import { LCRCurrentUnderstanding } from "@/components/mvp-workspace/LCRCurrentUnderstanding";
const CareResponsibilitiesPanel = dynamic(
  () => import("@/components/workflows/CareResponsibilitiesPanel"),
  { ssr: false, loading: () => <p role="status">Loading care responsibilities…</p> },
);
const MedicationContinuityPanel = dynamic(
  () => import("@/components/mvp-workspace/MedicationContinuityPanel").then((module) => module.MedicationContinuityPanel),
  { ssr: false, loading: () => <p role="status">Loading medication history…</p> },
);
import "@/components/mvp-workspace/medication-continuity-panel.css";
import { CARE_INFORMATION_NAVIGATION } from "@/lib/workspace-navigation";
import CareInformationQuestionNav from "@/components/mvp-workspace/CareInformationQuestionNav";

function formatLastUpdated(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function WorkspacePageInner() {
  const router = useRouter();
  const { runtime, hydrated, entryReady } = useWorkspace();
  const [isArchived, setIsArchived] = useState(false);
  const [archiveStateLoaded, setArchiveStateLoaded] = useState(false);
  const [archiveRestoreError, setArchiveRestoreError] = useState("");
  const [additionalCareDetailsOpen, setAdditionalCareDetailsOpen] = useState(false);
  useEffect(() => {
    try {
      setIsArchived(window.localStorage.getItem("solenos_workspace_archived") === "1");
    } catch {
      setIsArchived(false);
    } finally {
      setArchiveStateLoaded(true);
    }
  }, []);

  if (!hydrated || !entryReady || !archiveStateLoaded) {
    return <BrandLoading animate message="Opening Care information…" />;
  }

  if (isArchived) {
    return (
      <div className="mobile-screen lcr-screen">
        <section className="lcr-empty-state" aria-labelledby="archived-workspace-title">
          <h1 id="archived-workspace-title">Your Care Record is stored on this device</h1>
          <p>This only hides the workspace on this device. It does not delete care information stored by SolenOS.</p>
          {archiveRestoreError && <p role="alert">{archiveRestoreError}</p>}
          <Button
            variant="primary"
            onClick={() => {
              try {
                window.localStorage.removeItem("solenos_workspace_archived");
                setArchiveRestoreError("");
                setIsArchived(false);
                router.replace("/workspace");
              } catch {
                setArchiveRestoreError("This browser could not restore the workspace. Your care information has not been deleted.");
              }
            }}
          >
            Restore my record
          </Button>
        </section>
      </div>
    );
  }

  const latestUpdated = [...runtime.situations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]?.updatedAt ?? null;

  return (
    <div className="mobile-screen lcr-screen">
      <div className="lcr-home">
        <header className="lcr-header">
          <div>
            <p className="lcr-eyebrow">YOUR CARE RECORD</p>
            <h1>Living Care Record</h1>
            <p className="lcr-intro">Find the current care picture, earlier events, documents and the care matters that still need attention.</p>
          </div>
          <div className="lcr-record-meta">
            {latestUpdated && formatLastUpdated(latestUpdated) && <span>Care summary updated {formatLastUpdated(latestUpdated)}</span>}
          </div>
        </header>

        <CareInformationQuestionNav activeId="current-understanding" />
        <section className="care-information-directory" aria-label="Other care tools">
          <details className="care-information-more-tools">
            <summary>Other care tools</summary>
            <p>Use these when you need a specific document, appointment, reminder or handoff.</p>
            <nav aria-label="Other care tools" className="care-information-directory__grid">
              {CARE_INFORMATION_NAVIGATION.filter((item) => ["documents", "appointments", "reminders", "care-sharing"].includes(item.id)).map((item) => {
                const Icon = item.icon;
                return (
                  <Link key={item.id} href={item.href} className="care-information-directory__link">
                    <span className="care-information-directory__icon" aria-hidden="true"><Icon size={19} /></span>
                    <span className="care-information-directory__copy">
                      <strong>{item.label}</strong>
                      <span>{item.description}</span>
                    </span>
                    <span className="care-information-directory__arrow" aria-hidden="true">→</span>
                  </Link>
                );
              })}
            </nav>
          </details>
        </section>
        <LCRCurrentUnderstanding />

        <section className="lcr-current-fact lcr-companion-entry" aria-labelledby="lcr-companion-entry-heading">
          <div>
            <h2 id="lcr-companion-entry-heading">Need to add something?</h2>
            <p>Record a new observation, document or change. Review suggested changes before they become part of your Care Record.</p>
          </div>
          <button type="button" className="lcr-text-action" onClick={() => router.push("/workspace/daily-care")}>
            Add an update <span aria-hidden="true">→</span>
          </button>
        </section>

        <section className="care-information-directory" aria-label="Additional care details">
          <details
            className="care-information-more-tools"
            onToggle={(event) => setAdditionalCareDetailsOpen(event.currentTarget.open)}
          >
            <summary>More care details</summary>
            <p>Open these when you need the detailed care responsibilities or medication history. They are kept separate from the main care picture to make the first view easier to scan.</p>
            {additionalCareDetailsOpen ? (
              <>
                <CareResponsibilitiesPanel />
                <MedicationContinuityPanel />
              </>
            ) : null}
          </details>
        </section>
      </div>
    </div>
  );
}

export default function WorkspacePage() {
  return (
    <Suspense fallback={<BrandLoading animate message="Opening Care information…" />}>
      <WorkspacePageInner />
    </Suspense>
  );
}
