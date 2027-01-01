"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Check, Clock3, Plus, X } from "lucide-react";
import { ensureAnonymousSession, getJSON, patchJSON, postJSON } from "@/api/client";
import { Button } from "@/components/ui/Button";
import { RecordState } from "@/components/ui/RecordState";
import { FeatureIntroduction } from "@/components/ui/FeatureIntroduction";
import { ContextualHelp } from "@/components/ui/ContextualHelp";
import { caregiverSourceText } from "@/lib/caregiver-language";

type ReminderStatus = "open" | "completed" | "cancelled";

type CaregiverMember = { caregiver_id: string; name: string; role: string; can_complete_assigned_reminders: boolean };

type CareReminderAssignmentEvent = {
  actor_caregiver_id: string;
  previous_assignee_caregiver_id: string | null;
  assigned_to_caregiver_id: string;
  occurred_at: string;
};

type CareReminderLifecycleEvent = {
  action: string;
  actor_caregiver_id: string;
  occurred_at: string;
  details: { new_due_at?: string | null; previous_due_at?: string | null };
};

type CareReminder = {
  id: string;
  person_id: string;
  created_by_caregiver_id: string;
  assigned_to_caregiver_id: string | null;
  version: number;
  assignment_history: CareReminderAssignmentEvent[];
  lifecycle_history: CareReminderLifecycleEvent[];
  title: string;
  note: string | null;
  due_at: string;
  status: ReminderStatus;
  snoozed_at?: string | null;
  snoozed_by_caregiver_id?: string | null;
  snooze_count?: number;
  completed_at: string | null;
  completed_by_caregiver_id: string | null;
  completion_note: string | null;
  cancelled_at: string | null;
  cancelled_by_caregiver_id: string | null;
  created_at: string;
  delivery_mode: "in_app_notification_feed";
  notification_delivery_status: "not_created" | "in_app_notification_created";
};

function localDateTimeValue(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Time unavailable";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function reminderLabel(reminder: CareReminder): string {
  if (reminder.status === "completed") return "Completed";
  if (reminder.status === "cancelled") return "Cancelled";
  if (reminder.status !== "open") return "Status not available";
  return new Date(reminder.due_at).getTime() < Date.now() ? "Overdue" : "Upcoming";
}

