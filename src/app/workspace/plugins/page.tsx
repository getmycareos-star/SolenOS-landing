"use client";

import { useCallback, useEffect, useState } from "react";
import { ensureAnonymousSession, getJSON, postJSON, deleteJSON } from "@/api/client";

type Plugin = { id: string; name: string; description: string; status: string; access_mode: string; connected_at?: string | null; last_sync_at?: string | null };
type Calendar = { id: string; name: string; primary: boolean; access_role: string };
type Permission = { id: string; integration: string; capability: string; resource_scope: Record<string, unknown>; expires_at?: string | null; revoked_at?: string | null };
type CalendarEvent = { id: string; summary: string; start: { dateTime?: string; date?: string }; end: { dateTime?: string; date?: string }; location?: string; status: string; updated?: string; source: string; record_status: string };
type Activity = { event_type: string; outcome: string; occurred_at?: string | null };

function eventDate(value: CalendarEvent["start"]): string {
  if (value?.date) return value.date;
  const raw = value?.dateTime;
  if (!raw) return "Time not provided";
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? raw : parsed.toLocaleString();
}

export default function PluginsPage() {
  const [plugin, setPlugin] = useState<Plugin | null>(null);
  const [calendars, setCalendars] = useState<Calendar[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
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
      setPlugin(current);
      if (current?.status === "connected") {
        const [calendarResult, permissionResult] = await Promise.all([
          getJSON("/plugins/google/calendars") as Promise<{ calendars?: Calendar[] }>,
          getJSON("/cuaf/permissions") as Promise<{ items?: Permission[] }>,
          getJSON("/plugins/activity") as Promise<{ items?: Activity[] }>,
        ]);
        setCalendars(calendarResult.calendars ?? []);
        setPermissions(permissionResult.items ?? []);
        setActivity(activityResult.items ?? []);
      } else {
        setCalendars([]);
        setPermissions([]);
        setEvents([]);
        setActivity([]);
      }
    } catch {
      setError("We couldn't load connected apps. Check your connection and try again.");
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
    setWorking(true);
    setError("");
    try {
      if (!hasPermission(calendarId)) {
        await postJSON(`/plugins/google/calendars/${encodeURIComponent(calendarId)}/permission`, {});
        const updated = await getJSON("/cuaf/permissions") as { items?: Permission[] };
        setPermissions(updated.items ?? []);
      }
      const result = await getJSON(`/plugins/google/events?calendar_id=${encodeURIComponent(calendarId)}`) as { events?: CalendarEvent[] };
      setEvents(result.events ?? []);
    } catch {
      setError("We couldn't read this calendar. Check its access and try again.");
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
              {plugin?.status === "connected" ? "Connected" : plugin?.status === "reauth_required" ? "Reconnect needed" : "Not connected"}
            </span>
          </div>

          {plugin?.status !== "connected" ? (
            <button type="button" disabled={working} onClick={connect} className="mt-5 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">
              {working ? "Connecting…" : plugin?.status === "reauth_required" ? "Reconnect Google Calendar" : "Connect Google Calendar"}
            </button>
          ) : (
            <>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <p className="text-sm font-medium text-slate-800">Choose a calendar</p>
                <button type="button" disabled={working} onClick={disconnect} className="text-sm font-medium text-rose-700 underline disabled:opacity-50">Disconnect Google Calendar</button>
              </div>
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
                          {allowed ? "View events" : "Approve and view"}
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
          <p className="mt-1 text-xs text-slate-500">A record of connection and permission changes.</p>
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
          <h2 className="font-semibold text-slate-900">Upcoming events</h2>
          <p className="mt-1 text-xs text-slate-500">External calendar information · Not part of the Living Care Record</p>
          <div className="mt-4 divide-y divide-slate-100">
            {events.map((event) => (
              <article key={event.id} className="py-3">
                <h3 className="text-sm font-medium text-slate-900">{event.summary}</h3>
                <p className="mt-1 text-sm text-slate-600">{eventDate(event.start)}</p>
                {event.location && <p className="mt-1 text-xs text-slate-500">{event.location}</p>}
              </article>
            ))}
            {events.length === 0 && <p className="py-3 text-sm text-slate-500">{working ? "Loading events…" : "No upcoming events were found in this date range."}</p>}
          </div>
        </section>
      )}
      <p className="mt-5 text-xs leading-5 text-slate-500">
        SolenOS requests read-only Google Calendar access. Calendar access is approved separately for each calendar and expires after 90 days unless renewed. Disconnecting revokes all calendar permissions.
      </p>
    </main>
  );
}
