"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ensureAnonymousSession, getJSON } from "@/api/client";
import { caregiverStatusLabel, caregiverSourceText } from "@/lib/caregiver-language";
import { RecordState } from "@/components/ui/RecordState";

type AppointmentBrief = {
  person_scope_verified?: boolean;
  person_id?: string;
  read_only?: boolean;
  next_appointment?: {
    source_id: string;
    title: string;
    scheduled_at?: string | null;
    provider?: string | null;
    location?: string | null;
    status: string;
    booking_status?: 'not_booked' | 'booking_requested' | 'confirmed' | 'cancelled' | 'rescheduled';
    booking_confirmation_method?: string | null;
    booking_contact?: string | null;
    booking_instructions?: string | null;
  } | null;
  appointments?: Array<{
    source_id: string;
    title: string;
    scheduled_at?: string | null;
    status: string;
  }>;
  appointment_context_status?: {
    code?: string;
    has_appointment_information?: boolean;
    dependency_review_required?: boolean;
    withheld_appointment_count?: number;
  };
  appointment_related_open_loops?: Array<{
    source_id: string;
    title: string;
    description?: string | null;
    status: string;
    priority?: string | null;
    deadline_at?: string | null;
    appointment_id?: string | null;
  }>;
  appointment_needs?: Array<{
    source_id: string;
    question: string;
    priority?: string | null;
    status: string;
  }>;
  lcr_retrieval_status?: {
    status?: "complete" | "partial" | "failed" | string;
    failed_sources?: string[];
  };
};

function displayDate(value?: string | null) {
  if (!value) return "Date not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date not recorded" : date.toLocaleString();
}

const closedAppointmentStatuses = new Set(["cancelled", "canceled", "completed", "resolved", "closed", "answered", "reconciled", "no_show", "no-show"]);

function timestamp(value?: string | null): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function followUpTimingLabel(value: string | null | undefined, now: number): string | null {
  const due = timestamp(value);
  if (due === null) return null;
  if (due <= now) return "Past due";
  if (due - now <= 24 * 60 * 60 * 1000) return "Due within 24 hours";
  return null;
}

function priorityRank(value?: string | null): number {
  switch (String(value ?? "").trim().toLowerCase()) {
    case "critical": return 0;
    case "high": return 1;
    case "medium": return 2;
    case "low": return 3;
    default: return 4;
  }
}

/**
 * A compact view of appointment information already returned by the
 * appointment workflow. It never creates, books, or infers an appointment.
 */