export default function CareRemindersPage() {
  const [personId, setPersonId] = useState("");
  const [reminders, setReminders] = useState<CareReminder[]>([]);
  const [assignableMembers, setAssignableMembers] = useState<CaregiverMember[]>([]);
  const [assignableMembersLoadState, setAssignableMembersLoadState] = useState<"loading" | "available" | "unavailable">("loading");
  const [assignedTo, setAssignedTo] = useState("");
  const [snoozeSupported, setSnoozeSupported] = useState(false);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [dueAt, setDueAt] = useState(() => localDateTimeValue(new Date(Date.now() + 24 * 60 * 60 * 1000)));
  const [filter, setFilter] = useState<"open" | "completed" | "cancelled" | "all">("open");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const hasLoadedRef = useRef(false);
  const requestSequenceRef = useRef(0);
  const scopeSequenceRef = useRef(0);
  const personIdRef = useRef<string | null>(null);
  const caregiverIdRef = useRef<string | null>(null);
  const getPersonId = () => personIdRef.current;
  const getCaregiverId = () => caregiverIdRef.current;
  const isCurrentScope = (expectedPersonId: string, expectedCaregiverId: string | null, expectedScopeSequence: number) =>
    expectedScopeSequence === scopeSequenceRef.current
    && expectedPersonId === getPersonId()
    && expectedCaregiverId === getCaregiverId();

  const refresh = useCallback(async (knownPersonId?: string) => {
    const requestSequence = ++requestSequenceRef.current;
    const scopeSequence = scopeSequenceRef.current;
    const isCurrentRequest = () =>
      requestSequence === requestSequenceRef.current
      && scopeSequence === scopeSequenceRef.current;
    const session = await ensureAnonymousSession();
    const sessionPersonId = session.person?.id;
    const sessionCaregiverId = session.caregiver?.id ?? null;
    const id = knownPersonId || sessionPersonId;
    if (!sessionPersonId || !sessionCaregiverId) throw new Error("A valid SolenOS care session is required to load reminders.");
    if (id !== sessionPersonId || !isCurrentRequest()) return;
    if (personIdRef.current && personIdRef.current !== sessionPersonId) return;
    if (caregiverIdRef.current && caregiverIdRef.current !== sessionCaregiverId) return;
    personIdRef.current = sessionPersonId;
    caregiverIdRef.current = sessionCaregiverId;
    setPersonId(id);
    setAssignableMembersLoadState("loading");
    const membersPromise = getJSON("/caregiver-access/assignable-members")
      .then((value) => ({ ok: true as const, value }))
      .catch(() => ({ ok: false as const, value: null }));
    const [data, membersResult] = await Promise.all([
      getJSON("/reminders/" + encodeURIComponent(id)),
      membersPromise,
    ]);
    if (!isCurrentRequest() || id !== getPersonId() || sessionCaregiverId !== getCaregiverId()) return;
    if (!Array.isArray(data)) throw new Error("The reminders response was not a list.");
    const items = data as CareReminder[];
    setReminders(items);
    const membersAvailable = membersResult.ok && Array.isArray(membersResult.value);
    const memberRows = membersAvailable ? membersResult.value as CaregiverMember[] : [];
    setAssignableMembers(memberRows);
    setAssignableMembersLoadState(membersAvailable ? "available" : "unavailable");
    const eligibleRows = memberRows.filter((member) => member.can_complete_assigned_reminders);
    setAssignedTo((current) => eligibleRows.some((member) => member.caregiver_id === current) ? current : "");
    hasLoadedRef.current = true;
    setSnoozeSupported(items.length > 0 && items.every((item) => typeof item.snooze_count === "number"));
  }, []);

  useEffect(() => {
    let active = true;
    const loadCurrentScope = () => {
      const expectedScopeSequence = scopeSequenceRef.current;
      const expectedRequestSequence = requestSequenceRef.current + 1;
      setLoading(true);
      void refresh()
        .catch(() => {
          if (active && expectedScopeSequence === scopeSequenceRef.current && expectedRequestSequence === requestSequenceRef.current) {
            setError("We couldn’t load your reminders. Check your connection and try again.");
          }
        })
        .finally(() => {
          if (active && expectedScopeSequence === scopeSequenceRef.current && expectedRequestSequence === requestSequenceRef.current) {
            setLoading(false);
          }
        });
    };
    const refreshForSessionChange = () => {
      scopeSequenceRef.current += 1;
      requestSequenceRef.current += 1;
      hasLoadedRef.current = false;
      personIdRef.current = null;
      caregiverIdRef.current = null;
      setPersonId("");
      setReminders([]);
      setAssignableMembers([]);
      setAssignableMembersLoadState("loading");
      setAssignedTo("");
      setSnoozeSupported(false);
      setTitle("");
      setNote("");
      setDueAt(localDateTimeValue(new Date(Date.now() + 24 * 60 * 60 * 1000)));
      setFilter("open");
      setSaving(false);
      setBusyId("");
      setError("");
      setNotice("");
      setLoading(true);
      loadCurrentScope();
    };
    window.addEventListener("personIdChanged", refreshForSessionChange);
    loadCurrentScope();
    return () => {
      active = false;
      window.removeEventListener("personIdChanged", refreshForSessionChange);
      scopeSequenceRef.current += 1;
      requestSequenceRef.current += 1;
    };
  }, [refresh]);

  const reminderAssignableMembers = useMemo(
    () => assignableMembers.filter((member) => member.can_complete_assigned_reminders),
    [assignableMembers],
  );

  const visibleReminders = useMemo(() => {
    const items = filter === "all" ? reminders : reminders.filter((item) => item.status === filter);
    return [...items].sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime());
  }, [filter, reminders]);

  async function createReminder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!personId || !title.trim() || !dueAt) return;
    const requestPersonId = personId;
    const requestCaregiverId = getCaregiverId();
    const requestScopeSequence = scopeSequenceRef.current;
    if (!requestCaregiverId || !isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const saved = await postJSON("/reminders", {
        person_id: requestPersonId,
        title: title.trim(),
        note: note.trim() || null,
        due_at: new Date(dueAt).toISOString(),
        assigned_to_caregiver_id: assignedTo || undefined,
      }) as { assigned_to_caregiver_id?: string | null; pending_assignment_transfer_id?: string | null };
      if (!isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) return;
      setTitle("");
      setNote("");
      setAssignedTo("");
      setNotice(
        saved.pending_assignment_transfer_id
          ? "Reminder saved without an owner. The selected caregiver has been asked to accept; ownership will change only after acceptance."
          : saved.assigned_to_caregiver_id
            ? "Reminder saved with an explicitly selected owner."
            : "Reminder saved as unassigned. No caregiver is treated as responsible until someone explicitly accepts ownership.",
      );
      try {
        await refresh(requestPersonId);
      } catch {
        if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) {
          setNotice("The reminder was saved, but the list could not be refreshed. Refresh the list before trying to add it again.");
        }
      }
    } catch {
      if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) {
        setError("We couldn’t save this reminder. Your other care information is unchanged. Please try again.");
      }
    } finally {
      if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) setSaving(false);
    }
  }

  async function reassignReminder(reminder: CareReminder, caregiverId: string) {
    if (!caregiverId || caregiverId === reminder.assigned_to_caregiver_id || !personId) return;
    const requestPersonId = personId;
    const requestCaregiverId = getCaregiverId();
    const requestScopeSequence = scopeSequenceRef.current;
    if (!requestCaregiverId || !isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) return;
    setBusyId(reminder.id);
    setError("");
    setNotice("");
    try {
      const assignment = await patchJSON(`/reminders/${encodeURIComponent(reminder.id)}/assignment`, {
        assigned_to_caregiver_id: caregiverId,
        expected_version: reminder.version,
      }) as { pending_assignment_transfer_id?: string | null; assigned_to_caregiver_id?: string | null };
      if (!isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) return;
      setNotice(
        assignment.pending_assignment_transfer_id
          ? "Assignment request sent. The current owner remains responsible until the receiving caregiver accepts."
          : "You explicitly accepted ownership of this reminder.",
      );
      try {
        await refresh(requestPersonId);
      } catch {
        if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) {
          setNotice("Reminder responsibility was updated, but the list could not refresh. Refresh before making another change.");
        }
      }
    } catch {
      if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) {
        setError("We couldn’t change who is responsible. Refresh the reminders and try again.");
        await refresh(requestPersonId).catch(() => undefined);
      }
    } finally {
      if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) setBusyId("");
    }
  }

  async function completeReminder(reminder: CareReminder) {
    if (!personId) return;
    const requestPersonId = personId;
    const requestCaregiverId = getCaregiverId();
    const requestScopeSequence = scopeSequenceRef.current;
    if (!requestCaregiverId || !isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) return;
    setBusyId(reminder.id);
    setError("");
    setNotice("");
    try {
      await patchJSON(`/reminders/${encodeURIComponent(reminder.id)}/complete`, {});
      if (!isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) return;
      setNotice("Reminder marked complete.");
      try {
        await refresh(requestPersonId);
      } catch {
        if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) {
          setNotice("Reminder marked complete, but the list could not refresh. Refresh before changing it again.");
        }
      }
    } catch {
      if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) setError("We couldn’t update this reminder. Please try again.");
    } finally {
      if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) setBusyId("");
    }
  }

  async function snoozeReminder(reminder: CareReminder) {
    if (!personId) return;
    const requestPersonId = personId;
    const requestCaregiverId = getCaregiverId();
    const requestScopeSequence = scopeSequenceRef.current;
    if (!requestCaregiverId || !isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) return;
    setBusyId(reminder.id);
    setError("");
    setNotice("");
    try {
      const snoozeUntil = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      await patchJSON(`/reminders/${encodeURIComponent(reminder.id)}/snooze`, {
        snooze_until: snoozeUntil,
      });
      if (!isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) return;
      setNotice("Reminder moved one hour later. It remains open and will not be marked complete.");
      try {
        await refresh(requestPersonId);
      } catch {
        if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) {
          setNotice("Reminder moved one hour later, but the list could not refresh. It remains open. Refresh before changing it again.");
        }
      }
    } catch {
      if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) setError("We couldn’t snooze this reminder. Please try again.");
    } finally {
      if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) setBusyId("");
    }
  }

  async function cancelReminder(reminder: CareReminder) {
    if (!personId) return;
    const requestPersonId = personId;
    const requestCaregiverId = getCaregiverId();
    const requestScopeSequence = scopeSequenceRef.current;
    if (!requestCaregiverId || !isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) return;
    setBusyId(reminder.id);
    setError("");
    setNotice("");
    try {
      await patchJSON(`/reminders/${encodeURIComponent(reminder.id)}/cancel`, {});
      if (!isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) return;
      setNotice("Reminder cancelled. The record keeps its status and attribution.");
      try {
        await refresh(requestPersonId);
      } catch {
        if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) {
          setNotice("Reminder cancelled, but the list could not refresh. Refresh before changing it again.");
        }
      }
    } catch {
      if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) setError("We couldn’t cancel this reminder. Please try again.");
    } finally {
      if (isCurrentScope(requestPersonId, requestCaregiverId, requestScopeSequence)) setBusyId("");
    }
  }

  return (
    <div className="mobile-screen care-reminders-page">
      <div className="care-reminders-header">
        <Link href="/workspace/care-continuity" className="care-reminders-back">
          <ArrowLeft size={18} aria-hidden /> Back to Care information
        </Link>
        <p className="care-reminders-eyebrow"><Clock3 size={15} aria-hidden /> REMINDERS</p>
      </div>
      <FeatureIntroduction
        title="Reminders"
        purpose="Keep track of important care tasks and when they need attention."
        actionLabel="Add a reminder"
        actionHref="#care-reminder-form"
        help={<p>Include what needs attention, why it matters, when it is due and who is responsible if assigned. A saved reminder appears here; it does not mean an email or phone notification was delivered.</p>}
      />

      <form id="care-reminder-form" tabIndex={-1} aria-busy={saving} className="care-reminder-form" onSubmit={createReminder}>
        <h2><Plus size={18} aria-hidden /> Add a reminder</h2>
        <label>
          <span>What needs following up?</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={180}
            required
            placeholder="e.g. Review the appointment questions"
          />
        </label>
        <label>
          <span>Due date and time</span>
          <input
            type="datetime-local"
            value={dueAt}
            min={localDateTimeValue(new Date())}
            onChange={(event) => setDueAt(event.target.value)}
            required
          />
        </label>
        <label>
          <span>Who is responsible?</span>
          <select value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)} disabled={assignableMembersLoadState === "loading" || assignableMembersLoadState === "unavailable"}>
            <option value="">Leave unassigned — no owner until accepted</option>
            {reminderAssignableMembers.map((member) => (
              <option key={member.caregiver_id} value={member.caregiver_id}>{caregiverSourceText(member.name) || "Caregiver"}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Why does this matter? (optional)</span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            maxLength={2000}
            placeholder="What should be checked or clarified?"
          />
        </label>
        <ContextualHelp label="What should I write here?">
          <p>Add the reason for the reminder or what needs checking. This note stays with the reminder so another authorised caregiver can understand its context.</p>
        </ContextualHelp>
        {assignableMembersLoadState === "unavailable" ? <p role="status">Caregiver access could not be checked. You can still save this reminder as unassigned; refresh the roster before proposing an owner.</p> : assignableMembersLoadState === "available" && reminderAssignableMembers.length === 0 ? <p role="status">No active caregiver currently has permission to take responsibility. You can still save this reminder as unassigned.</p> : null}
        <Button type="submit" variant="primary" disabled={saving || !title.trim() || !dueAt}>
          {saving ? "Saving…" : "Save reminder"}
        </Button>
        {saving ? <RecordState kind="saving" title="Saving reminder" description="SolenOS is saving this reminder. Wait for confirmation before trying again." /> : null}
      </form>

      {error ? <div role="alert" aria-live="assertive"><RecordState kind="error" description={error} onAction={() => {
        const requestPersonId = personId;
        const requestCaregiverId = getCaregiverId();
        const requestScopeSequence = scopeSequenceRef.current;
        const expectedRequestSequence = requestSequenceRef.current + 1;
        const isCurrentRetry = () =>
          requestScopeSequence === scopeSequenceRef.current
          && (requestPersonId || null) === getPersonId()
          && requestCaregiverId === getCaregiverId();
        setError("");
        if (!hasLoadedRef.current) setLoading(true);
        void refresh(requestPersonId || undefined)
          .catch(() => {
            if (isCurrentRetry() && expectedRequestSequence === requestSequenceRef.current) {
              setError("We couldn’t load your reminders. Check your connection and try again.");
            }
          })
          .finally(() => {
            if (isCurrentRetry() && expectedRequestSequence === requestSequenceRef.current) {
              setLoading(false);
            }
          });
      }} /></div> : null}
      {notice ? <RecordState kind="success" title="Reminder change saved" description={notice} /> : null}

      <section className="care-reminders-list" aria-labelledby="care-reminders-list-title">
        <ContextualHelp label="What happens when I snooze a reminder?"><p>Snoozing moves the due time one hour later. The reminder stays open; it is not marked complete. SolenOS shows in-app reminders here. Email alerts are not sent.</p></ContextualHelp>
        <div className="care-reminders-list-head">
          <div>
            <h2 id="care-reminders-list-title">Saved reminders</h2>
            <p>{reminders.length} saved {reminders.length === 1 ? "reminder" : "reminders"}</p>
          </div>
          <label className="care-reminders-filter">
            <span>Show</span>
            <select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
              <option value="open">Open</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
              <option value="all">All</option>
            </select>
          </label>
        </div>

        {loading && !hasLoadedRef.current ? (
          <RecordState kind="loading" title="Loading saved reminders" />
        ) : error && reminders.length === 0 ? null : visibleReminders.length === 0 ? (
          <RecordState
            kind={reminders.length === 0 ? "first-empty" : "no-results"}
            title={reminders.length === 0 ? "No reminders scheduled" : `No ${filter} reminders`}
            description={reminders.length === 0 ? "Reminders you add will appear here." : "Change the filter to see other saved reminders."}
            onAction={reminders.length > 0 ? () => setFilter("all") : undefined}
          />
        ) : (
          <ul className="care-reminders-items">
            {visibleReminders.map((reminder) => {
              const label = reminderLabel(reminder);
              return (
                <li key={reminder.id} className={`care-reminder-item care-reminder-${reminder.status}`}>
                  <div className="care-reminder-item-top">
                    <span className={`care-reminder-status care-reminder-status-${label.toLowerCase()}`}>{label}</span>
                    <time dateTime={reminder.due_at}>{formatDateTime(reminder.due_at)}</time>
                  </div>
                  <h3>{caregiverSourceText(reminder.title) || "Care reminder"}</h3>
                  {reminder.note ? <p>{caregiverSourceText(reminder.note) || "No further note was recorded."}</p> : null}
                  {reminder.status === "completed" && reminder.completed_at ? (
                    <p className="care-reminder-footnote">
                      Completed {formatDateTime(reminder.completed_at)}
                      {reminder.completion_note ? ` · ${caregiverSourceText(reminder.completion_note) || "No completion note was recorded"}` : ""}
                    </p>
                  ) : null}
                  {reminder.status === "cancelled" && reminder.cancelled_at ? (
                    <p className="care-reminder-footnote">Cancelled {formatDateTime(reminder.cancelled_at)}</p>
                  ) : null}
                  {reminder.status === "open" ? (
                    <div className="care-reminder-actions">
                      <Button variant="primary" disabled={busyId === reminder.id} onClick={() => void completeReminder(reminder)}>
                        <Check size={16} aria-hidden /> Mark complete
                      </Button>
                      {snoozeSupported && <Button variant="secondary" disabled={busyId === reminder.id} onClick={() => void snoozeReminder(reminder)}>
                        <Clock3 size={16} aria-hidden /> Snooze 1 hour
                      </Button>}
                      <Button variant="secondary" disabled={busyId === reminder.id} onClick={() => void cancelReminder(reminder)}>
                        <X size={16} aria-hidden /> Cancel
                      </Button>
                    </div>
                  ) : null}
                  <label className="care-reminder-footnote">
                    <span>Responsible caregiver</span>
                    <select
                      aria-label={`Responsible caregiver for ${caregiverSourceText(reminder.title) || "Care reminder"}`}
                      value={reminder.assigned_to_caregiver_id || ""}
                      disabled={reminder.status !== "open" || busyId === reminder.id || reminderAssignableMembers.length === 0}
                      onChange={(event) => void reassignReminder(reminder, event.target.value)}
                    >
                      {!reminder.assigned_to_caregiver_id ? <option value="" disabled>Not assigned</option> : null}
                      {reminderAssignableMembers.map((member) => (
                        <option key={member.caregiver_id} value={member.caregiver_id}>{member.name}</option>
                      ))}
                    </select>
                  </label>
                  {(reminder.assignment_history?.length > 1 || reminder.lifecycle_history?.length > 0) && (
                    <details className="care-reminder-footnote">
                      <summary>Reminder history</summary>
                      <ol>
                        {reminder.assignment_history.map((entry, index) => (
                          <li key={`assignment-${entry.occurred_at}-${index}`}>
                            {assignableMembers.find((member) => member.caregiver_id === entry.assigned_to_caregiver_id)?.name || "Caregiver"} assigned by {assignableMembers.find((member) => member.caregiver_id === entry.actor_caregiver_id)?.name || "a caregiver"} · {formatDateTime(entry.occurred_at)}
                          </li>
                        ))}
                        {reminder.lifecycle_history.map((entry, index) => (
                          <li key={`lifecycle-${entry.occurred_at}-${index}`}>
                            {entry.action.endsWith(".completed") ? "Completed" : entry.action.endsWith(".cancelled") ? "Cancelled" : "Snoozed"} by {assignableMembers.find((member) => member.caregiver_id === entry.actor_caregiver_id)?.name || "a caregiver"} · {formatDateTime(entry.occurred_at)}
                            {entry.details.new_due_at ? ` · New due date: ${formatDateTime(entry.details.new_due_at)}` : ""}
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                  <p className="care-reminder-footnote">Saved in this care record</p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
