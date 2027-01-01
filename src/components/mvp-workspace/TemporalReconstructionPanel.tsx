"use client";

import { useState, type FormEvent } from "react";
import { ensureAnonymousSession, getJSON } from "@/api/client";
import { Button } from "@/components/ui/Button";
import { caregiverSafeAssistantText, caregiverSafeGeneratedText } from "@/lib/caregiver-language";

type ReconstructedEvent = {
  id: string;
  title: string;
  description?: string | null;
  status: string;
  event_type: string;
  occurred_at?: string | null;
  unverified_occurred_at?: string | null;
  occurred_at_precision?: string | null;
  occurred_at_timezone?: string | null;
  recorded_at?: string | null;
  time_provenance?: string | null;
  evidence_ids?: string[];
  recorded_by_label?: string | null;
};

type TemporalReconstruction = {
  person_id: string;
  projection_type: string;
  read_only: boolean;
  event_time_cutoff: string;
  record_time_cutoff: string;
  events: ReconstructedEvent[];
  unanchored_events: ReconstructedEvent[];
  historical_state_unavailable: Array<{ id: string; title: string; reason: string }>;
  historical_state_unavailable_count: number;
  historical_state_unavailable_has_more: boolean;
  coverage: {
    event_count_before_limit: number;
    returned_event_count: number;
    has_more: boolean;
    next_offset: number | null;
    unanchored_event_count: number;
    unanchored_returned_count: number;
    unanchored_has_more: boolean;
    next_unanchored_offset: number | null;
    events_occurred_by_event_cutoff_but_recorded_later: number;
    candidate_scan_truncated: boolean;
    revision_scan_truncated: boolean;
    late_recorded_scan_truncated: boolean;
    complete_for_all_lcr_sources: boolean;
  };
  notice: string;
};

function displayTime(value?: string | null): string {
  if (!value) return "Time not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Time not recorded"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function displayEventTime(
  value?: string | null,
  precision?: string | null,
  timezone?: string | null,
): string {
  if (!value) return "Event time not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Event time not recorded";
  if (precision === "date") {
    try {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeZone: timezone || undefined,
      }).format(date);
    } catch {
      return value.slice(0, 10);
    }
  }
  try {
    const formatted = new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: timezone || undefined,
    }).format(date);
    return precision === "approximate" ? `About ${formatted}` : formatted;
  } catch {
    const formatted = displayTime(value);
    return precision === "approximate" ? `About ${formatted}` : formatted;
  }
}

