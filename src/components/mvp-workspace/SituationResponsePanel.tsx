"use client";

import { useEffect, useState } from "react";
import type { SituationResponse } from "@/lib/situation-entry";
import { ensureAnonymousSession } from "@/api/client";
import { listCideDecisions, type CideDecision } from "@/api/change-intelligence";
import { buildLivingCareRecordResponse } from "@/lib/living-care-record-ux";
import { LivingCareRecordPanel } from "./LivingCareRecordPanel";
import { LcrQwenInterpretation } from "./LcrQwenInterpretation";

type Props = {
  response: SituationResponse;
  rawInput: string;
  entryIntent?: "initial" | "update";
  onContinue?: () => void;
  onAddUpdate?: () => void;
  onRetryProcessing?: () => void;
  careKey?: string | null;
};

type PersistedReceipt = {
  ok?: boolean;
  care_event_id?: string;
  evidence_id?: string;
  events?: Array<{ id?: string }>;
  events_created?: Array<{ id?: string }>;
};

function persistedSourceEventId(response: SituationResponse): string | null {
  const receipt = response as SituationResponse & PersistedReceipt;
  if (receipt.ok !== true) return null;
  const id =
    receipt.care_event_id ||
    receipt.events?.find((event) => Boolean(event.id))?.id ||
    receipt.events_created?.find((event) => Boolean(event.id))?.id;
  return typeof id === "string" && id.trim() ? id.trim() : null;
}


function CideUrgentSafetyNotice({ response }: { response: SituationResponse }) {
  const receipt = response as SituationResponse & {
    ok?: boolean;
    evidence_id?: string;
    care_event_id?: string;
    events?: Array<{ id?: string; evidence_id?: string; evidence_ids?: string[] }>;
    events_created?: Array<{ id?: string; evidence_id?: string; evidence_ids?: string[] }>;
  };
  const eventIds = [
    receipt.care_event_id,
    ...(receipt.events ?? []).map((event) => event.id),
    ...(receipt.events_created ?? []).map((event) => event.id),
  ].filter((value): value is string => typeof value === "string" && Boolean(value.trim()));
  const evidenceIds = [
    receipt.evidence_id,
    ...(receipt.events ?? []).map((event) => event.evidence_id),
    ...(receipt.events ?? []).flatMap((event) => event.evidence_ids ?? []),
    ...(receipt.events_created ?? []).map((event) => event.evidence_id),
    ...(receipt.events_created ?? []).flatMap((event) => event.evidence_ids ?? []),
  ].filter((value): value is string => typeof value === "string" && Boolean(value.trim()));
  const eventKey = [...new Set(eventIds)].sort().join("|");
  const evidenceKey = [...new Set(evidenceIds)].sort().join("|");
  const [decision, setDecision] = useState<CideDecision | null>(null);
  const [screeningUnavailable, setScreeningUnavailable] = useState(false);

  useEffect(() => {
    let active = true;
    setDecision(null);
    setScreeningUnavailable(false);
    if (receipt.ok !== true) {
      return () => { active = false; };
    }
    if (!eventKey && !evidenceKey) {
      setScreeningUnavailable(true);
      return () => { active = false; };
    }
    async function loadUrgentDecision() {
      try {
        const session = await ensureAnonymousSession();
        if (!active) return;
        if (!session.person?.id) {
          setScreeningUnavailable(true);
          return;
        }
        const decisions = await listCideDecisions(session.person.id);
        if (!active) return;
        const matching = decisions.find((item) => {
          if (item.classification !== "immediate_safety_concern") return false;
          const snapshot = item.source_snapshot ?? {};
          const sourceId = typeof snapshot.source_id === "string" ? snapshot.source_id : "";
          const linkedSources = Array.isArray(snapshot.source_ids)
            ? snapshot.source_ids.filter((value): value is string => typeof value === "string")
            : [];
          const linkedEvents = Array.isArray(snapshot.source_event_ids)
            ? snapshot.source_event_ids.filter((value): value is string => typeof value === "string")
            : [];
          const linkedEvidence = Array.isArray(snapshot.evidence_ids)
            ? snapshot.evidence_ids.filter((value): value is string => typeof value === "string")
            : [];
          return eventIds.includes(sourceId)
            || eventIds.some((id) => linkedSources.includes(id) || linkedEvents.includes(id))
            || item.evidence_ids.some((id) => evidenceIds.includes(id))
            || linkedEvidence.some((id) => evidenceIds.includes(id));
        });
        if (matching) setDecision(matching);
      } catch {
        // Failure to load the advisory layer must not change the saved care entry,
        // but the caregiver must not mistake an unavailable check for a clear result.
        if (active) setScreeningUnavailable(true);
      }
    }
    void loadUrgentDecision();
    return () => { active = false; };
  }, [receipt.ok, eventKey, evidenceKey]);

  if (!decision && screeningUnavailable) {
    return (
      <section className="workspace-status-warning" role="status" aria-live="polite" aria-label="Emergency screening unavailable">
        <h3>We could not check this update for urgent warning signs</h3>
        <p>If it describes sudden confusion, new weakness on one side, difficulty breathing, or another immediate danger, contact local emergency services now. Do not wait for SolenOS to finish checking.</p>
      </section>
    );
  }
  if (!decision) return null;
  return (
    <section className="workspace-status-warning" role="alert" aria-live="assertive" aria-label="Immediate safety guidance">
      <h3>Possible emergency warning sign</h3>
      <p>{decision.decision_text || "A saved care update may describe a time-critical safety concern."}</p>
      <p><strong>{decision.recommended_action || "If the person may be in immediate danger, contact local emergency services now."}</strong></p>
      <p>This is safety guidance, not a diagnosis. Do not wait for further AI analysis.</p>
    </section>
  );
}

