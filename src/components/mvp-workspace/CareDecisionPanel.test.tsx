import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CareDecisionPanel } from "./CareDecisionPanel";
import { listCideDecisions, recordCideDecisionOutcome } from "@/api/change-intelligence";

jest.mock("@/api/change-intelligence", () => ({
  listCideDecisions: jest.fn(),
  recordCideDecisionOutcome: jest.fn(),
}));

afterEach(() => {
  cleanup();
  jest.clearAllMocks();
});

describe("CareDecisionPanel", () => {
  it("shows immediate safety guidance without waiting for more observations", async () => {
    (listCideDecisions as jest.Mock).mockResolvedValue([{
      id: "decision-1", person_id: "person-1",
      title: "Possible emergency warning sign reported",
      decision_text: "Possible emergency warning sign reported.",
      classification: "immediate_safety_concern", urgency: "immediate",
      severity: "critical", confidence: null, decision_engine_version: "cide.v1",
      recommended_action: "If symptoms are happening now, contact local emergency medical services immediately.",
      escalation_reason: "A possible emergency warning sign was reported.",
      evidence_ids: ["event-1"], baseline_comparison: [], evidence_assessment: [],
      temporal_assessment: [], contextual_factors: [], known_information: [],
      missing_information: [], conflicting_information: [], source_snapshot: {},
      supersedes_decision_id: null, created_at: "2026-12-05T18:00:00Z", outcomes: [],
    }]);

    render(<CareDecisionPanel personId="person-1" />);

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(/contact local emergency medical services immediately/i)).toBeTruthy();
  });

  it("does not interpret an empty decision list as proof that nothing changed", async () => {
    (listCideDecisions as jest.Mock).mockResolvedValue([]);
    render(<CareDecisionPanel personId="person-1" />);
    expect(await screen.findByText(/this does not mean that nothing has changed/i)).toBeTruthy();
  });

  it("records caregiver acknowledgement as an outcome event with a bounded idempotency key", async () => {
    const decision = {
      id: "decision-2", person_id: "person-1",
      title: "A pattern may be emerging", decision_text: "A pattern may be emerging.",
      classification: "emerging_pattern" as const, urgency: "review", severity: "high",
      confidence: null, decision_engine_version: "cide.v1",
      recommended_action: "Review the dated observations.", escalation_reason: null,
      evidence_ids: ["event-2"], baseline_comparison: [], evidence_assessment: [],
      temporal_assessment: [], contextual_factors: [], known_information: [],
      missing_information: [], conflicting_information: [], source_snapshot: {},
      supersedes_decision_id: null, created_at: "2026-12-05T18:00:00Z",
    };
    (listCideDecisions as jest.Mock)
      .mockResolvedValueOnce([{ ...decision, outcomes: [] }])
      .mockResolvedValue([{ ...decision, outcomes: [{
        id: "outcome-1", decision_id: "decision-2",
        event_type: "caregiver_response", outcome_status: "acknowledged",
        description: "The caregiver reported seeing this care decision.",
        evidence_ids: [], source_event_id: null, observed_at: null,
        created_at: "2026-12-05T18:05:00Z", response_payload: {},
      }] }]);
    (recordCideDecisionOutcome as jest.Mock).mockResolvedValue({
      id: "outcome-1", decision_id: "decision-2",
      event_type: "caregiver_response", outcome_status: "acknowledged",
      description: "The caregiver reported seeing this care decision.",
      evidence_ids: [], source_event_id: null, observed_at: null,
      created_at: "2026-12-05T18:05:00Z", response_payload: {},
    });

    render(<CareDecisionPanel personId="person-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "I've seen this" }));

    await waitFor(() => {
      expect(recordCideDecisionOutcome).toHaveBeenCalledWith(
        "decision-2",
        expect.objectContaining({
          event_type: "caregiver_response",
          outcome_status: "acknowledged",
        }),
        "person-1",
      );
    });
    const submitted = (recordCideDecisionOutcome as jest.Mock).mock.calls[0][1];
    expect(submitted.idempotency_key.length).toBeLessThanOrEqual(96);
    expect(await screen.findByRole("button", { name: "Seen" })).toBeTruthy();
  });
});


  it("records a caregiver-reported worsening as an outcome, not a verified clinical fact", async () => {
    (listCideDecisions as jest.Mock).mockResolvedValue([{
      id: "decision-3", person_id: "person-1",
      title: "Mobility change needs review", decision_text: "Mobility change needs review.",
      classification: "prompt_professional_attention", urgency: "prompt", severity: "high",
      confidence: null, decision_engine_version: "cide.v1",
      recommended_action: "Contact the person's healthcare professional.",
      escalation_reason: null, evidence_ids: ["event-3"],
      baseline_comparison: [], evidence_assessment: [], temporal_assessment: [],
      contextual_factors: [], known_information: [], missing_information: [],
      conflicting_information: [], source_snapshot: {}, supersedes_decision_id: null,
      created_at: "2026-12-05T18:00:00Z", outcomes: [],
    }]);
    (recordCideDecisionOutcome as jest.Mock).mockResolvedValue({
      id: "outcome-3", decision_id: "decision-3",
      event_type: "outcome_observed", outcome_status: "worsened",
      description: "The caregiver reports that the situation worsened.",
      evidence_ids: [], source_event_id: null, observed_at: null,
      created_at: "2026-12-05T18:05:00Z", response_payload: {},
    });

    render(<CareDecisionPanel personId="person-1" />);
    fireEvent.click(await screen.findByText("What happened after this?"));
    fireEvent.click(screen.getByRole("button", { name: "It got worse" }));

    await waitFor(() => {
      expect(recordCideDecisionOutcome).toHaveBeenCalledWith(
        "decision-3",
        expect.objectContaining({
          event_type: "outcome_observed",
          outcome_status: "worsened",
        }),
        "person-1",
      );
    });
  });
