"use client";

import { useCallback, useEffect, useState } from "react";
import { ensureAnonymousSession, getJSON, postJSON, deleteJSON } from "@/api/client";

type Plugin = { id: string; name: string; description: string; status: string; available?: boolean; unavailable_reason?: string; access_mode: string; connected_at?: string | null; last_sync_at?: string | null };
type Calendar = { id: string; name: string; primary: boolean; access_role: string };
type Permission = { id: string; integration: string; capability: string; resource_scope: Record<string, unknown>; expires_at?: string | null; revoked_at?: string | null };
type CalendarEvent = { id: string; title: string; description?: string; schedule_conflicts?: Array<{ event_id: string; start_at: string; end_at: string; verification: string }>; start: { dateTime?: string; date?: string }; end: { dateTime?: string; date?: string }; start_at?: string | null; end_at?: string | null; timezone?: string | null; location?: string; status: string; is_removed?: boolean; removed_at?: string | null; classification: string; confidence: string; classification_evidence: Array<{ field?: string; evidence_type?: string }>; understanding_status: string; caregiver_confirmed_category?: string | null; caregiver_note?: string | null; requires_clarification: boolean; appointment_id?: string | null; verification: string };
type AppointmentOption = { id: string; title: string; scheduled_at?: string | null; status: string; location?: string | null };
type CalendarEventVersion = { version: number; recorded_at?: string | null; title: string; timezone?: string | null; start: { dateTime?: string; date?: string; timeZone?: string }; end: { dateTime?: string; date?: string }; location?: string; status: string; verification: string };
const EVENT_CATEGORIES = [
  ["medical_appointment", "Medical appointment"],
  ["medication_related", "Medication-related"],
  ["therapy", "Therapy"],
  ["daily_care", "Daily care"],
  ["caregiver_coordination", "Caregiver coordination"],
  ["administrative", "Care administration"],
  ["personal", "Personal"],
  ["unknown", "Not sure"],
] as const;
type Activity = { event_type: string; outcome: string; occurred_at?: string | null };

function eventDate(value: CalendarEvent["start"], sourceTimezone?: string | null): string {
  if (value?.date) return value.date;
  const raw = value?.dateTime;
  if (!raw) return "Time not provided";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  const localTime = parsed.toLocaleString();
  if (!sourceTimezone) return `${localTime} (your device's time zone)`;
  try {
    const sourceTime = parsed.toLocaleString(undefined, { timeZone: sourceTimezone });
    const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return sourceTimezone === localZone
      ? `${sourceTime} (${sourceTimezone})`
      : `${sourceTime} (${sourceTimezone}) · your local time ${localTime}`;
  } catch {
    return `${localTime} (your device's time zone; calendar time zone: ${sourceTimezone})`;
  }
}

