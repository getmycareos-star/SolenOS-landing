"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ensureAnonymousSession, getJSON, postJSON } from "@/api/client";
import { Button } from "@/components/ui/Button";
import { caregiverStatusLabel } from "@/lib/caregiver-language";

type CaregiverOption = {
  id: string;
  name: string;
  session_caregiver_id?: string | null;
};

type CoverageItem = {
  id: string;
  appointment_id: string;
  appointment_title: string;
  scheduled_at: string | null;
  coverage_role: "attend" | "transport" | "preparation" | "follow_up" | "supervision";
  status: "proposed" | "accepted" | "declined" | "completed" | "withdrawn";
  effective_from: string;
  recorded_at: string | null;
  timezone: string;
};

const ROLE_LABELS: Record<CoverageItem["coverage_role"], string> = {
  attend: "Attend the appointment",
  transport: "Arrange or provide transport",
  preparation: "Prepare for the appointment",
  follow_up: "Handle appointment follow-up",
  supervision: "Provide supervision",
};

export default function AppointmentCoveragePanel({ appointmentId }: { appointmentId: string }) {
  const [caregivers, setCaregivers] = useState<CaregiverOption[]>([]);
  const [items, setItems] = useState<CoverageItem[]>([]);
  const [selectedCaregiver, setSelectedCaregiver] = useState("");
  const [role, setRole] = useState<CoverageItem["coverage_role"]>("attend");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!appointmentId) return;
    setLoading(true);
    setError("");
    try {
      const session = await ensureAnonymousSession();
      const coverageResult = await getJSON("/caregiver/adaptation/appointment-coverage") as {
        items?: CoverageItem[];
      };
      setItems((coverageResult.items || []).filter(item => item.appointment_id === appointmentId));
      try {
        const profileResult = await getJSON("/caregiver-profiles/" + encodeURIComponent(session.person.id)) as CaregiverOption[];
        const eligible = profileResult.filter(item => Boolean(item.session_caregiver_id));
        setCaregivers(eligible);
        if (!selectedCaregiver && eligible.length) setSelectedCaregiver(eligible[0].id);
      } catch {
        setCaregivers([]);
      }
    } catch {
      setError("Appointment coverage could not be loaded. Existing care assignments have not been changed.");
    } finally {
      setLoading(false);
    }
  }, [appointmentId, selectedCaregiver]);

  useEffect(() => { void load(); }, [load]);

  const propose = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedCaregiver) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await postJSON("/caregiver/adaptation/appointments/" + encodeURIComponent(appointmentId) + "/coverage", {
        caregiver_profile_id: selectedCaregiver,
        coverage_role: role,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      });
      setNotice("The request was sent. Coverage is not confirmed until that caregiver accepts.");
      await load();
    } catch {
      setError("The coverage request could not be saved. No caregiver has been marked as assigned.");
    } finally {
      setSaving(false);
    }
  };

  const respond = async (item: CoverageItem, decision: "accepted" | "declined") => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await postJSON(
        "/caregiver/adaptation/appointments/" + encodeURIComponent(appointmentId) +
        "/coverage/" + encodeURIComponent(item.id) + "/respond",
        { decision, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" },
      );
      setNotice(decision === "accepted" ? "You accepted this appointment responsibility." : "You declined this appointment responsibility.");
      await load();
    } catch {
      setError("Your response could not be saved. The previous coverage status remains unchanged.");
    } finally {
      setSaving(false);
    }
  };

  const withdraw = async (item: CoverageItem) => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await postJSON(
        "/caregiver/adaptation/appointments/" + encodeURIComponent(appointmentId) +
        "/coverage/" + encodeURIComponent(item.id) + "/withdraw",
        {},
      );
      setNotice("Your appointment coverage response was withdrawn. The appointment itself was not changed.");
      await load();
    } catch {
      setError("The coverage response could not be withdrawn.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="appointment-coverage" aria-label="Appointment caregiver coverage">
      <h5>Who is covering this appointment?</h5>
      <p className="guided-muted">Assign attendance, transport, preparation, follow-up or supervision separately. A request is not coverage until the named caregiver accepts it.</p>
      {caregivers.length > 0 && <form onSubmit={(event) => void propose(event)} className="guided-actions">
        <label className="guided-capture-label">Caregiver
          <select value={selectedCaregiver} onChange={(event) => setSelectedCaregiver(event.target.value)} disabled={saving || loading}>
            {caregivers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="guided-capture-label">Responsibility
          <select value={role} onChange={(event) => setRole(event.target.value as CoverageItem["coverage_role"])} disabled={saving || loading}>
            {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <Button type="submit" disabled={saving || loading || !selectedCaregiver} loading={saving}>Request coverage</Button>
      </form>}
      {loading && <p className="guided-muted">Loading appointment coverage…</p>}
      {!loading && items.length === 0 && <p className="guided-muted">No explicit coverage request or acceptance is recorded for you for this appointment. The appointment creator is not assumed to be the attendee.</p>}
      {items.map(item => <article key={item.id} className="guided-proposal">
        <strong>{ROLE_LABELS[item.coverage_role] || "Appointment responsibility"} · {caregiverStatusLabel(item.status) || "Status not recorded"}</strong>
        <p>{item.scheduled_at ? new Date(item.scheduled_at).toLocaleString() : "Appointment date and time not recorded"}</p>
        {item.status === "proposed" && <>
          <p>This request is waiting for your response. You are not yet counted as confirmed coverage.</p>
          <div className="guided-actions">
            <Button type="button" disabled={saving} onClick={() => void respond(item, "accepted")}>Accept responsibility</Button>
            <Button type="button" variant="secondary" disabled={saving} onClick={() => void respond(item, "declined")}>Decline</Button>
          </div>
        </>}
        {item.status === "accepted" && <Button type="button" variant="secondary" disabled={saving} onClick={() => void withdraw(item)}>Withdraw acceptance</Button>}
      </article>)}
      {error && <p role="alert" className="guided-muted">{error}</p>}
      {notice && <p role="status" className="guided-muted">{notice}</p>}
    </section>
  );
}