export function UpcomingAppointmentSummary() {
  const [brief, setBrief] = useState<AppointmentBrief | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const requestVersion = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestVersion.current;
    setLoading(true);
    setError(false);
    try {
      const session = await ensureAnonymousSession();
      const activePersonId = session.person?.id;
      const result = await getJSON("/appointment-workspaces/preparation-brief?window_days=90") as AppointmentBrief;
      if (
        !result ||
        !activePersonId ||
        result.person_scope_verified !== true ||
        result.person_id !== activePersonId ||
        result.read_only !== true ||
        !Array.isArray(result.appointments)
      ) {
        throw new Error("Appointment information could not be verified for the active care record.");
      }
      if (requestId !== requestVersion.current) return;
      setBrief(result);
    } catch {
      if (requestId !== requestVersion.current) return;
      setBrief(null);
      setError(true);
    } finally {
      if (requestId === requestVersion.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const refreshAfterPersonChange = () => {
      setBrief(null);
      void load();
    };
    const refreshAfterRecordWrite = () => { void load(); };
    window.addEventListener("personIdChanged", refreshAfterPersonChange);
    window.addEventListener("careRecordUpdated", refreshAfterRecordWrite);
    return () => {
      requestVersion.current += 1;
      window.removeEventListener("personIdChanged", refreshAfterPersonChange);
      window.removeEventListener("careRecordUpdated", refreshAfterRecordWrite);
    };
  }, [load]);

  const appointment = brief?.next_appointment ?? null;
  const appointmentStatus = String(appointment?.status ?? "").trim().toLowerCase();
  const now = Date.now();
  const appointmentFollowUps = (brief?.appointment_related_open_loops ?? [])
    .filter((item) => !closedAppointmentStatuses.has(String(item.status ?? "").trim().toLowerCase()))
    .sort((left, right) => {
      const leftDue = timestamp(left.deadline_at);
      const rightDue = timestamp(right.deadline_at);
      const urgencyRank = (due: number | null) => due === null ? 3 : due <= now ? 0 : due - now <= 24 * 60 * 60 * 1000 ? 1 : 2;
      return urgencyRank(leftDue) - urgencyRank(rightDue)
        || priorityRank(left.priority) - priorityRank(right.priority)
        || (leftDue ?? Number.POSITIVE_INFINITY) - (rightDue ?? Number.POSITIVE_INFINITY)
        || left.source_id.localeCompare(right.source_id);
    });
  const appointmentQuestions = (brief?.appointment_needs ?? [])
    .filter((item) => !closedAppointmentStatuses.has(String(item.status ?? "").trim().toLowerCase()))
    .sort((left, right) => priorityRank(left.priority) - priorityRank(right.priority) || left.source_id.localeCompare(right.source_id));
  const retrievalStatus = brief?.lcr_retrieval_status?.status;
  const appointmentContextCode = brief?.appointment_context_status?.code;
  const appointmentContextIncomplete = brief?.appointment_context_status?.dependency_review_required === true
    || (retrievalStatus !== undefined && retrievalStatus !== "complete")
    || ["retrieval_failed", "retrieval_partial", "source_unavailable", "incomplete", "appointment_needs_review"].includes(String(appointmentContextCode ?? ""));
  const appointmentHasTime = Boolean(appointment?.scheduled_at && /T\d{2}:\d{2}/.test(appointment.scheduled_at));
  const appointmentTime = appointmentHasTime ? timestamp(appointment?.scheduled_at) : null;
  const appointmentIsPast = Boolean(
    appointment && appointmentTime !== null && appointmentTime <= now
    && !closedAppointmentStatuses.has(appointmentStatus)
  );
  const appointmentIsTimeSensitive = Boolean(
    appointment && appointmentTime !== null && appointmentTime > now
    && appointmentTime - now <= 24 * 60 * 60 * 1000
    && !closedAppointmentStatuses.has(appointmentStatus)
  );
  const appointmentCanBePrepared = Boolean(appointment && !closedAppointmentStatuses.has(appointmentStatus));
  const appointmentActionLabel = appointmentIsPast || ["overdue", "date_unknown"].includes(appointmentStatus)
    ? "Review appointment details"
    : "Prepare for this visit";

  return (
    <section className="solenos-upcoming-appointment" aria-labelledby="solenos-upcoming-appointment-title">
      <div className="solenos-upcoming-appointment__heading">
        <div>
          <h2 id="solenos-upcoming-appointment-title">Appointments</h2>
          <p>Visits already recorded in your Care Record.</p>
        </div>
        <Link href="/workspace/appointments">View appointments</Link>
      </div>
      {loading ? <RecordState kind="loading" title="Checking recorded appointments" /> : error ? (
        <RecordState kind="error" title="Appointment information is unavailable" description="Your saved care information has not been changed." onAction={() => void load()} />
      ) : (
        <>
          {appointmentContextIncomplete && (
            <p className="solenos-upcoming-appointment__notice" role="status">
              {brief?.appointment_context_status?.dependency_review_required
                ? "Appointment details are temporarily withheld while a care-record correction is reviewed. This does not mean the visit was cancelled."
                : "Some care-record sources could not be checked. The appointment information below may be incomplete."}
            </p>
          )}
          {appointment ? (
            <div className={`solenos-upcoming-appointment__item${appointmentIsTimeSensitive ? " is-time-sensitive" : ""}`}>
              {appointmentIsTimeSensitive && <p className="solenos-upcoming-appointment__timing">Coming up within 24 hours</p>}
              <strong>{caregiverSourceText(appointment.title) || "Recorded appointment"}</strong>
              <p>{displayDate(appointment.scheduled_at)} · {caregiverStatusLabel(appointment.status) || "Status not recorded"}</p>
              {appointment.provider && <p>{caregiverSourceText(appointment.provider)}</p>}
              {appointment.location && <p>{caregiverSourceText(appointment.location)}</p>}
              {appointment.booking_contact && <p>Provider contact: {caregiverSourceText(appointment.booking_contact)}</p>}
              {appointment.booking_instructions && <p>Booking instructions: {caregiverSourceText(appointment.booking_instructions)}</p>}
              {appointmentCanBePrepared && <p><Link className="solenos-upcoming-appointment__prepare" href="/workspace/appointments">{appointmentActionLabel}</Link></p>}
              <small>{appointment.booking_status === 'confirmed' ? 'You recorded that the provider confirmed this booking. SolenOS has not independently verified it.' : appointment.booking_status === 'booking_requested' ? 'A booking request is recorded; provider confirmation has not been recorded.' : appointment.booking_status === 'rescheduled' ? 'A replacement date is recorded; confirmation of the new time is still separate.' : appointment.booking_status === 'cancelled' ? 'This booking is recorded as cancelled.' : 'This is a Care Record entry. SolenOS has not booked or confirmed it with a provider.'}</small>
            </div>
          ) : (brief?.appointments?.length ?? 0) > 0 ? (
            <ul className="solenos-upcoming-appointment__list">
              {(brief?.appointments ?? []).slice(0, 2).map(item => (
                <li key={item.source_id}>
                  <strong>{caregiverSourceText(item.title) || "Recorded appointment"}</strong>
                  <span>{displayDate(item.scheduled_at)} · {caregiverStatusLabel(item.status) || "Status not recorded"}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {(appointmentFollowUps.length > 0 || appointmentQuestions.length > 0) && (
            <div className="solenos-upcoming-appointment__follow-ups">
              <h3>Appointment follow-ups</h3>
              {appointmentFollowUps.slice(0, 2).map(item => (
                <div key={`follow-up:${item.source_id}`}>
                  <strong>{caregiverSourceText(item.title) || "Recorded follow-up"}</strong>
                  {item.description && <p>{caregiverSourceText(item.description)}</p>}
                  <small>
                    {caregiverStatusLabel(item.status) || "Open"}
                    {item.deadline_at ? ` · Due ${displayDate(item.deadline_at)}` : ""}
                  </small>
                </div>
              ))}
              {appointmentQuestions.slice(0, 2).map(item => (
                <div key={`question:${item.source_id}`}>
                  <strong>{caregiverSourceText(item.question) || "Appointment question to resolve"}</strong>
                  <small>{caregiverStatusLabel(item.status) || "Open question"}</small>
                </div>
              ))}
              {appointmentFollowUps.length > 0 && <p><Link href="/workspace/open-loops">Review care follow-ups</Link></p>}
              {appointmentQuestions.length > 0 && <p><Link href="/workspace/care-continuity/clarification">Review appointment questions</Link></p>}
            </div>
          )}
          {!appointment && (brief?.appointments?.length ?? 0) === 0 && appointmentFollowUps.length === 0 && appointmentQuestions.length === 0 && (
            appointmentContextCode === "no_appointment_information" ? (
              <p role="status">No appointment information was returned from the available sources. This does not prove that no appointment exists.</p>
            ) : appointmentContextCode === "follow_up_needed" ? (
              <p role="status">A follow-up is recorded, but no appointment date or booking is confirmed.</p>
            ) : (
              <p role="status">Appointment information could not be confirmed in this summary.</p>
            )
          )}
        </>
      )}
    </section>
  );
}
