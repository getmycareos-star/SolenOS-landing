"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { ensureAnonymousSession } from "@/api/client";
import { RecordState } from "@/components/ui/RecordState";
import CareInformationQuestionNav from "@/components/mvp-workspace/CareInformationQuestionNav";
const PersonalBaselineMonitoringPanel = dynamic(
  () => import("@/components/mvp-workspace/PersonalBaselineMonitoringPanel").then((module) => module.PersonalBaselineMonitoringPanel),
  { ssr: false, loading: () => <p role="status">Loading usual care patterns…</p> },
);
const BehaviouralIntelligencePanel = dynamic(
  () => import("@/components/mvp-workspace/BehaviouralIntelligencePanel").then((module) => module.BehaviouralIntelligencePanel),
  { ssr: false, loading: () => <p role="status">Loading care patterns over time…</p> },
);
const ChangeIntelligencePanel = dynamic(
  () => import("@/components/mvp-workspace/ChangeIntelligencePanel").then((module) => module.ChangeIntelligencePanel),
  { ssr: false, loading: () => <p role="status">Loading recorded care changes…</p> },
);
const CareChangeHistoryPanel = dynamic(
  () => import("@/components/mvp-workspace/CareChangeHistoryPanel"),
  { ssr: false, loading: () => <p role="status">Loading earlier comparisons…</p> },
);

export default function CareChangesPage() {
  const [personId, setPersonId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadVersion, setLoadVersion] = useState(0);

  useEffect(() => {
    let active = true;
    let requestSequence = 0;
    const loadScopedPerson = async () => {
      const requestId = ++requestSequence;
      setPersonId("");
      setLoading(true);
      setError("");
      try {
        const session = await ensureAnonymousSession();
        if (!active || requestId !== requestSequence) return;
        if (!session.person?.id) throw new Error("Care record unavailable");
        setPersonId(session.person.id);
      } catch {
        if (active && requestId === requestSequence) {
          setError("Saved care changes could not be opened. Check your connection and try again.");
        }
      } finally {
        if (active && requestId === requestSequence) setLoading(false);
      }
    };
    void loadScopedPerson();
    window.addEventListener("personIdChanged", loadScopedPerson);
    return () => {
      active = false;
      requestSequence += 1;
      window.removeEventListener("personIdChanged", loadScopedPerson);
    };
  }, [loadVersion]);

  return (
    <div className="mobile-screen lcr-screen">
      <header className="lcr-header">
        <div>
          <p className="lcr-eyebrow">YOUR CARE RECORD</p>
          <h1>What has changed?</h1>
          <p className="lcr-intro">Compare what was recorded earlier with what has been reported more recently. A change in the notes does not by itself prove why it happened.</p>
        </div>
      </header>
      <CareInformationQuestionNav activeId="changes" />
      {loading ? <RecordState kind="loading" title="Loading saved care changes" /> : error ? (
        <RecordState kind="error" description={error} onAction={() => setLoadVersion((version) => version + 1)} />
      ) : personId ? (
        <div className="lcr-question-view">
          <section className="lcr-question-view__section" aria-labelledby="change-baseline-heading">
            <h2 id="change-baseline-heading">What was usual before?</h2>
            <p>Use the saved history as a comparison point. If there is not enough earlier information, the record will say so instead of guessing.</p>
            <PersonalBaselineMonitoringPanel personId={personId} />
          </section>
          <section className="lcr-question-view__section" aria-labelledby="change-patterns-heading">
            <h2 id="change-patterns-heading">What has been happening over time?</h2>
            <BehaviouralIntelligencePanel personId={personId} />
          </section>
          <section className="lcr-question-view__section" aria-labelledby="change-assessment-heading">
            <h2 id="change-assessment-heading">Which changes have been recorded?</h2>
            <ChangeIntelligencePanel personId={personId} />
          </section>
          <section className="lcr-question-view__section" aria-labelledby="change-history-heading">
            <h2 id="change-history-heading">Earlier comparisons and supporting reports</h2>
            <CareChangeHistoryPanel personId={personId} />
          </section>
        </div>
      ) : <RecordState kind="unavailable" title="Care record unavailable" />}
    </div>
  );
}
