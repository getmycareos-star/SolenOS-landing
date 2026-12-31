"use client";

import { caregiverReadableCaptureText, caregiverSafeGeneratedText, caregiverSafeAssistantText, caregiverStatusLabel } from "@/lib/caregiver-language";

type HandoffItem = {
  section: string;
  text?: string;
  summary?: string;
  supporting_quote?: string;
  source_ref: string;
  epistemic_status?: string;
  record_status?: string;
  event_at?: string | null;
  recorded_at?: string | null;
  stale_warning?: boolean;
  source_attribution?: {
    source_label?: string | null;
    source_attribution?: string | null;
    person_voice_context?: { contributor_label?: string | null } | null;
  } | null;
};

type HandoffDocumentDraft = {
  draft_id: string;
  review_status?: string;
  generation_status?: string;
  person_name?: string | null;
  purpose: string;
  audience?: "family" | "professional";
  prepared_at: string;
  window: { days: number; from: string; to: string };
  generation?: {
    status: string;
    sections?: HandoffItem[];
    sources_available?: number;
    sources_considered?: number;
    interpretation_limit?: string | null;
    plain_language_summary?: {
      status: string;
      overview?: string;
      overview_source_refs?: string[];
      key_points?: Array<{ text: string; source_refs: string[] }>;
      reason?: string;
      source_count?: number;
      review_required?: boolean;
    };
  };
  sections: Array<{ title: string; items: Array<{ source_type: string; source_table: string; source_id: string; text: string; recorded_at: string | null; event_at?: string | null; details?: Record<string, unknown> }> }>;
  template_sections?: Array<{ title: string; coverage_status: string; coverage_note: string }>;
  partial_sources?: Array<{ source: string; returned_count: number }>;
  limitations?: Array<{ source: string; status: string; reason?: string }>;
  retrieval_complete?: boolean;
  source_freshness?: { status: string; stale_source_count?: number; unknown_source_count?: number };
  dependency_reassessment_status?: "review_required" | "no_pending_reassessment" | "not_checked" | string;
  warning?: string;
  selected_appointment?: { title: string; scheduled_at: string | null; provider?: string | null; booking_status?: string | null; booking_confirmation_evidence_id?: string | null } | null;
};

type Props = {
  draft: HandoffDocumentDraft;
  audience: "family" | "professional";
  sections?: HandoffItem[];
  recipientNames?: string[];
  professionalRecipientLabel?: string | null;
};

const sectionNames: Record<string, string> = {
  "What matters most right now": "What matters most",
  "How the person is doing": "How they have been doing",
  "How to care for them": "Daily care and preferences",
  "Health and medication information": "Health and medicines",
  "What needs to happen next": "What needs to happen next",
  "Safety and documented contingencies": "Safety information",
  "Family coordination": "Family and care arrangements",
  "Executive summary and current situation": "Current situation",
  "Relevant history and baseline": "Relevant background",
  "Evidence and provenance register": "Reports and records",
  "Medication information and reconciliation status": "Medicine information",
  "Documented clinical and functional observations": "Health and daily-life observations",
  "Open concerns, conflicts and uncertainty": "Concerns and unanswered questions",
  "Recorded care decisions and actions": "Decisions and actions",
  "Action register and accountability": "Follow-up actions",
  "Person-centred and family context": "The person's preferences and family context",
  "Transition-specific information": "Care transition",
  "Documented contingency information": "Existing care instructions",
  "Record integrity and coverage": "What information was available",
  "Recent observations and changes": "Recent changes and observations",
  "Recent observations": "Recent observations",
  "Appointment purpose and context": "Reason for the appointment",
  "Questions for the healthcare professional": "Questions for the healthcare professional",
  "What the caregiver reported": "What the family has reported",
  "Relevant care history": "Relevant care history",
  "Information from documents": "Information from saved documents",
  "Existing decisions and recorded outcomes": "Previous decisions and outcomes",
  "Current concerns and unresolved questions": "Concerns and questions still open",
  "Upcoming care commitments": "Upcoming appointments and care",
  "Relevant historical context": "Earlier care history",
  "Missing information and information gaps": "Information still needed",
  "Conflicting or uncertain information": "Information that needs checking",
  "Care preferences": "Care preferences",
  "Person's perspective and wishes": "The person's wishes and preferences",
  "Third-party reports": "Information reported by others",
  "Caregiver-reported observations": "Family observations",
  "Medication information and review status": "Medicine information",
  "Care actions and outcomes": "Care actions and outcomes",
  "Open questions": "Questions still open",
  "Appointments": "Appointments",
};

