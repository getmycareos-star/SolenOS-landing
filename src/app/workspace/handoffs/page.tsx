"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { CareHandoffSharing } from "@/components/workflows/CareHandoffSharing";
import { CaregiverHandoverInbox } from "@/components/mvp-workspace/CaregiverHandoverInbox";
import CareResponsibilitiesPanel from "@/components/workflows/CareResponsibilitiesPanel";
import { recordProductUsageEvent } from "@/api/client";
import { FeatureIntroduction } from "@/components/ui/FeatureIntroduction";
import { TaskAdaptiveNavigation } from "@/components/app-shell/TaskAdaptiveNavigation";
import { readTaskAdaptiveContext, updateTaskAdaptiveContext } from "@/lib/task-adaptive/context";

type HandoffDraft = NonNullable<Parameters<typeof CareHandoffSharing>[0]["draft"]>;
type HandoffAudience = Parameters<typeof CareHandoffSharing>[0]["audience"];
type HandoffPurpose = Parameters<typeof CareHandoffSharing>[0]["purpose"];

function purposeForDraft(purpose: string): Exclude<HandoffPurpose, null> {
  if (purpose === "family_transition" || purpose === "return_to_care") return "today";
  if (purpose === "professional_appointment") return "appointment";
  return "overview";
}

export default function HandoffsPage() {
  useEffect(() => { recordProductUsageEvent("workflow_started", "handoffs", { entry_point: "workspace_handoffs" }); }, []);
  const [draft, setDraft] = useState<HandoffDraft | null>(null);
  const [audience, setAudience] = useState<HandoffAudience>(null);
  const [purpose, setPurpose] = useState<HandoffPurpose>(null);
  const [scopeEpoch, setScopeEpoch] = useState(0);
  const [resumeDraftId, setResumeDraftId] = useState<string | null>(null);
  useEffect(() => { setResumeDraftId(readTaskAdaptiveContext().handoffDraftId ?? null); }, []);

  useEffect(() => {
    const clearDraftForSessionChange = () => {
      setDraft(null);
      setAudience(null);
      setPurpose(null);
      setResumeDraftId(null);
      updateTaskAdaptiveContext({ handoffDraftId: null, handoffPreparePurpose: null, handoffPrepareAudience: null, handoffPrepareWindowDays: null, handoffPrepareAppointmentId: null });
      setScopeEpoch((value) => value + 1);
    };
    window.addEventListener("personIdChanged", clearDraftForSessionChange);
    return () => window.removeEventListener("personIdChanged", clearDraftForSessionChange);
  }, []);

  const resumeDraft = (savedDraft: HandoffDraft) => {
    setDraft(savedDraft);
    setAudience(savedDraft.audience ?? (savedDraft.purpose === "professional_appointment" ? "professional" : "family"));
    setPurpose(purposeForDraft(savedDraft.purpose));
    setResumeDraftId(savedDraft.draft_id);
    updateTaskAdaptiveContext({ handoffDraftId: savedDraft.draft_id });
  };

  const returnToHandoffs = () => {
    setDraft(null);
    setAudience(null);
    setPurpose(null);
    setResumeDraftId(null);
    updateTaskAdaptiveContext({ handoffDraftId: null });
  };

  return (
    <section className="mobile-screen workspace-handoffs-page" aria-label="Care handoffs">
      <FeatureIntroduction
        title="Handoffs"
        titleId="care-handoffs-title"
        purpose="Help another caregiver understand what has happened and what still needs attention."
        actionLabel="Prepare a care summary"
        actionHref="#prepare-handoff-heading"
        help={<p>Choose who the summary is for, review the reporting period and purpose, check the sources and missing information, then confirm exactly what will be shared. Preparing a draft does not share it.</p>}
      />
      <TaskAdaptiveNavigation activeTask="handoff" variant="switch" />

      <details className="task-secondary-disclosure">
        <summary>Care team and responsibilities</summary>
        <CareResponsibilitiesPanel />
      </details>
      <aside className="workspace-handoffs-boundary" role="note">
        <ShieldCheck size={20} aria-hidden="true" />
        <p>
          Check every summary before sharing. Preparing a summary does not change your Care Record. Only people approved to access this Care Record can receive it. Shared links expire.
        </p>
      </aside>

      {draft && (
        <button type="button" className="workspace-handoffs-back" onClick={returnToHandoffs}>
          <ArrowLeft size={16} aria-hidden="true" />
          Back to summaries
        </button>
      )}

      <details className="task-secondary-disclosure">
        <summary>Incoming care handoffs</summary>
        <CaregiverHandoverInbox key={scopeEpoch} />
      </details>

      <CareHandoffSharing
        key={scopeEpoch}
        draft={draft}
        audience={audience}
        purpose={purpose}
        resumeDraftId={resumeDraftId}
        onResumeDraft={resumeDraft}
      />
    </section>
  );
}