export default function TemporalReconstructionPanel() {
  const [eventAsOf, setEventAsOf] = useState("");
  const [recordedAsOf, setRecordedAsOf] = useState("");
  const [result, setResult] = useState<TemporalReconstruction | null>(null);
  const [eventOffset, setEventOffset] = useState(0);
  const [unanchoredOffset, setUnanchoredOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const reconstruct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!eventAsOf || !recordedAsOf) {
      setError("Choose both the event-time cutoff and the record-time cutoff.");
      return;
    }
    const eventDate = new Date(eventAsOf);
    const recordedDate = new Date(recordedAsOf);
    if (Number.isNaN(eventDate.getTime()) || Number.isNaN(recordedDate.getTime())) {
      setError("Both dates must be valid.");
      return;
    }
    setLoading(true);
    setError("");
    setResult(null);
    setEventOffset(0);
    setUnanchoredOffset(0);
    try {
      const session = await ensureAnonymousSession();
      const personId = session.person?.id;
      if (!personId) throw new Error("The active care record could not be confirmed.");
      const params = new URLSearchParams({
        event_as_of: eventDate.toISOString(),
        recorded_as_of: recordedDate.toISOString(),
        limit: "200",
        offset: "0",
        unanchored_offset: "0",
      });
      const response = await getJSON(
        `/care-continuity/temporal-reconstruction?${params.toString()}`,
      ) as TemporalReconstruction;
      if (
        response.person_id !== personId
        || response.projection_type !== "dual_time_event_history"
        || response.read_only !== true
        || !Array.isArray(response.events)
        || !Array.isArray(response.unanchored_events)
      ) {
        throw new Error("The historical reconstruction did not match the active care record.");
      }
      setResult(response);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The historical reconstruction could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  const loadNextPage = async () => {
    if (!result || loading) return;
    const nextEventOffset = result.coverage.next_offset;
    const nextUnanchoredOffset = result.coverage.next_unanchored_offset;
    const appendEvents = nextEventOffset !== null;
    const appendUnanchored = nextUnanchoredOffset !== null;
    if (!appendEvents && !appendUnanchored) return;
    const requestedEventOffset = nextEventOffset ?? eventOffset;
    const requestedUnanchoredOffset = nextUnanchoredOffset ?? unanchoredOffset;
    setLoading(true);
    setError("");
    try {
      const session = await ensureAnonymousSession();
      const personId = session.person?.id;
      if (!personId) throw new Error("The active care record could not be confirmed.");
      const params = new URLSearchParams({
        event_as_of: result.event_time_cutoff,
        recorded_as_of: result.record_time_cutoff,
        limit: "200",
        offset: String(requestedEventOffset),
        unanchored_offset: String(requestedUnanchoredOffset),
      });
      const response = await getJSON(
        `/care-continuity/temporal-reconstruction?${params.toString()}`,
      ) as TemporalReconstruction;
      if (
        response.person_id !== personId
        || response.projection_type !== "dual_time_event_history"
        || response.read_only !== true
        || !Array.isArray(response.events)
        || !Array.isArray(response.unanchored_events)
      ) {
        throw new Error("The historical reconstruction did not match the active care record.");
      }
      setResult((current) => current ? {
        ...response,
        events: appendEvents ? [...current.events, ...response.events] : current.events,
        unanchored_events: appendUnanchored
          ? [...current.unanchored_events, ...response.unanchored_events]
          : current.unanchored_events,
        historical_state_unavailable: current.historical_state_unavailable,
        historical_state_unavailable_count: response.historical_state_unavailable_count,
        historical_state_unavailable_has_more: response.historical_state_unavailable_has_more,
      } : response);
      setEventOffset(requestedEventOffset);
      setUnanchoredOffset(requestedUnanchoredOffset);
    } catch {
      setError("The next historical page could not be loaded. Retry without changing the selected cutoffs.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <details className="timeline-temporal-reconstruction">
      <summary>Reconstruct past care-event history</summary>
      <p>Set two separate cutoffs. Event time asks when care happened; record time asks what had already been entered into SolenOS. Events added later are kept out of the earlier record view.</p>
      <p>Narrow the time window to inspect a smaller period when the history is too large or only partial results are available.</p>
      <p>The selected times use your device's local timezone. SolenOS keeps the exact time you selected when comparing past records.</p>
      <p>This view shows care events only. It does not show every medication, appointment, saved detail or decision.</p>
      <form onSubmit={(event) => void reconstruct(event)}>
        <div className="timeline-temporal-reconstruction__fields">
          <label>
            Events that had happened by
            <input type="datetime-local" value={eventAsOf} onChange={(event) => { setEventAsOf(event.target.value); setResult(null); setError(""); }} required />
          </label>
          <label>
            Information recorded by
            <input type="datetime-local" value={recordedAsOf} onChange={(event) => { setRecordedAsOf(event.target.value); setResult(null); setError(""); }} required />
          </label>
        </div>
        <Button type="submit" variant="secondary" disabled={loading || !eventAsOf || !recordedAsOf}>
          {loading ? "Reconstructing…" : "Reconstruct history"}
        </Button>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && (
        <section aria-live="polite">
          <p>
            Showing {result.events.length} event(s) that happened by {displayTime(result.event_time_cutoff)}
            {" "}and were already recorded by {displayTime(result.record_time_cutoff)}.
          </p>
          {result.events.length ? (
            <ul className="timeline-events">
              {result.events.map((item) => (
                <li key={item.id}>
                  <strong>{caregiverSafeAssistantText(item.title) || "Care event"}</strong>
                  {item.description && <p>{caregiverSafeGeneratedText(item.description) || "No readable description was saved."}</p>}
                  <small>Happened: {displayEventTime(item.occurred_at, item.occurred_at_precision, item.occurred_at_timezone)} · Recorded: {displayTime(item.recorded_at)}</small>
                  <small>Recorded by: {caregiverSafeAssistantText(item.recorded_by_label) || "Caregiver not identified"}</small>
                  {item.occurred_at_precision && <small>Time precision: {caregiverSafeAssistantText(item.occurred_at_precision) || "Not established"}</small>}
                  {item.time_provenance && <small>Event-time source: {caregiverSafeAssistantText(item.time_provenance) || "Not established"}</small>}
                  {item.evidence_ids?.length ? <small>Linked evidence records: {item.evidence_ids.length}</small> : <small>No linked evidence IDs were recorded.</small>}
                </li>
              ))}
            </ul>
          ) : (
            <p>No event with a known event time was found within both cutoffs.</p>
          )}
          {result.coverage.events_occurred_by_event_cutoff_but_recorded_later > 0 && (
            <p role="status">
              {result.coverage.events_occurred_by_event_cutoff_but_recorded_later} event(s) occurred before the event cutoff but were entered after the record cutoff. They were excluded to prevent hindsight from changing the historical view.
            </p>
          )}
          {result.unanchored_events.length > 0 && (
            <div>
              <h4>Recorded events with no event time</h4>
              <p>These were already saved by the record cutoff, but their event time is unknown. They are not placed into the event chronology.</p>
              <ul className="timeline-events">
                {result.unanchored_events.map((item) => (
                  <li key={item.id}>
                    <strong>{caregiverSafeAssistantText(item.title) || "Care event"}</strong>
                    <small>Recorded: {displayTime(item.recorded_at)}</small>
                    <small>Recorded by: {caregiverSafeAssistantText(item.recorded_by_label) || "Caregiver not identified"}</small>
                    {item.evidence_ids?.length ? <small>Linked evidence records: {item.evidence_ids.length}</small> : <small>No linked evidence IDs were recorded.</small>}
                    {item.unverified_occurred_at && (
                      <small>Stored event timestamp not used for chronology because its precision is unverified: {displayTime(item.unverified_occurred_at)}</small>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {(result.coverage.has_more || result.coverage.unanchored_has_more) && (
            <div>
              <p role="status">More matching records exist beyond this returned page.</p>
              <Button type="button" variant="secondary" disabled={loading} onClick={() => void loadNextPage()}>
                {loading ? "Loading…" : "Load next history page"}
              </Button>
            </div>
          )}
          {result.historical_state_unavailable_count > 0 && (
            <section aria-label="Historical state unavailable">
              <h4>Past state could not be reconstructed</h4>
              <p>{result.historical_state_unavailable_count} event(s) were not placed into the historical timeline because their state at the selected record cutoff could not be verified from saved revisions.</p>
              <ul className="timeline-events">
                {result.historical_state_unavailable.map((item) => (
                  <li key={item.id}>
                    <strong>{caregiverSafeAssistantText(item.title) || "Care event"}</strong>
                    <p>{caregiverSafeGeneratedText(item.reason) || "Historical state unavailable."}</p>
                  </li>
                ))}
              </ul>
              {result.historical_state_unavailable_has_more && (
                <p role="status">Additional records with unavailable historical state exist beyond this list.</p>
              )}
            </section>
          )}
          {(result.coverage.candidate_scan_truncated || result.coverage.revision_scan_truncated || result.coverage.late_recorded_scan_truncated) && (
            <p role="status">The underlying event or revision scan reached its safety limit. This result is partial and cannot establish that no other matching events exist or reconstruct every historical state.</p>
          )}
          <p className="timeline-event-provenance-note">{caregiverSafeGeneratedText(result.notice) || "This is a bounded event-history view, not a complete reconstruction of every care record."}</p>
        </section>
      )}
    </details>
  );
}
