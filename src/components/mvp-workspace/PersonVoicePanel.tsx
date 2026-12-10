"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { caregiverStatusLabel } from "@/lib/caregiver-language";
import { getJSON, postJSON, patchJSON } from "@/api/client";

type VoiceEntry = {
  id: string;
  asserted_value?: string;
  source_text?: string | null;
  assertion_status?: string | null;
  assertion_kind?: string | null;
  review_after_days?: number | null;
  freshness_status?: string | null;
  freshness_explanation?: string | null;
  reviewed_at?: string | null;
  event_time_text?: string | null;
  recorded_at?: string | null;
  source_context?: { kind?: string; category?: string; source_kind?: string; contributor_label?: string; communication_method?: string | null; communication_certainty?: string | null; support_used?: string | null; support_provided?: string | null; record_kind?: string; decision_under_consideration?: string; decision_context?: string | null; participation?: string; person_expression?: string | null; outcome?: string; relationship_to_wishes?: string; rationale?: string | null; unresolved_questions?: string | null; assent_inferred?: boolean } | null;
};

const CATEGORIES = [
  ["identity_individuality", "Identity and individuality"],
  ["personal_preferences", "Personal preferences"],
  ["expressed_wishes", "Expressed wishes"],
  ["communication", "Communication"],
  ["decision_participation", "Decision participation"],
  ["comfort_distress", "Comfort and distress"],
  ["daily_routines", "Daily routines"],
  ["personal_priorities", "What matters most"],
] as const;
const CATEGORY_GUIDANCE: Record<(typeof CATEGORIES)[number][0], string> = {
  identity_individuality: "Record what makes this person themselves: important relationships, interests, roles, values and life experiences. Attribute the information to the person, a caregiver observation or another source; do not turn a family member’s description into the person’s own words.",
  personal_preferences: "Record what the person prefers and how they expressed it. An older preference is not automatically current.",
  expressed_wishes: "Capture what the person communicated and the context. Keep direct expressions separate from a caregiver's interpretation.",
  communication: "Describe how the person communicates and what helps. Separate observed communication from confirmed preferences.",
  decision_participation: "Describe the decision, how the person took part, what they communicated and what support helped. Do not infer agreement from silence or a gesture alone.",
  comfort_distress: "Record what the person said or what you observed, what was happening around it and what helped. Do not assume the cause.",
  daily_routines: "Describe the routine the person prefers and whether this came from their own expression or a caregiver observation.",
  personal_priorities: "Record what matters to the person, using their own expression where possible. Do not substitute a family member's priorities.",
};
const SOURCES = [
  ["direct_expression", "The person expressed this (reported by caregiver)"],
  ["historical_person_statement", "The person said this previously (historical statement)"],
  ["caregiver_observation", "I observed this"],
  ["caregiver_interpretation", "This is my interpretation"],
  ["third_party_report", "Someone else reported this"],
  ["professional_documented_assessment", "A caregiver is reporting professional documentation"],
] as const;
const COMMUNICATION_METHODS = [
  ["spoken", "Spoken words"],
  ["written", "Written words"],
  ["gesture_or_sign", "Sign or gesture"],
  ["communication_aid", "Communication aid or device"],
  ["supported_communication", "Supported communication"],
  ["familiar_person_assistance", "Help from a familiar person"],
  ["observable_expression", "Observable facial or body expression"],
  ["other", "Another method"],
  ["not_recorded", "Not recorded"],
] as const;
const COMMUNICATION_CERTAINTIES = [
  ["clear", "Meaning was clear"],
  ["uncertain", "Meaning was uncertain"],
  ["not_assessed", "Meaning was not assessed"],
] as const;
function displayDate(value?: string | null): string {
  if (!value) return "Not recorded";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

function voiceStatusLabel(status?: string | null): string {
  switch (status) {
    case "accepted":
    case "caregiver_reviewed":
      return "Caregiver reviewed";
    case "reported":
      return "Not reviewed yet";
    case "review_required":
      return "Needs review";
    case "rejected":
      return "Not added to current care information";
    case "superseded":
      return "Replaced by a correction";
    case "withdrawn":
    case "retracted":
      return "Withdrawn";
    default:
      return "Status unavailable";
  }
}

function reviewWindowStatus(entry: VoiceEntry): string {
  if (entry.freshness_status === "not_reviewed") {
    return "A caregiver has not reviewed this report as a current care detail.";
  }
  if (entry.freshness_status === "needs_confirmation") {
    return "The review date has passed. Check this information before relying on it as current.";
  }
  if (entry.freshness_status === "historical") {
    return "This is part of the care history, not a current care detail.";
  }
  const days = Number(entry.review_after_days || 0);
  if (entry.freshness_status === "within_review_window" && entry.reviewed_at && days > 0) {
    const date = new Date(entry.reviewed_at);
    if (!Number.isNaN(date.getTime())) {
      const due = new Date(date.getTime() + days * 86400000);
      return `Caregiver reviewed. Consider checking again by ${due.toLocaleDateString()}.`;
    }
  }
  return entry.freshness_explanation || "The review date could not be checked.";
}

export default function PersonVoicePanel({ personId }: { personId: string }) {
  const [entries, setEntries] = useState<VoiceEntry[]>([]);
  const [content, setContent] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number][0]>("personal_preferences");
  const [sourceKind, setSourceKind] = useState<(typeof SOURCES)[number][0]>("caregiver_observation");
  const [communicationMethod, setCommunicationMethod] = useState<(typeof COMMUNICATION_METHODS)[number][0]>("not_recorded");
  const [communicationCertainty, setCommunicationCertainty] = useState<(typeof COMMUNICATION_CERTAINTIES)[number][0]>("not_assessed");
  const [supportUsed, setSupportUsed] = useState("");
  const [contributor, setContributor] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [reviewAfterDays, setReviewAfterDays] = useState("90");
  const [decisionUnderConsideration, setDecisionUnderConsideration] = useState("");
  const [decisionParticipation, setDecisionParticipation] = useState("unable_to_determine");
  const [decisionOutcome, setDecisionOutcome] = useState("not_recorded");
  const [decisionRelation, setDecisionRelation] = useState("not_assessed");
  const [personExpression, setPersonExpression] = useState("");
  const [decisionRationale, setDecisionRationale] = useState("");
  const [unresolvedQuestions, setUnresolvedQuestions] = useState("");
  const [correcting, setCorrecting] = useState<VoiceEntry | null>(null);
  const [correctionReason, setCorrectionReason] = useState("");
  const [correctionUnderstandingConfirmed, setCorrectionUnderstandingConfirmed] = useState(false);
  const [historyCursor, setHistoryCursor] = useState<{ recorded_at: string; id: string } | null>(null);
  const [hasMoreEntries, setHasMoreEntries] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [withdrawReasons, setWithdrawReasons] = useState<Record<string, string>>({});
  const [reviewWindows, setReviewWindows] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const requestVersion = useRef(0);
  const activePersonId = useRef(personId);
  const decisionRequestKey = useRef<string | null>(null);
  const decisionRequestFingerprint = useRef<string | null>(null);

  const PAGE_SIZE = 50;
  const load = useCallback(async () => {
    if (!personId) return;
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE + 1), field_prefix: "persons_voice." });
      const [result, freshnessResult] = await Promise.all([
        getJSON(`/care-continuity/assertions/${encodeURIComponent(personId)}?${params.toString()}`),
        getJSON(`/care-continuity/freshness/${encodeURIComponent(personId)}?limit=200&field_prefix=persons_voice.`).catch(() => []),
      ]);
      if (requestVersion.current !== version) return;
      const rows = Array.isArray(result) ? result as VoiceEntry[] : [];
      const freshnessRows = Array.isArray(freshnessResult) ? freshnessResult as Array<{ assertion_id: string; status: string; explanation?: string; reviewed_at?: string | null }> : [];
      const freshnessById = new Map(freshnessRows.map((item) => [item.assertion_id, item]));
      const page = rows.slice(0, PAGE_SIZE).map((entry) => {
        const freshness = freshnessById.get(entry.id);
        return { ...entry, freshness_status: freshness?.status || null, freshness_explanation: freshness?.explanation || null, reviewed_at: freshness?.reviewed_at || null };
      });
      setEntries(page);
      const last = page[page.length - 1];
      setHistoryCursor(last?.recorded_at ? { recorded_at: last.recorded_at, id: last.id } : null);
      setHasMoreEntries(rows.length > PAGE_SIZE);
    } catch (err) {
      if (requestVersion.current !== version) return;
      setError(err instanceof Error ? err.message : "Person’s Voice could not be loaded.");
    } finally {
      if (requestVersion.current === version) setLoading(false);
    }
  }, [personId]);

  const loadMore = useCallback(async () => {
    if (!personId || !historyCursor || loadingMore) return;
    const version = requestVersion.current;
    setLoadingMore(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE + 1),
        field_prefix: "persons_voice.",
        before_recorded_at: historyCursor.recorded_at,
        before_id: historyCursor.id,
      });
      const freshnessParams = new URLSearchParams({
        limit: String(PAGE_SIZE + 1),
        field_prefix: "persons_voice.",
        before_recorded_at: historyCursor.recorded_at,
        before_id: historyCursor.id,
      });
      const [result, freshnessResult] = await Promise.all([
        getJSON(`/care-continuity/assertions/${encodeURIComponent(personId)}?${params.toString()}`),
        getJSON(`/care-continuity/freshness/${encodeURIComponent(personId)}?${freshnessParams.toString()}`).catch(() => []),
      ]);
      if (requestVersion.current !== version) return;
      const rows = Array.isArray(result) ? result as VoiceEntry[] : [];
      const freshnessRows = Array.isArray(freshnessResult) ? freshnessResult as Array<{ assertion_id: string; status: string; explanation?: string; reviewed_at?: string | null }> : [];
      const freshnessById = new Map(freshnessRows.map((item) => [item.assertion_id, item]));
      const page = rows.slice(0, PAGE_SIZE).map((entry) => {
        const freshness = freshnessById.get(entry.id);
        return { ...entry, freshness_status: freshness?.status || null, freshness_explanation: freshness?.explanation || null, reviewed_at: freshness?.reviewed_at || null };
      });
      setEntries((current) => [...current, ...page]);
      const last = page[page.length - 1];
      setHistoryCursor(last?.recorded_at ? { recorded_at: last.recorded_at, id: last.id } : null);
      setHasMoreEntries(rows.length > PAGE_SIZE);
    } catch (err) {
      if (requestVersion.current !== version) return;
      setError(err instanceof Error ? err.message : "Older Person’s Voice entries could not be loaded.");
    } finally {
      if (requestVersion.current === version) setLoadingMore(false);
    }
  }, [personId, historyCursor, loadingMore]);

  useEffect(() => {
    activePersonId.current = personId;
    decisionRequestKey.current = null;
    decisionRequestFingerprint.current = null;
    setSaving(false);
    setEntries([]);
    setHistoryCursor(null);
    setHasMoreEntries(false);
    setLoadingMore(false);
    setWithdrawReasons({});
    setReviewWindows({});
    setContent("");
    setCorrecting(null);
    setCorrectionReason("");
    setDecisionUnderConsideration("");
    setDecisionParticipation("unable_to_determine");
    setDecisionOutcome("not_recorded");
    setDecisionRelation("not_assessed");
    setPersonExpression("");
    setDecisionRationale("");
    setUnresolvedQuestions("");
    setError(null);
    setNotice(null);
    void load();
    return () => { requestVersion.current += 1; };
  }, [load]);

  const resetForm = () => { setContent(""); setContributor(""); setEventDate(""); setReviewAfterDays("90"); setCorrectionReason(""); setCorrectionUnderstandingConfirmed(false); setCommunicationMethod("not_recorded"); setCommunicationCertainty("not_assessed"); setSupportUsed(""); setDecisionUnderConsideration(""); setDecisionParticipation("unable_to_determine"); setDecisionOutcome("not_recorded"); setDecisionRelation("not_assessed"); setPersonExpression(""); setDecisionRationale(""); setUnresolvedQuestions(""); decisionRequestKey.current = null; decisionRequestFingerprint.current = null; setCorrecting(null); };
  const save = async () => {
    const scope = personId;
    const text = content.trim();
    if (sourceKind === "historical_person_statement" && !eventDate) {
      setError("Add when the person made this historical statement. Do not present an undated past statement as current.");
      return;
    }
    if (["direct_expression", "historical_person_statement"].includes(sourceKind)
      && communicationMethod === "familiar_person_assistance" && !supportUsed.trim()) {
      setError("Describe how the familiar person helped the person communicate.");
      return;
    }
    if (category === "decision_participation" && decisionUnderConsideration.trim().length < 3) {
      setError("Describe the care decision being considered.");
      return;
    }
    if (category === "decision_participation" && ["direct_expression", "historical_person_statement"].includes(sourceKind)
      && ["expressed_choice", "asked_questions", "shared_preference", "declined"].includes(decisionParticipation)
      && !personExpression.trim()) {
      setError("Record what the person communicated, or choose an observation/report source.");
      return;
    }
    if (category === "decision_participation" && decisionParticipation === "no_response"
      && decisionOutcome === "decided" && decisionRelation === "consistent") {
      setError("A decision cannot be described as reflecting the person's wishes when no response was recorded.");
      return;
    }
    if (category !== "decision_participation" && !text) {
      setError("Write what was expressed, observed or reported before saving.");
      return;
    }
    if (correcting && correctionReason.trim().length < 8) {
      setError("Explain what needed correcting (at least 8 characters).");
      return;
    }
    setSaving(true); setError(null); setNotice(null);
    try {
      if (correcting) {
        await postJSON(`/care-continuity/person-voice/${encodeURIComponent(correcting.id)}/corrections`, {
          asserted_value: category === "decision_participation"
            ? `Decision considered: ${decisionUnderConsideration.trim()}. Participation: ${decisionParticipation.replaceAll("_", " ")}. Outcome: ${decisionOutcome.replaceAll("_", " ")}.`
            : text,
          category,
          source_kind: sourceKind,
          ...(category === "decision_participation" ? {
            decision_under_consideration: decisionUnderConsideration.trim(),
            decision_context: text || null,
            participation: decisionParticipation,
            person_expression: personExpression.trim() || null,
            outcome: decisionOutcome,
            relationship_to_wishes: decisionRelation,
            rationale: decisionRationale.trim() || null,
            unresolved_questions: unresolvedQuestions.trim() || null,
          } : {}),
          contributor_label: contributor.trim() || null,
          communication_method: ["direct_expression", "historical_person_statement"].includes(sourceKind) && communicationMethod !== "not_recorded" ? communicationMethod : null,
          communication_certainty: ["direct_expression", "historical_person_statement"].includes(sourceKind) ? communicationCertainty : null,
          support_used: ["direct_expression", "historical_person_statement"].includes(sourceKind) ? supportUsed.trim() || null : null,
          event_time_text: eventDate || null,
          review_after_days: category === "decision_participation" ? null : Number(reviewAfterDays),
          correction_reason: correctionReason.trim(),
          understanding_confirmed: correctionUnderstandingConfirmed,
          expected_assertion_status: correcting.assertion_status || "reported",
          expected_asserted_value: correcting.asserted_value || correcting.source_text || "",
        });
      } else if (category === "decision_participation") {
        const decisionPayload = {
          decision_under_consideration: decisionUnderConsideration.trim(),
          decision_context: text || null,
          source_kind: sourceKind,
          contributor_label: contributor.trim() || null,
          participation: decisionParticipation,
          person_expression: personExpression.trim() || null,
          communication_method: ["direct_expression", "historical_person_statement"].includes(sourceKind) && communicationMethod !== "not_recorded" ? communicationMethod : null,
          communication_certainty: ["direct_expression", "historical_person_statement"].includes(sourceKind) ? communicationCertainty : null,
          support_provided: ["direct_expression", "historical_person_statement"].includes(sourceKind) ? supportUsed.trim() || null : null,
          outcome: decisionOutcome,
          relationship_to_wishes: decisionRelation,
          rationale: decisionRationale.trim() || null,
          unresolved_questions: unresolvedQuestions.trim() || null,
          event_time_text: eventDate || null,
        };
        const fingerprint = JSON.stringify(decisionPayload);
        if (!decisionRequestKey.current || decisionRequestFingerprint.current !== fingerprint) {
          decisionRequestKey.current = crypto.randomUUID();
          decisionRequestFingerprint.current = fingerprint;
        }
        await postJSON("/care-continuity/person-voice/decisions", {
          ...decisionPayload,
          request_key: decisionRequestKey.current,
        });
      } else {
        await postJSON("/care-continuity/assertions", {
          subject_type: "person", subject_id: personId, field: `persons_voice.${category}`,
          assertion_kind: "current_state", asserted_value: text, source_text: text,
          source_label: "Person’s Voice",
          source_context: {
            kind: "persons_voice", category, source_kind: sourceKind,
            contributor_label: contributor.trim() || null,
            communication_method: ["direct_expression", "historical_person_statement"].includes(sourceKind) && communicationMethod !== "not_recorded" ? communicationMethod : null,
            communication_certainty: ["direct_expression", "historical_person_statement"].includes(sourceKind) ? communicationCertainty : null,
            support_used: ["direct_expression", "historical_person_statement"].includes(sourceKind) ? supportUsed.trim() || null : null,
          },
          event_time_text: eventDate || null,
          review_after_days: Number(reviewAfterDays),
          epistemic_state: sourceKind === "caregiver_interpretation" ? "uncertain" : "reported",
        });
      }
      if (activePersonId.current !== scope) return;
      const wasCorrection = Boolean(correcting);
      resetForm();
      setNotice(wasCorrection ? "Correction saved. The earlier entry is now marked as superseded, with its history retained." : "Saved to Person’s Voice.");
      window.dispatchEvent(new Event("careRecordUpdated"));
      await load();
    } catch (err) {
      if (activePersonId.current !== scope) return;
      setError(err instanceof Error ? err.message : "Person’s Voice could not be saved.");
    } finally {
      if (activePersonId.current === scope) setSaving(false);
    }
  };
  const beginCorrection = (entry: VoiceEntry) => {
    setCorrecting(entry); setCorrectionUnderstandingConfirmed(false); setContent(entry.asserted_value || entry.source_text || "");
    setCategory((entry.source_context?.category as (typeof CATEGORIES)[number][0]) || "personal_preferences");
    setSourceKind((entry.source_context?.source_kind as (typeof SOURCES)[number][0]) || "caregiver_observation");
    setContributor(entry.source_context?.contributor_label || ""); setEventDate(entry.event_time_text || ""); setCorrectionReason("");
    setDecisionUnderConsideration(entry.source_context?.decision_under_consideration || "");
    setDecisionParticipation(entry.source_context?.participation || "unable_to_determine");
    setDecisionOutcome(entry.source_context?.outcome || "not_recorded");
    setDecisionRelation(entry.source_context?.relationship_to_wishes || "not_assessed");
    setPersonExpression(entry.source_context?.person_expression || "");
    setDecisionRationale(entry.source_context?.rationale || "");
    setUnresolvedQuestions(entry.source_context?.unresolved_questions || "");
    setCommunicationMethod((entry.source_context?.communication_method as (typeof COMMUNICATION_METHODS)[number][0]) || "not_recorded");
    setCommunicationCertainty((entry.source_context?.communication_certainty as (typeof COMMUNICATION_CERTAINTIES)[number][0]) || "not_assessed");
    setSupportUsed(entry.source_context?.support_used || entry.source_context?.support_provided || "");
    setError(null); setNotice(null);
  };
  const markReviewed = async (entry: VoiceEntry) => {
    const scope = personId;
    const reviewDays = Number(reviewWindows[entry.id] || 90);
    if (![30, 90, 180, 365].includes(reviewDays)) {
      setError("Choose a valid review window.");
      return;
    }
    setSaving(true); setError(null); setNotice(null);
    try {
      await patchJSON(`/care-continuity/assertions/${encodeURIComponent(entry.id)}/status`, {
        assertion_status: "accepted",
        expected_assertion_status: entry.assertion_status || "reported",
        expected_asserted_value: entry.asserted_value || "",
        expected_review_after_days: entry.review_after_days ?? null,
        review_after_days: reviewDays,
        force_review: true,
      });
      if (activePersonId.current !== scope) return;
      setNotice("Caregiver review saved. This does not verify the report, establish the person's current wishes, or resolve conflicting accounts.");
      window.dispatchEvent(new Event("careRecordUpdated"));
      await load();
    } catch (err) {
      if (activePersonId.current !== scope) return;
      setError(err instanceof Error ? err.message : "This Person's Voice entry could not be reviewed.");
    } finally {
      if (activePersonId.current === scope) setSaving(false);
    }
  };

  const withdraw = async (entry: VoiceEntry) => {
    const scope = personId;
    const reason = (withdrawReasons[entry.id] || "").trim();
    if (reason.length < 8) { setError("Add a withdrawal reason of at least 8 characters."); return; }
    setSaving(true); setError(null);
    try {
      await patchJSON(`/care-continuity/assertions/${encodeURIComponent(entry.id)}/status`, {
        assertion_status: "withdrawn", expected_assertion_status: entry.assertion_status || "reported", reason,
      });
      if (activePersonId.current !== scope) return;
      setWithdrawReasons((current) => ({ ...current, [entry.id]: "" }));
      setNotice("Entry withdrawn. Its history is retained."); await load();
    } catch (err) {
      if (activePersonId.current !== scope) return;
      setError(err instanceof Error ? err.message : "This entry could not be withdrawn.");
    } finally {
      if (activePersonId.current === scope) setSaving(false);
    }
  };

  return <section className="space-y-4" aria-label="Person’s Voice written record">
    <div className="space-y-2">
      <label className="block text-sm font-medium" htmlFor="person-voice-content">What would you like to record?</label>
      <textarea id="person-voice-content" value={content} onChange={(event) => setContent(event.target.value)} rows={4} maxLength={5000} className="w-full rounded-lg border p-3" placeholder={category === "decision_participation" ? "Optional context: what was happening and what support was available?" : "For example: She prefers breakfast after getting dressed. She becomes uncomfortable when rushed."} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">Category
          <select disabled={Boolean(correcting)} className="mt-1 w-full rounded-lg border p-2 disabled:opacity-60" value={category} onChange={(event) => setCategory(event.target.value as typeof category)}>
            {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <p className="mt-1 text-xs leading-5 text-gray-600">{CATEGORY_GUIDANCE[category]}</p>
        </label>
        <label className="block text-sm">Where did this information come from?
          <select className="mt-1 w-full rounded-lg border p-2" value={sourceKind} onChange={(event) => {
            const next = event.target.value as typeof sourceKind;
            setSourceKind(next);
            if (!["direct_expression", "historical_person_statement"].includes(next)) { setCommunicationMethod("not_recorded"); setCommunicationCertainty("not_assessed"); setSupportUsed(""); setPersonExpression(""); }
          }}>
            {SOURCES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="block text-sm">Who contributed this information? <span className="font-normal text-muted-foreground">(optional)</span>
          <input className="mt-1 w-full rounded-lg border p-2" value={contributor} onChange={(event) => setContributor(event.target.value)} maxLength={160} placeholder="Name or relationship" />
        </label>
        <label className="block text-sm">When was this expressed, observed or reported? {sourceKind === "historical_person_statement" ? <span className="font-normal text-amber-700">(required for a historical statement)</span> : <span className="font-normal text-muted-foreground">(optional)</span>}
          <input className="mt-1 w-full rounded-lg border p-2" type="date" required={sourceKind === "historical_person_statement"} value={eventDate} onChange={(event) => setEventDate(event.target.value)} />
        </label>
      </div>
      {category !== "decision_participation" && <label className="block text-sm">When should this information be checked again?
        <select className="mt-1 w-full rounded-lg border p-2" value={reviewAfterDays} onChange={(event) => setReviewAfterDays(event.target.value)}>
          <option value="30">In 30 days</option>
          <option value="90">In 90 days</option>
          <option value="180">In 6 months</option>
          <option value="365">In 1 year</option>
          <option value="730">In 2 years</option>
        </select>
        <p className="mt-1 text-xs text-gray-600">This does not automatically expire the entry. It tells SolenOS when to ask for a fresh check.</p>
      </label>}
      {category === "decision_participation" && <div className="grid gap-3 sm:grid-cols-2 rounded-lg border p-3">
        <label className="block text-sm sm:col-span-2">What care decision was being considered?
          <input className="mt-1 w-full rounded-lg border p-2" value={decisionUnderConsideration} onChange={(event) => setDecisionUnderConsideration(event.target.value)} maxLength={1000} placeholder="For example: Whether to change the morning routine" />
        </label>
        <label className="block text-sm">How did the person participate?
          <select className="mt-1 w-full rounded-lg border p-2" value={decisionParticipation} onChange={(event) => {
            const next = event.target.value;
            setDecisionParticipation(next);
            if (!["expressed_choice", "asked_questions", "shared_preference", "declined"].includes(next)) setPersonExpression("");
          }}>
            <option value="expressed_choice">Expressed a choice</option>
            <option value="asked_questions">Asked questions</option>
            <option value="shared_preference">Shared a preference</option>
            <option value="declined">Declined</option>
            <option value="no_response">No response was recorded</option>
            <option value="not_involved">Was not involved</option>
            <option value="unable_to_determine">Could not tell</option>
          </select>
        </label>
        <label className="block text-sm">What happened with the decision?
          <select className="mt-1 w-full rounded-lg border p-2" value={decisionOutcome} onChange={(event) => setDecisionOutcome(event.target.value)}>
            <option value="considering">Still being considered</option>
            <option value="decided">A decision was made</option>
            <option value="deferred">Decision deferred</option>
            <option value="not_recorded">Not recorded</option>
          </select>
        </label>
        <label className="block text-sm sm:col-span-2">How does this relate to a recorded wish?
          <select className="mt-1 w-full rounded-lg border p-2" value={decisionRelation} onChange={(event) => setDecisionRelation(event.target.value)}>
            <option value="not_assessed">Not checked</option>
            <option value="consistent">Reported as matching a recorded wish</option>
            <option value="partly_consistent">Reported as partly matching a recorded wish</option>
            <option value="not_consistent">Reported as not matching a recorded wish</option>
            <option value="unknown">Unknown</option>
          </select>
        </label>
        {["direct_expression", "historical_person_statement"].includes(sourceKind) && ["expressed_choice", "asked_questions", "shared_preference", "declined"].includes(decisionParticipation) ? <label className="block text-sm sm:col-span-2">What did the person communicate? <span className="font-normal text-muted-foreground">(only if their expression was clear)</span>
          <textarea className="mt-1 w-full rounded-lg border p-2" rows={2} maxLength={2000} value={personExpression} onChange={(event) => setPersonExpression(event.target.value)} placeholder="Record their words or clearly communicated choice. Leave blank if none was established." />
        </label> : <p className="text-xs text-muted-foreground sm:col-span-2">Do not attribute words or a preference to the person for this source. Record only what was observed or reported.</p>}
        <label className="block text-sm">Why was this outcome reached? <span className="font-normal text-muted-foreground">(optional)</span>
          <textarea className="mt-1 w-full rounded-lg border p-2" rows={2} maxLength={2000} value={decisionRationale} onChange={(event) => setDecisionRationale(event.target.value)} />
        </label>
        <label className="block text-sm">What remains unresolved? <span className="font-normal text-muted-foreground">(optional)</span>
          <textarea className="mt-1 w-full rounded-lg border p-2" rows={2} maxLength={2000} value={unresolvedQuestions} onChange={(event) => setUnresolvedQuestions(event.target.value)} />
        </label>
        <p className="text-xs text-muted-foreground sm:col-span-2">A recorded decision does not prove consent, agreement or decision-making capacity. Silence, no response or a gesture without an established meaning must not be treated as assent.</p>
      </div>}
      {["direct_expression", "historical_person_statement"].includes(sourceKind) && <div className="grid gap-3 sm:grid-cols-2 rounded-lg border p-3">
        <label className="block text-sm">How did the person communicate?
          <select className="mt-1 w-full rounded-lg border p-2" value={communicationMethod} onChange={(event) => setCommunicationMethod(event.target.value as typeof communicationMethod)}>
            {COMMUNICATION_METHODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="block text-sm">How certain was the meaning?
          <select className="mt-1 w-full rounded-lg border p-2" value={communicationCertainty} onChange={(event) => setCommunicationCertainty(event.target.value as typeof communicationCertainty)}>
            {COMMUNICATION_CERTAINTIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="block text-sm">What support helped them communicate? <span className="font-normal text-muted-foreground">(optional)</span>
          <input className="mt-1 w-full rounded-lg border p-2" value={supportUsed} onChange={(event) => setSupportUsed(event.target.value)} maxLength={500} placeholder="For example, a familiar person, picture choices or extra time" />
        </label>
        <p className="text-xs text-muted-foreground sm:col-span-2">Record the communication method and how certain its meaning was. A gesture or facial expression is not automatically a clear choice or agreement. This is a caregiver-recorded account, not an audio recording or a verified word-for-word quote.</p>
      </div>}
      <p className="text-xs text-muted-foreground">The date is optional. SolenOS records when the entry is saved separately. An interpretation remains an interpretation; it is not presented as the person’s confirmed words.</p>
      {correcting && <label className="block text-sm">What needed correcting?
        <textarea className="mt-1 w-full rounded-lg border p-2" value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} rows={2} maxLength={1000} placeholder="Explain why the earlier entry needs to be replaced." />
      </label>}
      {correcting && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={correctionUnderstandingConfirmed} onChange={(event) => setCorrectionUnderstandingConfirmed(event.target.checked)} className="mt-1" />I reviewed the original and corrected wording. I want to replace the existing Person's Voice entry with this correction.</label>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={saving || Boolean(correcting && !correctionUnderstandingConfirmed)} onClick={() => void save()} className="rounded-lg border px-4 py-2 disabled:opacity-50">{saving ? "Saving…" : correcting ? "Save correction" : "Save entry"}</button>
        {correcting && <button type="button" disabled={saving} onClick={resetForm} className="rounded-lg border px-4 py-2">Cancel correction</button>}
      </div>
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    <div className="space-y-3">
      <h4 className="font-medium">Recorded entries</h4>
      {loading ? <p role="status" className="text-sm">Loading written records…</p> :
        entries.length === 0 ? <p className="text-sm text-muted-foreground">No Person’s Voice entries have been recorded yet.</p> :
        entries.map((entry) => {
          const context = entry.source_context || {};
          const categoryLabel = CATEGORIES.find(([value]) => value === context.category)?.[1] || "Person’s Voice";
          const sourceLabel = SOURCES.find(([value]) => value === context.source_kind)?.[1] || "Source not specified";
          const status = entry.assertion_status || "reported";
          const canCorrect = ["reported", "review_required", "accepted", "caregiver_reviewed"].includes(status);
          const canWithdraw = ["reported", "accepted", "caregiver_reviewed"].includes(status);
          return <article key={entry.id} className="rounded-lg border p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{categoryLabel}</strong><span className="text-xs">{voiceStatusLabel(status)}</span></div>
            {entry.assertion_kind === "current_state" && <p className="text-xs text-muted-foreground">{reviewWindowStatus(entry)}</p>}
            <p className="whitespace-pre-wrap text-sm">{entry.asserted_value || entry.source_text}</p>
            {context.record_kind === "care_decision_participation" && <div className="rounded-md bg-muted/40 p-3 text-xs space-y-1">
              <p><strong>Decision considered:</strong> {context.decision_under_consideration || "Not recorded"}</p>
              <p><strong>How the person took part:</strong> {caregiverStatusLabel(context.participation || "not_recorded")}</p>
              {context.person_expression && <p><strong>Person's expression:</strong> {context.person_expression}</p>}
              {(context.support_provided || context.support_used) && <p><strong>Communication support:</strong> {context.support_provided || context.support_used}</p>}
              <p><strong>What happened with the decision:</strong> {caregiverStatusLabel(context.outcome || "not_recorded")}</p>
              <p><strong>How this relates to what the person wants:</strong> {caregiverStatusLabel(context.relationship_to_wishes || "not_assessed")}</p>
              {context.decision_context && <p><strong>Context:</strong> {context.decision_context}</p>}
              {context.rationale && <p><strong>Rationale:</strong> {context.rationale}</p>}
              {context.unresolved_questions && <p><strong>Unresolved:</strong> {context.unresolved_questions}</p>}
              <p className="text-amber-800">This record does not establish consent or agreement. Silence or lack of response is not treated as assent.</p>
            </div>}
            <p className="text-xs text-muted-foreground">{sourceLabel}{context.contributor_label ? ` · ${context.contributor_label}` : ""}{context.communication_method && context.communication_method !== "not_recorded" ? ` · ${COMMUNICATION_METHODS.find(([value]) => value === context.communication_method)?.[1] || "Communication method recorded"}` : ""}{context.communication_certainty ? ` · Meaning: ${COMMUNICATION_CERTAINTIES.find(([value]) => value === context.communication_certainty)?.[1] || context.communication_certainty}` : ""}{(context.support_used || context.support_provided) ? ` · Support: ${context.support_used || context.support_provided}` : ""} · Event date: {entry.event_time_text || "Not recorded"}{entry.review_after_days ? ` · Check again every ${entry.review_after_days} days` : ""} · Saved: {displayDate(entry.recorded_at)}</p>
            {context.source_kind === "direct_expression" && <p className="text-xs text-amber-800">A caregiver recorded this as an expression from the person. The wording has not been verified as exact, and it has not been confirmed as the person’s current wish or preference.</p>}
            {context.source_kind === "historical_person_statement" && <p className="text-xs text-amber-800">This is a historical statement attributed to the person at an earlier time. It is not automatically treated as their current wish or preference.</p>}
            {(canCorrect || canWithdraw) && <div className="space-y-2">
              {canCorrect && <button type="button" disabled={saving} onClick={() => beginCorrection(entry)} className="rounded border px-3 py-1 text-xs disabled:opacity-50">Correct this entry</button>}
              {entry.assertion_kind === "current_state" && canCorrect && <>
                <label className="block text-xs">When should this be checked again?
                  <select className="mt-1 w-full rounded border p-2 text-sm" value={reviewWindows[entry.id] || ([30, 90, 180, 365].includes(Number(entry.review_after_days)) ? String(entry.review_after_days) : "90")} onChange={(event) => setReviewWindows((current) => ({ ...current, [entry.id]: event.target.value }))}>
                    <option value="30">In 30 days</option>
                    <option value="90">In 90 days</option>
                    <option value="180">In 6 months</option>
                    <option value="365">In 1 year</option>
                  </select>
                </label>
                <p className="text-xs text-muted-foreground">This sets a review window. It does not delete or automatically expire the entry, and it does not prove the information remains true.</p>
                <button type="button" disabled={saving} onClick={() => void markReviewed(entry)} className="rounded border px-3 py-1 text-xs disabled:opacity-50">Mark as reviewed</button>
              </>}
              {canWithdraw && <>
                <label className="block text-xs">Reason for withdrawal
                  <input className="mt-1 w-full rounded border p-2 text-sm" value={withdrawReasons[entry.id] || ""} onChange={(event) => setWithdrawReasons((current) => ({ ...current, [entry.id]: event.target.value }))} placeholder="Explain why this entry should be withdrawn" maxLength={1000} />
                </label>
                <button type="button" disabled={saving} onClick={() => void withdraw(entry)} className="rounded border px-3 py-1 text-xs disabled:opacity-50">Withdraw entry</button>
              </>}
            </div>}
          </article>;
        })}
    </div>
      {hasMoreEntries && <button type="button" disabled={loadingMore || loading} onClick={() => void loadMore()} className="rounded-lg border px-4 py-2 text-sm disabled:opacity-50">
        {loadingMore ? "Loading older entries…" : "Load older entries"}
      </button>}
  </section>;
}
