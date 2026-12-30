"use client";

import dynamic from "next/dynamic";
import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { BrandLoading } from "@/components/brand";
import styles from "@/components/app-shell/today-home.module.css";
import { LCRCurrentUnderstanding } from "@/components/mvp-workspace/LCRCurrentUnderstanding";
import { UpcomingAppointmentSummary } from "@/components/app-shell/UpcomingAppointmentSummary";
import { FirstUseOrientation } from "@/components/onboarding/FirstUseOrientation";
import { TodayRecentActivity } from "@/components/app-shell/TodayRecentActivity";
import { CaregiverStartHere } from "@/components/app-shell/CaregiverStartHere";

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
      <FirstUseOrientation />
      <header className={`solenos-workspace-page-heading ${styles.heading}`}>
        <p className="solenos-home-eyebrow">TODAY</p>
        <h1>Today</h1>
        <p>Start with what is happening. You do not need to decide where it belongs.</p>
      </header>

      <CaregiverStartHere />

      <LCRCurrentUnderstanding
        showNextStep
        viewMode="today"
        todayActivity={<TodayRecentActivity />}
        todayQuickActions={<UpcomingAppointmentSummary />}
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
