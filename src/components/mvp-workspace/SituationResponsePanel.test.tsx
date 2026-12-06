import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import type { SituationResponse } from "@/lib/situation-entry";
import { SituationResponsePanel } from "./SituationResponsePanel";
import { listCideDecisions, type CideDecision } from "@/api/change-intelligence";

jest.mock("@/api/client", () => ({
  ...jest.requireActual("@/api/client"),
  ensureAnonymousSession: jest.fn(async () => ({ person: { id: "person-1" } })),
}));
jest.mock("@/api/change-intelligence", () => ({
  listCideDecisions: jest.fn(async () => []),
}));

jest.mock("@/lib/living-care-record-ux", () => ({
  buildLivingCareRecordResponse: jest.fn(() => ({})),
}));
jest.mock("./LivingCareRecordPanel", () => ({
  LivingCareRecordPanel: () => <div>Living Care Record panel</div>,
}));

afterEach(cleanup);

describe("reconstructed care-situation disclosure", () => {
  it("discloses that the active situation is a projection of saved evidence and events", () => {
    const response = {
      active_care_situation: {
        id: "projection-1",
        persistence_source: "relational_evidence_and_events_projection",
        reasoning_state_persisted: false,
      },
      active_care_situation_turn: undefined,
    } as unknown as SituationResponse;

    render(
      <SituationResponsePanel
        response={response}
        rawInput="Breakfast was mostly uneaten."
      />,
    );

    expect(screen.getByRole("status").textContent).toContain(
      "reconstructed from saved evidence and events",
    );
    expect(screen.getByRole("status").textContent).toContain(
      "has not been persisted",
    );
  });

  it("shows a persisted-entry receipt when the event was saved but no situation projection was returned", () => {
    const response = {
      ok: true,
      care_event_id: "event-saved-123",
      evidence_id: "evidence-saved-456",
      message: "Care input recorded successfully.",
      events: [{
        id: "event-saved-123",
        title: "Breakfast was mostly uneaten.",
        description: "Breakfast was mostly uneaten.",
        occurred_at: "2026-10-24T10:00:00Z",
      }],
      active_care_situation: undefined,
      active_care_situation_turn: undefined,
    } as unknown as SituationResponse;

    render(
      <SituationResponsePanel
        response={response}
        rawInput="Breakfast was mostly uneaten."
      />,
    );

    expect(screen.getByRole("status").textContent).toContain(
      "Entry saved to the Living Care Record",
    );
    expect(screen.getByRole("status").textContent).toContain(
      "event-saved-123",
    );
    expect(screen.queryByText("Care record view unavailable")).toBeNull();
  });

  it("does not show the projection warning when a separate reasoning state is persisted", () => {
    const response = {
      active_care_situation: {
        id: "situation-1",
        persistence_source: "relational_evidence_and_events_projection",
        reasoning_state_persisted: true,
      },
      active_care_situation_turn: undefined,
    } as unknown as SituationResponse;

    render(
      <SituationResponsePanel
        response={response}
        rawInput="Breakfast was mostly uneaten."
      />,
    );

    expect(screen.queryByRole("status")).toBeNull();
  });
});


describe("immediate safety guidance from saved CIDE decisions", () => {
  it("shows emergency guidance in the saved-care response without waiting for the Companion", async () => {
    jest.mocked(listCideDecisions).mockResolvedValueOnce([{
      id: "decision-urgent-1",
      person_id: "person-1",
      title: "A possible emergency warning sign was reported",
      decision_text: "A reported symptom may need immediate safety attention. This is not a diagnosis.",
      classification: "immediate_safety_concern",
      urgency: "immediate",
      severity: "not_clinically_scored",
      confidence: null,
      recommended_action: "If this is happening now, call local emergency services now. Do not wait for AI analysis.",
      escalation_reason: "A possible time-critical warning sign was reported.",
      known_information: [],
      missing_information: [],
      conflicting_information: [],
      evidence_ids: [],
      source_snapshot: { source_type: "emergency_source_thread", source_ids: ["event-urgent-1"], source_event_ids: ["event-urgent-1"] },
      created_at: "2026-12-06T10:00:00Z",
      supersedes_decision_id: null,
      outcomes: [],
    } as unknown as CideDecision]);

    const response = {
      ok: true,
      care_event_id: "event-urgent-1",
      evidence_id: "evidence-urgent-1",
      events: [{ id: "event-urgent-1", title: "Sudden confusion was reported." }],
      active_care_situation: undefined,
      active_care_situation_turn: undefined,
    } as unknown as SituationResponse;

    render(
      <SituationResponsePanel
        response={response}
        rawInput="The person became suddenly confused."
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("alert", { name: "Immediate safety guidance" })).toBeTruthy();
    });
    expect(screen.getByText(/call local emergency services now/i)).toBeTruthy();
    expect(screen.getByText(/Do not wait for further AI analysis/i)).toBeTruthy();
  });
});


  it("does not treat an unavailable safety check as a clear result", async () => {
    jest.mocked(listCideDecisions).mockRejectedValueOnce(new Error("decision service unavailable"));
    const response = {
      ok: true,
      care_event_id: "event-screen-failure",
      active_care_situation: undefined,
      active_care_situation_turn: undefined,
    } as unknown as SituationResponse;

    render(
      <SituationResponsePanel
        response={response}
        rawInput="A new care update was saved."
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("status", { name: "Emergency screening unavailable" })).toBeTruthy();
    });
    expect(screen.getByText(/Do not wait for SolenOS to finish checking/i)).toBeTruthy();
  });
