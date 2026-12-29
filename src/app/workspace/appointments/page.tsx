"use client";

import { useEffect, useState } from "react";
import AppointmentWorkspace from "@/components/workflows/AppointmentWorkspace";
import AppointmentRequestPanel from "@/components/workflows/AppointmentRequestPanel";
import CareResponsibilitiesPanel from "@/components/workflows/CareResponsibilitiesPanel";
import { recordProductUsageEvent } from "@/api/client";
import { FeatureIntroduction } from "@/components/ui/FeatureIntroduction";
import { TaskAdaptiveNavigation } from "@/components/app-shell/TaskAdaptiveNavigation";

export default function AppointmentsPage() {
  useEffect(() => { recordProductUsageEvent("workflow_started", "appointments", { entry_point: "workspace_appointments" }); }, []);
  const [scopeEpoch, setScopeEpoch] = useState(0);

  useEffect(() => {
    const resetAppointmentWorkspace = () => setScopeEpoch((value) => value + 1);
    window.addEventListener("personIdChanged", resetAppointmentWorkspace);
    return () => window.removeEventListener("personIdChanged", resetAppointmentWorkspace);
  }, []);

  return (
    <section className="mobile-screen appointments-page">
      <FeatureIntroduction
        title="Appointments"
        purpose="Keep everything you need before, during and after an appointment together."
        actionLabel="Prepare for an appointment"
        actionHref="#appointment-workspace"
        help={<p>Before: gather questions and relevant information. During: record what happened and who provided the information. After: save instructions and follow-up questions. Preparation may be incomplete if some saved information cannot be retrieved.</p>}
      />
      <TaskAdaptiveNavigation activeTask="appointment" variant="switch" />
      <details className="task-secondary-disclosure">
        <summary>Care team and responsibilities</summary>
        <CareResponsibilitiesPanel />
      </details>
      <AppointmentRequestPanel key={scopeEpoch} />
      <div id="appointment-workspace" tabIndex={-1}><AppointmentWorkspace key={scopeEpoch} /></div>
    </section>
  );
}
