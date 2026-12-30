"use client";

import dynamic from "next/dynamic";
import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { BrandLoading } from "@/components/brand";
import Link from "next/link";
import styles from "@/components/app-shell/today-home.module.css";
import { LCRCurrentUnderstanding } from "@/components/mvp-workspace/LCRCurrentUnderstanding";
import { UpcomingAppointmentSummary } from "@/components/app-shell/UpcomingAppointmentSummary";
import { FirstUseOrientation } from "@/components/onboarding/FirstUseOrientation";
import { TodayRecentActivity } from "@/components/app-shell/TodayRecentActivity";
import { TodayAttentionQueue } from "@/components/app-shell/TodayAttentionQueue";
import { TaskAdaptiveNavigation } from "@/components/app-shell/TaskAdaptiveNavigation";

const Companion = dynamic(() => import("@/components/workflows/AICompanion"), {
  ssr: false,
  loading: () => <BrandLoading animate message="Opening your Care Assistant…" />,
});

function WorkspaceHomeInner() {
  const searchParams = useSearchParams();
  const promptValues = searchParams.getAll("prompt");
  const hasSinglePrompt = promptValues.length === 1;
  const rawPrompt = hasSinglePrompt ? promptValues[0] : null;
  // Repeated prompt parameters are ambiguous; do not let them alter the
  // caregiver's Home experience or choose one value silently.
  const prompt = rawPrompt?.trim().slice(0, 4000) || null;

  useEffect(() => {
    if (hasSinglePrompt && rawPrompt?.trim()) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has("prompt")) return;
    params.delete("prompt");
    const remainingQuery = params.toString();
    const nextUrl = window.location.pathname + (remainingQuery ? `?${remainingQuery}` : "") + window.location.hash;
    window.history.replaceState(window.history.state, "", nextUrl);
  }, [hasSinglePrompt, rawPrompt]);

  return (
    <div className="mobile-screen feature-page solenos-lcr-home">
      <header className={`solenos-workspace-page-heading ${styles.heading}`}>
        <p className="solenos-home-eyebrow">YOUR CARE WORKSPACE</p>
        <h1>How can we help today?</h1>
        <p>Start with what is happening. You do not need to know where it belongs.</p>
      </header>
      <TaskAdaptiveNavigation variant="launch" />
      <FirstUseOrientation />
      <TodayAttentionQueue />
      <LCRCurrentUnderstanding
        showNextStep
        viewMode="today"
        todayActivity={<TodayRecentActivity />}
        todayQuickActions={
          <>
            <details className={styles.secondaryTools}>
              <summary>More care tools and support</summary>
              <nav className={styles.quickActions} aria-label="More care information tools">
              <Link className={styles.quickAction} href="/workspace/documents">
                <span className={styles.quickActionTitle}>Find a document</span>
                <span className={styles.quickActionDescription}>Open a letter, report or other care document.</span>
              </Link>
              <Link className={styles.quickAction} href="/workspace/companion">
                <span className={styles.quickActionTitle}>Ask about the care record</span>
                <span className={styles.quickActionDescription}>Ask a question about saved care information.</span>
              </Link>
              <Link className={styles.quickAction} href="/workspace/care-continuity">
                <span className={styles.quickActionTitle}>See the full care picture</span>
                <span className={styles.quickActionDescription}>Review what is known, what changed and what remains unclear.</span>
              </Link>
              <Link className={styles.quickAction} href="/workspace/settings#settings-caregiver-adaptation">
                <span className={styles.quickActionTitle}>Get support with your own workload</span>
                <span className={styles.quickActionDescription}>Review the responsibilities you carry, support you have reported and ways to arrange help. Nothing is reassigned automatically.</span>
              </Link>
              </nav>
            </details>
            <UpcomingAppointmentSummary />
          </>
        }
      />

      {prompt && (
        <section className="today-companion-entry" aria-label="Your question for SolenOS">
          <Companion key={prompt} home initialPrompt={prompt} />
        </section>
      )}
    </div>
  );
}

export default function WorkspaceHomePage() {
  return (
    <Suspense fallback={<BrandLoading animate message="Opening Home…" />}>
      <WorkspaceHomeInner />
    </Suspense>
  );
}