/**
 * Caregiver-facing surface: Living Care Record only.
 * Active Care Situation grows understanding across related observations.
 *
 * Product truth: buildLivingCareRecordResponse from ACS/composer — never response.final_output.
 * Qwen provides an additional review-only interpretation; it cannot replace or write the LCR.
 * @see docs/17-canonical-architecture/product-truth-path.md
 */
export function SituationResponsePanel({
  response,
  rawInput,
  entryIntent,
  onContinue,
  onAddUpdate,
  careKey = null,
}: Props) {
  if (!response.active_care_situation && !response.active_care_situation_turn) {
    const receipt = response as SituationResponse & {
      ok?: boolean;
      care_event_id?: string;
      evidence_id?: string;
      message?: string;
      events?: Array<{ id?: string; title?: string; description?: string | null; occurred_at?: string }>;
      events_created?: Array<{ id?: string; raw_input?: string }>;
    };
    const persistedEvent =
      receipt.ok === true &&
      Boolean(
        receipt.care_event_id ||
        receipt.evidence_id ||
        receipt.events_created?.some((event) => Boolean(event.id)) ||
        receipt.events?.some((event) => Boolean(event.id)),
      );
    const savedTitle =
      receipt.events?.find((event) => event.id === receipt.care_event_id)?.title ||
      receipt.events_created?.find((event) => event.id === receipt.care_event_id)?.raw_input ||
      rawInput.trim();

    if (persistedEvent) {
      const sourceEventId = persistedSourceEventId(response);
      return (
        <section className="panel panel-output situation-response" aria-label="Care Record" role="status">
          <div className="workspace-panel-inner lcr-side">
            <CideUrgentSafetyNotice response={response} />
            <h3>Your update was saved to your Care Record</h3>
            <p>
              Your update was saved, but SolenOS could not refresh your Care Record. We won’t ask you to submit the same information again.
            </p>
            {savedTitle && <p className="saved-entry-receipt">{savedTitle}</p>}
            <LcrQwenInterpretation rawInput={rawInput} sourceEventId={sourceEventId} />
            {onContinue && (
              <button type="button" onClick={onContinue}>
                Continue
              </button>
            )}
            {onAddUpdate && (
              <button type="button" onClick={onAddUpdate}>
                Add another update
              </button>
            )}
          </div>
        </section>
      );
    }

    return (
      <section className="panel panel-output situation-response" aria-label="Care Record" role="status">
        <div className="workspace-panel-inner lcr-side">
          <h3>We couldn’t check whether your update was saved</h3>
          <p>
            We couldn’t confirm whether your update was saved. We have not sent it again. Refresh your Care Record before trying again.
          </p>
        </div>
      </section>
    );
  }

  const livingRecord = buildLivingCareRecordResponse({
    response,
    rawInput,
    entryIntent,
  });
  const activeProjection = response.active_care_situation as
    | (NonNullable<SituationResponse["active_care_situation"]> & {
        persistence_source?: string;
        reasoning_state_persisted?: boolean;
      })
    | undefined;
  const isReconstructedProjection =
    activeProjection?.persistence_source === "relational_evidence_and_events_projection" &&
    activeProjection.reasoning_state_persisted === false;
  const sourceEventId = persistedSourceEventId(response);

  return (
    <section className="panel panel-output situation-response" aria-label="Care Record">
      <CideUrgentSafetyNotice response={response} />
      {isReconstructedProjection && (
        <p className="workspace-status-warning" role="status">
          This summary was put together from saved care updates. Some details about how they fit together may not be available yet.
        </p>
      )}
      <div className="workspace-panel-inner lcr-side">
        <LivingCareRecordPanel
          view={livingRecord}
          onContinue={onContinue}
          onAddUpdate={onAddUpdate}
          careKey={careKey}
          rawInputExcerpt={rawInput}
        />
        <LcrQwenInterpretation rawInput={rawInput} sourceEventId={sourceEventId} />
      </div>
    </section>
  );
}