function plainSectionName(value: string): string {
  return sectionNames[value] ?? value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function safeText(value?: string | null): string | null {
  return caregiverSafeGeneratedText(value) ?? caregiverSafeAssistantText(value) ?? caregiverReadableCaptureText(value) ?? null;
}

function dateLabel(value?: string | null): string {
  if (!value) return "Date not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date not recorded" : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function dateTimeLabel(value?: string | null): string {
  if (!value) return "Date and time not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date and time not recorded"
    : date.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function purposeLabel(value: string): string {
  if (value === "family_transition" || value === "return_to_care") return "Taking over care";
  if (value === "professional_appointment") return "Appointment briefing";
  if (value === "hospital_discharge") return "Leaving hospital";
  if (value === "period_summary") return "Care overview";
  return "Care handoff";
}

function sourceLabel(item: HandoffItem): string {
  const value = item.source_attribution?.source_label;
  return safeText(value) ?? "Saved care information";
}

export function CareHandoffDocument({ draft, audience, recipientNames = [], professionalRecipientLabel, sections }: Props) {
  const allItems = (sections ?? draft.generation?.sections ?? []).filter((item) => Boolean(item.source_ref));
  const plainSummary = draft.generation?.plain_language_summary;
  const overviewRefs = plainSummary?.overview_source_refs ?? [];
  const summaryIsComplete = plainSummary?.status === "ready_for_caregiver_review"
    && overviewRefs.length > 0
    && overviewRefs.every((ref) => allItems.some((item) => item.source_ref === ref));
  const grouped = new Map<string, HandoffItem[]>();
  for (const item of allItems) {
    const title = plainSectionName(item.section);
    grouped.set(title, [...(grouped.get(title) ?? []), item]);
  }
  const groups = [...grouped.entries()].map(([title, items]) => {
    const ordered = [...items].sort((left, right) => {
      const leftTime = left.event_at ? new Date(left.event_at).getTime() : Number.NaN;
      const rightTime = right.event_at ? new Date(right.event_at).getTime() : Number.NaN;
      const leftValid = Number.isFinite(leftTime);
      const rightValid = Number.isFinite(rightTime);
      if (!leftValid && !rightValid) return 0;
      if (!leftValid) return 1;
      if (!rightValid) return -1;
      return audience === "professional" ? leftTime - rightTime : rightTime - leftTime;
    });
    return [title, ordered] as const;
  });
  const overviewSourceLabels = [...new Set(
    (draft.generation?.plain_language_summary?.overview_source_refs ?? [])
      .map((ref) => allItems.find((item) => item.source_ref === ref)?.section)
      .filter((value): value is string => Boolean(value))
      .map(plainSectionName),
  )];
  const templateGaps = (draft.template_sections ?? []).filter((item) => !["available", "complete"].includes(item.coverage_status));
  const dependencyReviewRequired = draft.dependency_reassessment_status === "review_required";
  // Sharing requires a current source snapshot. Missing freshness metadata is
  // unknown, not evidence that the snapshot is current.
  const sourceFreshnessNeedsReview = draft.source_freshness?.status !== "current";
  const incomplete = draft.retrieval_complete === false || (draft.partial_sources?.length ?? 0) > 0
    || templateGaps.length > 0
    || dependencyReviewRequired
    || sourceFreshnessNeedsReview
    || (draft.limitations ?? []).some((item) => ["partial", "unavailable", "failed", "restricted"].includes(item.status));
  const lifecycleLabel = dependencyReviewRequired || sourceFreshnessNeedsReview
    ? "Review needed"
    : draft.review_status === "shared"
    ? "Shared"
    : draft.review_status === "approved_for_sharing"
      ? "Approved to share"
      : draft.review_status === "revoked"
        ? "Sharing stopped"
        : draft.generation?.status === "generated"
          ? "Ready for review"
          : "Review saved information";
  const lifecycleStyle = dependencyReviewRequired || sourceFreshnessNeedsReview
    ? { border: "1px solid #e2c98f", background: "#fff8e9", color: "#72531d" }
    : draft.review_status === "shared"
      ? { border: "1px solid #b9d3bd", background: "#f0f7f0", color: "#315b38" }
      : { border: "1px solid #d5dfd5", background: "#f7f9f6", color: "#526052" };
  const preparedFor = audience === "family"
    ? recipientNames.length ? recipientNames.join(", ") : "Family caregiver — choose who will receive this below"
    : professionalRecipientLabel ? "Appointment provider: " + (safeText(professionalRecipientLabel) ?? "Healthcare professional") + " — not confirmed as the recipient" : "Healthcare professional — recipient not yet confirmed";

  return (
    <article id="care-handoff-document" className="care-handoff-document" style={{ width: "100%", maxWidth: 920, margin: "0 auto 16px", padding: "clamp(18px, 3vw, 34px)", background: "#fff", color: "#202820", border: "1px solid #dce5dc", borderRadius: 16, boxShadow: "0 8px 28px rgba(22, 42, 25, 0.06)", fontFamily: "inherit" }}>
      <style jsx global>{`
        @media print {
          body * { visibility: hidden !important; }
          #care-handoff-document, #care-handoff-document * { visibility: visible !important; }
          #care-handoff-document { position: absolute !important; inset: 0 auto auto 0 !important; width: 100% !important; max-width: none !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; }
          #care-handoff-document .care-handoff-document-actions { display: none !important; }
          #care-handoff-document details:not([open]) > :not(summary) { display: block !important; }
          #care-handoff-document { break-inside: auto; }
          #care-handoff-document article { break-inside: avoid; }
        }
      `}</style>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", paddingBottom: 18, borderBottom: "2px solid #263d2a" }}>
        <div>
          <div style={{ color: "#526b55", fontSize: 11, fontWeight: 750, letterSpacing: "0.13em" }}>SOLENOS · CARE HANDOFF</div>
          <h2 style={{ margin: "10px 0 4px", fontSize: "clamp(25px, 4vw, 34px)", lineHeight: 1.12, letterSpacing: "-0.035em", fontWeight: 750 }}>
            {audience === "family" ? "Family Care Summary" : "Professional Care Summary"}
          </h2>
          <p style={{ margin: 0, color: "#617064", fontSize: 13 }}>
            {audience === "family" ? "A clear guide for the person taking over care." : "A concise account of the care information recorded so far."}
          </p>
        </div>
        <div className="care-handoff-document-actions" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span style={{ ...lifecycleStyle, borderRadius: 999, padding: "6px 10px", fontSize: 11, fontWeight: 700 }}>
            {lifecycleLabel}
          </span>
          <button type="button" onClick={() => document.getElementById(audience === "family" ? "family-handoff-review" : "professional-handoff-review")?.scrollIntoView({ behavior: "smooth", block: "start" })} style={{ border: "1px solid #cbd8cb", background: "#fff", color: "#263d2a", borderRadius: 9, padding: "7px 11px", fontSize: 12, fontWeight: 650, cursor: "pointer" }}>Review handoff</button>
          <button type="button" onClick={() => window.print()} style={{ border: "1px solid #cbd8cb", background: "#fff", color: "#263d2a", borderRadius: 9, padding: "7px 11px", fontSize: 12, fontWeight: 650, cursor: "pointer" }}>Print</button>
        </div>
      </header>

      <section aria-label="Handoff details" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(155px, 1fr))", gap: 14, padding: "17px 0", borderBottom: "1px solid #e4ebe4" }}>
        <div><div style={{ color: "#6b786c", fontSize: 11, marginBottom: 4 }}>Prepared for</div><div style={{ fontSize: 13, fontWeight: 650, lineHeight: 1.4 }}>{preparedFor}</div></div>
        <div><div style={{ color: "#6b786c", fontSize: 11, marginBottom: 4 }}>Care recipient</div><div style={{ fontSize: 13, fontWeight: 650 }}>{safeText(draft.person_name) ?? "Name not available in this summary"}</div></div>
        <div><div style={{ color: "#6b786c", fontSize: 11, marginBottom: 4 }}>Recipient type</div><div style={{ fontSize: 13, fontWeight: 650 }}>{audience === "family" ? "Family caregiver" : "Healthcare professional"}</div></div>
        <div><div style={{ color: "#6b786c", fontSize: 11, marginBottom: 4 }}>Period covered</div><div style={{ fontSize: 13, fontWeight: 650 }}>{dateLabel(draft.window.from)} – {dateLabel(draft.window.to)} ({draft.window.days} days)</div></div>
        <div><div style={{ color: "#6b786c", fontSize: 11, marginBottom: 4 }}>Prepared on</div><div style={{ fontSize: 13, fontWeight: 650 }}>{dateTimeLabel(draft.prepared_at)}</div></div>
        <div><div style={{ color: "#6b786c", fontSize: 11, marginBottom: 4 }}>Reason</div><div style={{ fontSize: 13, fontWeight: 650 }}>{purposeLabel(draft.purpose)}</div></div>
      </section>

      {draft.selected_appointment && (
        <section style={{ padding: "14px 0", borderBottom: "1px solid #e4ebe4" }}>
          <h3 style={{ margin: "0 0 5px", fontSize: 14 }}>Appointment details</h3>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>{safeText(draft.selected_appointment.title) ?? "Saved appointment"} · {dateTimeLabel(draft.selected_appointment.scheduled_at)}{draft.selected_appointment.provider ? " · " + (safeText(draft.selected_appointment.provider) ?? "Provider recorded") : ""}</p><p style={{ margin: "5px 0 0", fontSize: 12, lineHeight: 1.5, color: "#526052" }}>Booking status: {draft.selected_appointment.booking_status === "confirmed" ? "Provider confirmation reported by caregiver; not independently verified by SolenOS." : draft.selected_appointment.booking_status === "booking_requested" ? "Booking requested; provider confirmation not recorded." : draft.selected_appointment.booking_status === "not_booked" ? "Not booked." : draft.selected_appointment.booking_status === "cancelled" ? "Booking cancelled." : draft.selected_appointment.booking_status === "rescheduled" ? "Rescheduled; provider confirmation of the new schedule not recorded." : "Booking status not verified."}</p>
        </section>
      )}

      <section style={{ padding: "18px 0 8px" }}>
        <h3 style={{ margin: "0 0 7px", fontSize: 17 }}>What this handoff covers</h3>
        <p style={{ margin: 0, color: "#526052", fontSize: 13, lineHeight: 1.65 }}>
          This document brings together the relevant information saved in the Care Record for the period above. Each report remains linked to who provided it and when it was recorded. It does not replace a conversation with the family or a healthcare professional.
        </p>
      </section>

      {summaryIsComplete && plainSummary?.overview && (
        <section aria-label="At a glance" style={{ margin: "10px 0 16px", padding: 16, border: "1px solid #dce7dc", borderRadius: 12, background: "#f7faf6" }}>
          <div style={{ color: "#526b55", fontSize: 10, fontWeight: 750, letterSpacing: "0.1em" }}>DRAFT OVERVIEW · PLEASE REVIEW</div>
          <h3 style={{ margin: "6px 0 8px", fontSize: 17 }}>The main points</h3>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, color: "#263428" }}>
            {safeText(plainSummary.overview) ?? "A short overview could not be displayed. Please use the saved entries below."}
          </p>
          {overviewSourceLabels.length > 0 && <p style={{ margin: "6px 0 0", color: "#667267", fontSize: 10 }}>Based on: {overviewSourceLabels.join(", ")}</p>}
          {(plainSummary.key_points ?? []).filter((point) => point.source_refs.length > 0 && point.source_refs.every((ref) => allItems.some((item) => item.source_ref === ref))).map((point, index) => {
            const labels = [...new Set(point.source_refs.map((ref) => allItems.find((item) => item.source_ref === ref)?.section).filter((value): value is string => Boolean(value)).map(plainSectionName))];
            return (
              <div key={index} style={{ marginTop: 10, paddingTop: 9, borderTop: "1px solid #e1e9e1" }}>
                <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>{safeText(point.text) ?? "A saved care detail needs to be checked in the entries below."}</p>
                {labels.length > 0 && <p style={{ margin: "4px 0 0", color: "#667267", fontSize: 10 }}>Based on: {labels.join(", ")}</p>}
              </div>
            );
          })}
          <p style={{ margin: "12px 0 0", color: "#667267", fontSize: 11, lineHeight: 1.5 }}>
            This short overview was written from the saved entries below. Check that it matches them before sharing. It is not a medical assessment.
          </p>
        </section>
      )}
      {plainSummary && !summaryIsComplete && (
        <p role="note" style={{ margin: "8px 0 14px", padding: "10px 12px", borderRadius: 9, background: "#f6f8f5", color: "#5d6b5e", fontSize: 12, lineHeight: 1.5 }}>
          {plainSummary.status === "ready_for_caregiver_review" ? "The short overview is not shown because it refers to care details removed from this draft." : safeText(plainSummary.reason) ?? "A short overview could not be prepared. The original care entries are still shown below."}
        </p>
      )}

      {groups.length > 0 ? groups.map(([title, items]) => (
        <section key={title} style={{ padding: "14px 0 5px", borderTop: "1px solid #e7ede7" }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 15, color: "#263d2a" }}>{title}</h3>
          {items.map((item, index) => {
            const wording = safeText(item.summary || item.text);
            const original = caregiverReadableCaptureText(item.supporting_quote || "") ?? safeText(item.supporting_quote);
            return (
              <article key={item.source_ref + index} style={{ padding: "8px 0 11px", borderBottom: index < items.length - 1 ? "1px solid #edf1ed" : 0 }}>
                <p style={{ margin: 0, fontSize: 13, lineHeight: 1.65, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {wording ?? "This detail is saved in the Care Record, but its wording needs to be checked in the original entry."}
                </p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6, color: "#68766a", fontSize: 11 }}>
                  {item.event_at ? <span>Happened: {dateLabel(item.event_at)}</span> : item.recorded_at ? <span>Saved: {dateLabel(item.recorded_at)}</span> : null}
                  {item.source_attribution?.source_label && <span>· {sourceLabel(item)}</span>}
                  {item.stale_warning && <span style={{ color: "#8a5a18", fontWeight: 650 }}>· Older information — check before relying on it</span>}
                </div>
                <details style={{ marginTop: 5 }}>
                  <summary style={{ cursor: "pointer", color: "#405c44", fontSize: 11, fontWeight: 650 }}>Where this information came from</summary>
                  <div style={{ marginTop: 7, padding: "9px 11px", borderRadius: 8, background: "#f6f8f5", color: "#536154", fontSize: 11, lineHeight: 1.6 }}>
                    <div>Saved on: {dateLabel(item.recorded_at)}</div>
                    {item.source_attribution?.source_attribution && <div>Provided by: {safeText(item.source_attribution.source_attribution) ?? "Source details recorded"}</div>}
                    {item.source_attribution?.person_voice_context?.contributor_label && <div>Person involved: {safeText(item.source_attribution.person_voice_context.contributor_label) ?? "Not recorded"}</div>}
                    {original && <div style={{ marginTop: 5 }}><strong>Words from the original entry:</strong><br />{original}</div>}
                    {item.epistemic_status === "conflicting" || item.record_status === "conflicting" ? <div>Reports differ. Check the original entries before relying on either account.</div> : item.epistemic_status === "caregiver_reported" ? <div>This was reported by a caregiver; it is not presented as a healthcare professional's finding.</div> : item.epistemic_status === "reported" ? <div>This information was reported and has not been confirmed as a healthcare professional's finding.</div> : null}
                    {item.record_status && !["accepted", "verified", "recorded"].includes(item.record_status) ? <div>This entry may need checking: {caregiverStatusLabel(item.record_status) ?? "Needs review"}.</div> : null}
                  </div>
                </details>
              </article>
            );
          })}
        </section>
      )) : (
        <section style={{ padding: "18px 0", borderTop: "1px solid #e7ede7" }}>
          <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>No care details could be included</h3>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "#59675a" }}>There are no matching entries available for this summary. This does not mean that nothing happened. Check the full Care Record before relying on this document.</p>
        </section>
      )}

      {(dependencyReviewRequired || sourceFreshnessNeedsReview || draft.warning) && (
        <section role="alert" aria-label="Handoff needs review" style={{ marginTop: 16, padding: 13, border: "1px solid #e4d6b6", borderRadius: 10, background: "#fffaf0" }}>
          <h3 style={{ margin: "0 0 6px", fontSize: 14, color: "#664d20" }}>Check this handoff before sharing</h3>
          <p style={{ margin: 0, color: "#695b40", fontSize: 12, lineHeight: 1.55 }}>
            {dependencyReviewRequired
              ? "Information used to prepare this handoff has changed or needs reassessment. Review the affected care details and prepare an updated handoff before sharing."
              : sourceFreshnessNeedsReview
                ? "Some source information may be out of date or its current status could not be confirmed. Check the Care Record before sharing."
                : safeText(draft.warning) ?? "The handoff has a warning that needs your attention before sharing."}
          </p>
        </section>
      )}

      {incomplete && (
        <section style={{ marginTop: 16, padding: 13, border: "1px solid #e4d6b6", borderRadius: 10, background: "#fffaf0" }}>
          <h3 style={{ margin: "0 0 6px", fontSize: 14, color: "#664d20" }}>Some information could not be included or checked</h3>
          <p style={{ margin: "0 0 7px", color: "#695b40", fontSize: 12, lineHeight: 1.55 }}>This summary may be incomplete. Missing information must not be taken to mean that a problem or event did not happen.</p>
          {[...(draft.partial_sources ?? []).map((item) => plainSectionName(item.source)), ...(draft.limitations ?? []).filter((item) => ["partial", "unavailable", "failed", "restricted"].includes(item.status)).map((item) => plainSectionName(item.source))].filter((value, index, all) => all.indexOf(value) === index).map((value) => <div key={value} style={{ fontSize: 12, color: "#695b40", marginTop: 4 }}>• {value}</div>)}
        </section>
      )}

      {templateGaps.length > 0 && (
        <details style={{ marginTop: 12, padding: "11px 13px", border: "1px solid #e4eae4", borderRadius: 10 }}>
          <summary style={{ cursor: "pointer", fontSize: 12, fontWeight: 650, color: "#405c44" }}>What could not be confirmed ({templateGaps.length})</summary>
          <div style={{ marginTop: 8 }}>
            {templateGaps.map((item) => (
              <div key={item.title} style={{ padding: "7px 0", borderTop: "1px solid #e7ede7" }}>
                <strong style={{ fontSize: 12 }}>{plainSectionName(item.title)}</strong>
                <p style={{ margin: "3px 0 0", color: "#5f6d60", fontSize: 11, lineHeight: 1.5 }}>
                  {item.coverage_status === "no_records_returned"
                    ? "No matching details were found in the saved entries for this period. This does not mean that nothing happened."
                    : safeText(item.coverage_note) ?? "This information could not be confirmed from the saved entries."}
                </p>
              </div>
            ))}
          </div>
        </details>
      )}

      <footer style={{ marginTop: 20, paddingTop: 13, borderTop: "1px solid #dfe7df", color: "#657166", fontSize: 11, lineHeight: 1.6 }}>
        SolenOS brings together information saved in the Care Record. A family report is not a healthcare professional's finding. Unclear, older or conflicting information should be checked with its source. This document helps people share care information. It is not medical advice and does not replace a conversation with a healthcare professional.
        {" "}
        {draft.review_status === "shared"
          ? "This handoff has been shared. The receiving caregiver may still need to acknowledge it."
          : draft.review_status === "approved_for_sharing"
            ? "This handoff has been approved but has not yet been shared."
            : "Preparing this document does not send it. Sharing happens only after the caregiver reviews, approves and confirms it."}
      </footer>
    </article>
  );
}