export default function PluginsPage() {
  const [plugin, setPlugin] = useState<Plugin | null>(null);
  const [calendars, setCalendars] = useState<Calendar[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [syncStatus, setSyncStatus] = useState<{ status: string; last_success_at?: string | null; last_error_code?: string | null } | null>(null);
  const [eventCategoryDrafts, setEventCategoryDrafts] = useState<Record<string, string>>({});
  const [eventNotes, setEventNotes] = useState<Record<string, string>>({});
  const [appointments, setAppointments] = useState<AppointmentOption[]>([]);
  const [appointmentDrafts, setAppointmentDrafts] = useState<Record<string, string>>({});
  const [eventHistories, setEventHistories] = useState<Record<string, CalendarEventVersion[]>>({});
  const [historyOpen, setHistoryOpen] = useState<Record<string, boolean>>({});
  const [historyLoading, setHistoryLoading] = useState<Record<string, boolean>>({});
  const [activity, setActivity] = useState<Activity[]>([]);
  const [selectedCalendar, setSelectedCalendar] = useState("");
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      await ensureAnonymousSession();
      const result = await getJSON("/plugins") as { plugins?: Plugin[] };
      const current = result.plugins?.find((item) => item.id === "google_calendar") ?? null;
      // Fail closed: a missing registry entry is not permission to initiate OAuth.
      setPlugin(current ?? {
        id: "google_calendar",
        name: "Google Calendar",
        description: "",
        status: "unavailable",
        available: false,
        unavailable_reason: "registry_unavailable",
        access_mode: "read_only",
      });
      if (current?.available === true && current.status === "connected") {
        const [calendarResult, permissionResult, activityResult, appointmentResult] = await Promise.all([
          getJSON("/plugins/google/calendars") as Promise<{ calendars?: Calendar[] }>,
          getJSON("/cuaf/permissions") as Promise<{ items?: Permission[] }>,
          getJSON("/plugins/activity") as Promise<{ items?: Activity[] }>,
          getJSON("/calendar-intelligence/appointments") as Promise<{ appointments?: AppointmentOption[] }>,
        ]);
        setCalendars(calendarResult.calendars ?? []);
        setPermissions(permissionResult.items ?? []);
        setActivity(activityResult.items ?? []);
        setAppointments(appointmentResult.appointments ?? []);
      } else {
        setCalendars([]);
        setPermissions([]);
        setEvents([]);
        setSyncStatus(null);
        setSelectedCalendar("");
        setEventHistories({});
        setHistoryOpen({});
        setActivity([]);
        setAppointments([]);
      }
    } catch {
      setPlugin({
        id: "google_calendar",
        name: "Google Calendar",
        description: "",
        status: "unavailable",
        available: false,
        unavailable_reason: "registry_unavailable",
        access_mode: "read_only",
      });
      setCalendars([]);
      setPermissions([]);
      setEvents([]);
      setSyncStatus(null);
      setSelectedCalendar("");
      setEventHistories({});
      setHistoryOpen({});
      setActivity([]);
      setAppointments([]);
      setError("Connected apps are unavailable right now. Google Calendar cannot be connected or synchronized.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const finishOAuth = async () => {
      const params = new URLSearchParams(window.location.search);
      const code = params.get("code");
      const state = params.get("state");
      const providerError = params.get("error");
      if (code || state || providerError) {
        try {
          await ensureAnonymousSession();
          const registry = await getJSON("/plugins") as { plugins?: Plugin[] };
          const current = registry.plugins?.find((item) => item.id === "google_calendar");
          if (current?.available !== true) {
            window.history.replaceState({}, "", window.location.pathname);
            setNotice("Google Calendar is temporarily unavailable. No connection was made.");
            await load();
            return;
          }
        } catch {
          window.history.replaceState({}, "", window.location.pathname);
          setError("Google Calendar is unavailable. No connection was made.");
          await load();
          return;
        }
      }
      if (!code && !state && !providerError) {
        await load();
        return;
      }
      window.history.replaceState({}, "", window.location.pathname);
      if (providerError) {
        setError("Google Calendar connection was cancelled or declined.");
        await load();
        return;
      }
      if (!code || !state) {
        setError("The Google Calendar response was incomplete. Please connect again.");
        await load();
        return;
      }
      setWorking(true);
      try {
        await ensureAnonymousSession();
        await postJSON("/plugins/google/oauth/callback", { code, state });
        if (active) setNotice("Google Calendar is connected. Choose which calendar SolenOS may read.");
      } catch {
        if (active) setError("Google Calendar could not be connected. Please try again.");
      } finally {
        if (active) {
          setWorking(false);
          await load();
        }
      }
    };
    void finishOAuth();
    return () => { active = false; };
  }, [load]);

  const connect = async () => {
    if (plugin?.available !== true || plugin.status === "unavailable") return;
    setWorking(true);
    setError("");
    try {
      await ensureAnonymousSession();
      const result = await postJSON("/plugins/google/oauth/start", {}) as { authorization_url?: string };
      if (!result.authorization_url) throw new Error("Missing authorization URL");
      window.location.assign(result.authorization_url);
    } catch {
      setError("Google Calendar isn't ready to connect. The service may need its Google connection settings.");
      setWorking(false);
    }
  };

  const hasPermission = (calendarId: string) => permissions.some((item) =>
    item.integration === "google_calendar" &&
    item.capability === "calendar.read" &&
    !item.revoked_at &&
    item.resource_scope?.calendar_id === calendarId &&
    (!item.expires_at || Date.parse(item.expires_at) > Date.now())
  );

  const openCalendar = async (calendarId: string) => {
    setSelectedCalendar(calendarId);
    setEvents([]);
    setSyncStatus(null);
    setWorking(true);
    setError("");
    setNotice("");
    try {
      if (!hasPermission(calendarId)) {
        await postJSON(`/plugins/google/calendars/${encodeURIComponent(calendarId)}/permission`, {});
        const updated = await getJSON("/cuaf/permissions") as { items?: Permission[] };
        setPermissions(updated.items ?? []);
      }
      const sync = await postJSON(`/calendar-intelligence/calendars/${encodeURIComponent(calendarId)}/sync`, {}) as { status?: string; events_processed?: number };
      if (sync.status !== "succeeded") throw new Error("Sync was not confirmed");
      const result = await getJSON(`/calendar-intelligence/calendars/${encodeURIComponent(calendarId)}/events`) as { events?: CalendarEvent[]; sync?: { status: string; last_success_at?: string | null; last_error_code?: string | null } };
      setEvents(result.events ?? []);
      setSyncStatus(result.sync ?? null);
      setNotice(`Calendar checked. ${sync.events_processed ?? 0} event changes processed.`);
      const activityResult = await getJSON("/plugins/activity") as { items?: Activity[] };
      setActivity(activityResult.items ?? []);
    } catch {
      // A failed provider request must not hide the last successful local snapshot.
      try {
        const cached = await getJSON(`/calendar-intelligence/calendars/${encodeURIComponent(calendarId)}/events`) as { events?: CalendarEvent[]; sync?: { status: string; last_success_at?: string | null; last_error_code?: string | null } };
        setEvents(cached.events ?? []);
        setSyncStatus(cached.sync ?? null);
        setError("Google Calendar could not be refreshed. Showing the last successfully saved calendar information; it may be out of date.");
      } catch {
        setError("Calendar sync did not complete. We could not load the last saved calendar information.");
      }
    } finally {
      setWorking(false);
    }
  };

  const confirmEventCategory = async (event: CalendarEvent, decision: "confirm" | "correct" | "not_care_related" = "confirm") => {
    const category = eventCategoryDrafts[event.id] || event.classification || "unknown";
    setWorking(true);
    setError("");
    try {
      const result = await postJSON(`/calendar-intelligence/events/${encodeURIComponent(event.id)}/understanding`, {
        category: decision === "not_care_related" ? "personal" : category,
        decision,
        correction_note: eventNotes[event.id] !== undefined ? (eventNotes[event.id] || null) : (event.caregiver_note || null),
      }) as { recorded?: boolean; understanding_status?: string; classification?: string };
      if (!result.recorded) throw new Error("Caregiver understanding was not recorded");
      setEvents(current => current.map(item => item.id === event.id ? {
        ...item,
        classification: result.classification || category,
        caregiver_confirmed_category: result.classification || category,
        caregiver_note: eventNotes[event.id] !== undefined ? (eventNotes[event.id] || null) : (event.caregiver_note || null),
        understanding_status: result.understanding_status || "confirmed",
        requires_clarification: false,
      } : item));
      setNotice("Your event understanding has been saved. The Living Care Record was not changed.");
    } catch {
      setError("We couldn't save your event understanding. Please try again.");
    } finally {
      setWorking(false);
    }
  };

  const toggleEventHistory = async (eventId: string) => {
    if (historyOpen[eventId]) {
      setHistoryOpen(current => ({ ...current, [eventId]: false }));
      return;
    }
    setHistoryOpen(current => ({ ...current, [eventId]: true }));
    if (eventHistories[eventId]) return;
    setHistoryLoading(current => ({ ...current, [eventId]: true }));
    try {
      const result = await getJSON(`/calendar-intelligence/events/${encodeURIComponent(eventId)}/history`) as { versions?: CalendarEventVersion[] };
      setEventHistories(current => ({ ...current, [eventId]: result.versions ?? [] }));
    } catch {
      setError("We couldn't load this event's saved change history.");
      setHistoryOpen(current => ({ ...current, [eventId]: false }));
    } finally {
      setHistoryLoading(current => ({ ...current, [eventId]: false }));
    }
  };

  const createAppointmentFromEvent = async (event: CalendarEvent) => {
    setWorking(true);
    setError("");
    try {
      const result = await postJSON(`/calendar-intelligence/events/${encodeURIComponent(event.id)}/create-appointment`, {}) as { created?: boolean; appointment_id?: string; title?: string; scheduled_at?: string };
      if (!result.created || !result.appointment_id) throw new Error("Appointment creation was not confirmed");
      setEvents(current => current.map(item => item.id === event.id ? { ...item, appointment_id: result.appointment_id } : item));
      setAppointments(current => [...current, {
        id: result.appointment_id!,
        title: result.title || event.title,
        scheduled_at: result.scheduled_at || event.start_at || null,
        status: "scheduled",
      }]);
      setNotice("The appointment was added to SolenOS from your confirmed calendar event. No clinical care facts were created.");
    } catch {
      setError("We couldn't add this event as an appointment. Check your permission and event time. Past events must be linked to an existing appointment or added manually so attendance is not assumed.");
    } finally {
      setWorking(false);
    }
  };

  const linkEventToAppointment = async (event: CalendarEvent) => {
    const appointmentId = appointmentDrafts[event.id];
    if (!appointmentId) return;
    setWorking(true);
    setError("");
    try {
      const result = await postJSON(`/calendar-intelligence/events/${encodeURIComponent(event.id)}/link-appointment`, {
        appointment_id: appointmentId,
      }) as { linked?: boolean; appointment_id?: string };
      if (!result.linked) throw new Error("Appointment link was not confirmed");
      setEvents(current => current.map(item => item.id === event.id ? { ...item, appointment_id: result.appointment_id || appointmentId } : item));
      setNotice("This calendar event is now linked to the selected SolenOS appointment. No care facts were added or changed.");
    } catch {
      setError("We couldn't link this event to the appointment. Check your permission and try again.");
    } finally {
      setWorking(false);
    }
  };

  const revokeCalendar = async (calendarId: string) => {
    setWorking(true);
    setError("");
    try {
      await deleteJSON(`/plugins/google/calendars/${encodeURIComponent(calendarId)}/permission`);
      setPermissions((current) => current.filter((item) => item.resource_scope?.calendar_id !== calendarId));
      if (selectedCalendar === calendarId) {
        setSelectedCalendar("");
        setEvents([]);
      }
      setNotice("Calendar access was revoked.");
    } catch {
      setError("We couldn't revoke this calendar's access. Please try again.");
    } finally {
      setWorking(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm("Disconnect Google Calendar? SolenOS will stop reading your calendars and revoke the calendar permissions you granted.")) return;
    setWorking(true);
    setError("");
    try {
      await deleteJSON("/plugins/google/connection");
      setNotice("Google Calendar was disconnected.");
      setSelectedCalendar("");
      setEvents([]);
      await load();
    } catch {
      setError("We couldn't disconnect Google Calendar. Please try again.");
    } finally {
      setWorking(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
      <header className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Workspace settings</p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">Connected apps</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
          Connect services you already use. You choose what SolenOS can access, and you can turn access off at any time.
        </p>
      </header>

      {error && <div role="alert" className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
      {notice && <div role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
      {loading ? <p className="text-sm text-slate-500">Loading connected apps…</p> : (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-lg font-semibold text-blue-700">G</span>
                <div>
                  <h2 className="font-semibold text-slate-900">Google Calendar</h2>
                  <p className="text-xs text-slate-500">Calendar · Read-only</p>
                </div>
              </div>
              <p className="mt-3 max-w-xl text-sm leading-6 text-slate-600">
                View upcoming events from calendars you select. Events remain external information; they are not automatically added to the Living Care Record.
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
              {plugin?.available !== true ? "Temporarily unavailable" : plugin?.status === "connected" ? "Connected" : plugin?.status === "reauth_required" ? "Reconnect needed" : "Not connected"}
            </span>
          </div>

          {plugin?.available !== true ? (
            <p className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm leading-6 text-slate-600">
              {plugin?.unavailable_reason === "not_configured"
                ? "Google Calendar is not fully configured and cannot be connected or synchronized. No authorization is being requested."
                : plugin?.unavailable_reason === "registry_unavailable"
                  ? "Google Calendar availability could not be confirmed. Connection and synchronization are disabled until the service can be checked. Your saved care records are unchanged."
                  : "Google Calendar is temporarily paused and cannot be connected or synchronized right now. Your SolenOS care records and other features remain available. No Google authorization is being requested."}
            </p>
          ) : plugin?.status !== "connected" ? (
            <button type="button" disabled={working} onClick={connect} className="mt-5 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">
              {working ? "Connecting…" : plugin?.status === "reauth_required" ? "Reconnect Google Calendar" : "Connect Google Calendar"}
            </button>
          ) : (
            <>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <p className="text-sm font-medium text-slate-800">Choose a calendar</p>
                <button type="button" disabled={working} onClick={disconnect} className="text-sm font-medium text-rose-700 underline disabled:opacity-50">Disconnect Google Calendar</button>
              </div>
              <p className="mt-2 text-xs leading-5 text-slate-500">Approving a calendar lets SolenOS read its event titles, dates, times and available details for up to 90 days. This does not authorize changes to the Living Care Record, messages to other people or calendar edits. You can revoke access at any time; revoking also deletes that calendar's locally stored event details and sync history.</p>
              <div className="mt-3 grid gap-2">
                {calendars.map((calendar) => {
                  const allowed = hasPermission(calendar.id);
                  return (
                    <div key={calendar.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">{calendar.name}{calendar.primary ? " · Primary" : ""}</p>
                        <p className="text-xs text-slate-500">{allowed ? "SolenOS can read this calendar" : "Not yet approved"}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <button type="button" disabled={working} onClick={() => void openCalendar(calendar.id)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 disabled:opacity-50">
                          {allowed ? "Sync and review" : "Approve access and sync"}
                        </button>
                        {allowed && <button type="button" disabled={working} onClick={() => void revokeCalendar(calendar.id)} className="text-xs font-medium text-rose-700 underline disabled:opacity-50">Revoke</button>}
                      </div>
                    </div>
                  );
                })}
                {calendars.length === 0 && <p className="text-sm text-slate-500">No calendars were returned by Google.</p>}
              </div>
            </>
          )}
        </section>
      )}

      {plugin?.status === "connected" && (
        <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-slate-900">Recent activity</h2>
          <p className="mt-1 text-xs text-slate-500">A record of connection, permission and synchronization activity.</p>
          <div className="mt-3 divide-y divide-slate-100">
            {activity.map((item, index) => (
              <div key={`${item.event_type}-${item.occurred_at ?? index}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                <span className="text-slate-700">{item.event_type.replaceAll(".", " ")}</span>
                <span className="text-slate-500">{item.outcome}{item.occurred_at ? ` · ${new Date(item.occurred_at).toLocaleString()}` : ""}</span>
              </div>
            ))}
            {activity.length === 0 && <p className="py-2 text-sm text-slate-500">No activity has been recorded yet.</p>}
          </div>
        </section>
      )}
      {selectedCalendar && (
        <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-slate-900">Calendar events</h2>
          <p className="mt-1 text-xs text-slate-500">External information · Not part of the Living Care Record unless you separately record and approve a care update.</p>
          {syncStatus && <p className="mt-2 text-xs text-slate-500">Sync: {syncStatus.status}{syncStatus.last_success_at ? ` · Last successful check ${new Date(syncStatus.last_success_at).toLocaleString()}` : ""}</p>}
          <div className="mt-4 divide-y divide-slate-100">
            {events.map((event) => {
              const suggested = event.classification || "unknown";
              const chosen = eventCategoryDrafts[event.id] || suggested;
              const confirmed = ["confirmed", "corrected"].includes(event.understanding_status);
              return (
                <article key={event.id} className="py-4">
                  <h3 className="text-sm font-medium text-slate-900">{event.title}</h3>
                  <p className="mt-1 text-sm text-slate-600">{eventDate(event.start, event.timezone)}</p>
                  {event.location && <p className="mt-1 text-xs text-slate-500">{event.location}</p>}
                  {event.description && <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-600">{event.description}</p>}
                  {event.schedule_conflicts && event.schedule_conflicts.length > 0 && <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-3" role="status">
                    <p className="text-xs font-medium text-amber-900">This time overlaps another calendar event.</p>
                    {event.schedule_conflicts.map(conflict => <p key={conflict.event_id} className="mt-1 text-xs text-amber-800">Your local time: {new Date(conflict.start_at).toLocaleString()} – {new Date(conflict.end_at).toLocaleTimeString()}</p>)}
                    <p className="mt-1 text-xs text-amber-800">This is a scheduling overlap only. SolenOS does not assume either event is a care commitment or that the appointments conflict in practice.</p>
                  </div>}
                  <button type="button" onClick={() => void toggleEventHistory(event.id)} disabled={historyLoading[event.id]} className="mt-2 text-xs font-medium text-emerald-800 underline disabled:opacity-50">{historyLoading[event.id] ? "Loading saved versions…" : historyOpen[event.id] ? "Hide event changes" : "View saved event versions"}</button>
                  {historyOpen[event.id] && <div className="mt-2 rounded-md border border-slate-200 p-3">
                    {(eventHistories[event.id] || []).map(version => <div key={version.version} className="border-b border-slate-100 py-2 last:border-0">
                      <p className="text-xs font-medium text-slate-700">Saved version {version.version}{version.recorded_at ? ` · ${new Date(version.recorded_at).toLocaleString()}` : ""}</p>
                      <p className="mt-1 text-xs text-slate-600">{version.title} · {eventDate(version.start, version.start.timeZone || version.timezone)}</p>
                      {version.location && <p className="text-xs text-slate-500">{version.location}</p>}
                      <p className="text-xs text-slate-500">Provider status: {version.status} · external and unverified</p>
                    </div>)}
                    {(eventHistories[event.id] || []).length <= 1 && <p className="text-xs text-slate-500">Only the initial version has been saved. No provider changes are recorded yet.</p>}
                  </div>}
                  {event.is_removed ? (
                    <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3" role="status">
                      <p className="text-xs font-semibold text-amber-900">This event was cancelled or removed from Google Calendar.</p>
                      <p className="mt-1 text-xs text-amber-800">SolenOS has kept its saved history. This does not tell us whether the appointment took place, was cancelled by the provider, or was removed for another reason.</p>
                      {event.appointment_id && <p className="mt-1 text-xs text-amber-800">It remains linked to its SolenOS appointment until you review that appointment.</p>}
                    </div>
                  ) : <>
                  <p className="mt-2 text-xs text-slate-500">SolenOS suggestion: {EVENT_CATEGORIES.find(([key]) => key === suggested)?.[1] || "Not sure"} · {event.confidence} confidence</p>
                  {event.classification_evidence.length > 0 && <p className="mt-1 text-xs text-slate-500">Suggested from: {Array.from(new Set(event.classification_evidence.map(item => item.field).filter(Boolean))).join(", ")}. Please check the event details before confirming.</p>}
                  {confirmed ? (
                    <div className="mt-2">
                      <p className="text-xs font-medium text-emerald-700">You confirmed: {EVENT_CATEGORIES.find(([key]) => key === event.caregiver_confirmed_category)?.[1] || "Event understanding saved"}</p>
                      {event.caregiver_note && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">Your note: {event.caregiver_note}</p>}
                      {event.appointment_id ? (
                        <p className="mt-2 text-xs text-slate-600">Linked to: {appointments.find(item => item.id === event.appointment_id)?.title || "An existing SolenOS appointment"}</p>
                      ) : event.caregiver_confirmed_category && !["personal", "unknown"].includes(event.caregiver_confirmed_category) ? (
                        <div className="mt-3 rounded-lg bg-slate-50 p-3">
                          <p className="text-xs text-slate-600">This is confirmed as a care-related calendar event. You can connect it to an existing appointment or add it as a new appointment.</p>
                          <label className="mt-2 block text-xs font-medium text-slate-600">
                            Link to an existing care appointment
                            <select value={appointmentDrafts[event.id] || ""} onChange={e => setAppointmentDrafts(current => ({ ...current, [event.id]: e.target.value }))} disabled={working || appointments.length === 0} className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900">
                              <option value="">Choose an appointment</option>
                              {appointments.map(item => <option key={item.id} value={item.id}>{item.title}{item.scheduled_at ? ` · ${new Date(item.scheduled_at).toLocaleDateString()}` : ""}</option>)}
                            </select>
                          </label>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button type="button" disabled={working || !appointmentDrafts[event.id]} onClick={() => void linkEventToAppointment(event)} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 disabled:opacity-50">Link existing appointment</button>
                            <button type="button" disabled={working || !event.start_at} onClick={() => void createAppointmentFromEvent(event)} className="rounded-md bg-emerald-700 px-3 py-2 text-xs font-medium text-white disabled:opacity-50">Add as new appointment</button>
                          </div>
                          {!event.start_at && <p className="mt-2 text-xs text-slate-500">This event has no specific start time, so SolenOS will not create an appointment with an invented time. You can add it manually in Appointments.</p>}
                          <p className="mt-2 text-xs text-slate-500">Linking an existing appointment does not change care facts. Adding a new appointment copies the displayed title, date/time and location into this person's care appointment list, where caregivers authorized for the care record can see it. Your separate approval is required; no clinical history is added.</p>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="mt-3 rounded-lg bg-slate-50 p-3">
                      <p className="text-sm text-slate-700">Does this describe a care-related activity?</p>
                      <label className="mt-2 block text-xs font-medium text-slate-600">
                        Choose the event type
                        <select value={chosen} onChange={e => setEventCategoryDrafts(current => ({ ...current, [event.id]: e.target.value }))} disabled={working} className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900">
                          {EVENT_CATEGORIES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                        </select>
                      </label>
                      <label className="mt-3 block text-xs font-medium text-slate-600">
                        Optional note to explain what this event means
                        <textarea value={eventNotes[event.id] ?? event.caregiver_note ?? ""} onChange={e => setEventNotes(current => ({ ...current, [event.id]: e.target.value.slice(0, 1000) }))} rows={2} maxLength={1000} disabled={working} placeholder="For example: This is my mother's neurology follow-up." className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900" />
                      </label>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" disabled={working || chosen === "unknown"} onClick={() => void confirmEventCategory(event, chosen === suggested ? "confirm" : "correct")} className="rounded-md bg-emerald-700 px-3 py-2 text-xs font-medium text-white disabled:opacity-50">Confirm event type</button>
                        <button type="button" disabled={working} onClick={() => void confirmEventCategory(event, "not_care_related")} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 disabled:opacity-50">Not about care</button>
                      </div>
                    </div>
                  )}
                  </>}
                  <p className="mt-2 text-xs text-slate-500">Source: Google Calendar · External and not independently verified</p>
                </article>
              );
            })}
            {events.length === 0 && <p className="py-3 text-sm text-slate-500">{working ? "Checking Google Calendar…" : "No events were returned by the last successful sync."}</p>}
          </div>
        </section>
      )}
      <p className="mt-5 text-xs leading-5 text-slate-500">
        SolenOS can see events on the calendars you choose to connect, but it cannot change them. You choose each calendar separately. Your approval lasts 90 days; you can renew it if you want to keep sharing. Calendar details and changes are stored securely with this care workspace. Confirming an event type records your understanding; it does not add a confirmed fact to the care record. You can disconnect a calendar at any time to stop sharing it.
      </p>
    </main>
  );
}
