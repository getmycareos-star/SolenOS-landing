"use client";

import { useState, type FormEvent } from "react";
import { ensureAnonymousSession, postJSON } from "@/api/client";

type SavedAppointment = { id: string; title: string };

export default function AppointmentRequestPanel() {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [provider, setProvider] = useState("");
  const [location, setLocation] = useState("");
  const [preparationNotes, setPreparationNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const saveAppointment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError("Enter an appointment name.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const session = await ensureAnonymousSession();
      const payload: Record<string, unknown> = {
        person_id: session.person.id,
        created_by_caregiver_id: session.caregiver.id,
        title: cleanTitle,
        provider: provider.trim() || null,
        location: location.trim() || null,
        preparation_notes: preparationNotes.trim() || null,
        status: date ? "scheduled" : "date_unknown",
        time_precision: date ? "date_only" : "unknown",
        time_provenance: date ? "caregiver_reported_date" : "not_recorded",
      };
      if (date) payload.scheduled_date = date;

      const saved = await postJSON("/appointments", payload) as SavedAppointment;
      if (!saved?.id) {
        throw new Error("The appointment could not be verified after saving.");
      }

      setNotice(date
        ? "Appointment saved. The date is recorded as caregiver-reported."
        : "Appointment saved without a date. Add the date when you know it.");
      setTitle("");
      setDate("");
      setProvider("");
      setLocation("");
      setPreparationNotes("");
      window.dispatchEvent(new Event("careRecordUpdated"));
      window.dispatchEvent(new Event("solenos:care-data-changed"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The appointment could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="basic-appointment-entry-title" className="guided-panel">
      <div className="guided-panel-heading">
        <div>
          <h3 id="basic-appointment-entry-title">Add an appointment</h3>
          <p>Record what your family knows. You can add the date later if it is not confirmed yet.</p>
        </div>
      </div>
      <form onSubmit={saveAppointment} style={{ display: "grid", gap: 12 }}>
        <label className="guided-capture-label">
          Appointment name
          <input
            value={title}
            onChange={event => setTitle(event.target.value)}
            maxLength={240}
            required
            placeholder="e.g. Neurology follow-up"
            disabled={saving}
          />
        </label>
        <label className="guided-capture-label">
          Date (if known)
          <input
            type="date"
            value={date}
            onChange={event => setDate(event.target.value)}
            disabled={saving}
          />
        </label>
        <label className="guided-capture-label">
          Doctor or clinic (optional)
          <input
            value={provider}
            onChange={event => setProvider(event.target.value)}
            maxLength={240}
            placeholder="Name of doctor or clinic"
            disabled={saving}
          />
        </label>
        <label className="guided-capture-label">
          Location (optional)
          <input
            value={location}
            onChange={event => setLocation(event.target.value)}
            maxLength={500}
            placeholder="Clinic or address"
            disabled={saving}
          />
        </label>
        <label className="guided-capture-label">
          Preparation note (optional)
          <textarea
            value={preparationNotes}
            onChange={event => setPreparationNotes(event.target.value)}
            maxLength={4000}
            rows={3}
            placeholder="Questions to ask or information to bring"
            disabled={saving}
          />
        </label>
        {error && <p role="alert" className="guided-footnote">{error}</p>}
        {notice && <p role="status" className="guided-footnote">{notice}</p>}
        <button type="submit" className="appointment-primary" disabled={saving || !title.trim()}>
          {saving ? "Saving appointment…" : "Save appointment"}
        </button>
      </form>
    </section>
  );
}
