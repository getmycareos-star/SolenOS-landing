"use client";

import { useCallback, useEffect, useState } from "react";
import { getJSON, postJSON, patchJSON } from "@/api/client";

type VoiceEntry = {
  id: string;
  asserted_value?: string;
  source_text?: string | null;
  assertion_status?: string | null;
  event_time_text?: string | null;
  recorded_at?: string | null;
  source_context?: { kind?: string; category?: string; source_kind?: string; contributor_label?: string } | null;
};

const CATEGORIES = [
  ["personal_preferences", "Personal preferences"],
  ["expressed_wishes", "Expressed wishes"],
  ["communication", "Communication"],
  ["decision_participation", "Decision participation"],
  ["comfort_distress", "Comfort and distress"],
] as const;
const SOURCES = [
  ["direct_expression", "The person said or expressed this"],
  ["caregiver_observation", "I observed this"],
  ["caregiver_interpretation", "This is my interpretation"],
  ["third_party_report", "Someone else reported this"],
] as const;
function displayDate(value?: string | null): string {
  if (!value) return "Not recorded";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

export default function PersonVoicePanel({ personId }: { personId: string }) {
  const [entries, setEntries] = useState<VoiceEntry[]>([]);
  const [content, setContent] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number][0]>("personal_preferences");
  const [sourceKind, setSourceKind] = useState<(typeof SOURCES)[number][0]>("caregiver_observation");
  const [contributor, setContributor] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [correcting, setCorrecting] = useState<VoiceEntry | null>(null);
  const [withdrawReasons, setWithdrawReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!personId) return;
    setLoading(true);
    setError(null);
    try {
      const result = await getJSON(`/care-continuity/assertions/${encodeURIComponent(personId)}?limit=100`);
      const rows = Array.isArray(result) ? result as VoiceEntry[] : [];
      setEntries(rows.filter((item) => item.source_context?.kind === "persons_voice"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Person’s Voice could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [personId]);
  useEffect(() => { void load(); }, [load]);

  const resetForm = () => { setContent(""); setContributor(""); setEventDate(""); setCorrecting(null); };
  const save = async () => {
    const text = content.trim();
    if (!text) { setError("Write what was expressed, observed or reported before saving."); return; }
    setSaving(true); setError(null); setNotice(null);
    try {
      await postJSON("/care-continuity/assertions", {
        subject_type: "person", subject_id: personId, field: `persons_voice.${category}`,
        assertion_kind: "current_state", asserted_value: text, source_text: text,
        source_label: "Person’s Voice",
        source_context: {
          kind: "persons_voice", category, source_kind: sourceKind,
          contributor_label: contributor.trim() || null,
          ...(correcting ? { supersedes_assertion_id: correcting.id } : {}),
        },
        event_time_text: eventDate || null,
        epistemic_state: sourceKind === "caregiver_interpretation" ? "uncertain" : "reported",
      });
      const wasCorrection = Boolean(correcting);
      resetForm();
      setNotice(wasCorrection ? "Correction saved. The earlier entry remains in the record history." : "Saved to Person’s Voice.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Person’s Voice could not be saved.");
    } finally { setSaving(false); }
  };
  const beginCorrection = (entry: VoiceEntry) => {
    setCorrecting(entry); setContent(entry.asserted_value || entry.source_text || "");
    setCategory((entry.source_context?.category as (typeof CATEGORIES)[number][0]) || "personal_preferences");
    setSourceKind((entry.source_context?.source_kind as (typeof SOURCES)[number][0]) || "caregiver_observation");
    setContributor(entry.source_context?.contributor_label || ""); setEventDate(entry.event_time_text || "");
    setError(null); setNotice(null);
  };
  const withdraw = async (entry: VoiceEntry) => {
    const reason = (withdrawReasons[entry.id] || "").trim();
    if (reason.length < 8) { setError("Add a withdrawal reason of at least 8 characters."); return; }
    setSaving(true); setError(null);
    try {
      await patchJSON(`/care-continuity/assertions/${encodeURIComponent(entry.id)}/status`, {
        assertion_status: "withdrawn", expected_assertion_status: entry.assertion_status || "reported", reason,
      });
      setWithdrawReasons((current) => ({ ...current, [entry.id]: "" }));
      setNotice("Entry withdrawn. Its history is retained."); await load();
    } catch (err) { setError(err instanceof Error ? err.message : "This entry could not be withdrawn."); }
    finally { setSaving(false); }
  };

  return <section className="space-y-4" aria-label="Person’s Voice written record">
    <div className="space-y-2">
      <label className="block text-sm font-medium" htmlFor="person-voice-content">What would you like to record?</label>
      <textarea id="person-voice-content" value={content} onChange={(event) => setContent(event.target.value)} rows={4} maxLength={5000} className="w-full rounded-lg border p-3" placeholder="For example: She prefers breakfast after getting dressed. She becomes uncomfortable when rushed." />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">Category
          <select className="mt-1 w-full rounded-lg border p-2" value={category} onChange={(event) => setCategory(event.target.value as typeof category)}>
            {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="block text-sm">Where did this information come from?
          <select className="mt-1 w-full rounded-lg border p-2" value={sourceKind} onChange={(event) => setSourceKind(event.target.value as typeof sourceKind)}>
            {SOURCES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="block text-sm">Who supplied it? <span className="font-normal text-muted-foreground">(optional)</span>
          <input className="mt-1 w-full rounded-lg border p-2" value={contributor} onChange={(event) => setContributor(event.target.value)} maxLength={160} placeholder="Name or relationship" />
        </label>
        <label className="block text-sm">When was this expressed, observed or reported? <span className="font-normal text-muted-foreground">(optional)</span>
          <input className="mt-1 w-full rounded-lg border p-2" type="date" value={eventDate} onChange={(event) => setEventDate(event.target.value)} />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">The date is optional. SolenOS records when the entry is saved separately. An interpretation remains an interpretation; it is not presented as the person’s confirmed words.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={saving} onClick={() => void save()} className="rounded-lg border px-4 py-2 disabled:opacity-50">{saving ? "Saving…" : correcting ? "Save correction" : "Save entry"}</button>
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
          return <article key={entry.id} className="rounded-lg border p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{categoryLabel}</strong><span className="text-xs">{status.replaceAll("_", " ")}</span></div>
            <p className="whitespace-pre-wrap text-sm">{entry.asserted_value || entry.source_text}</p>
            <p className="text-xs text-muted-foreground">{sourceLabel}{context.contributor_label ? ` · ${context.contributor_label}` : ""} · Event date: {entry.event_time_text || "Not recorded"} · Saved: {displayDate(entry.recorded_at)}</p>
            {status !== "withdrawn" && status !== "superseded" && status !== "retracted" && <div className="space-y-2">
              <button type="button" onClick={() => beginCorrection(entry)} className="rounded border px-3 py-1 text-xs">Correct this entry</button>
              <label className="block text-xs">Reason for withdrawal
                <input className="mt-1 w-full rounded border p-2 text-sm" value={withdrawReasons[entry.id] || ""} onChange={(event) => setWithdrawReasons((current) => ({ ...current, [entry.id]: event.target.value }))} placeholder="Explain why this entry should be withdrawn" maxLength={1000} />
              </label>
              <button type="button" disabled={saving} onClick={() => void withdraw(entry)} className="rounded border px-3 py-1 text-xs disabled:opacity-50">Withdraw entry</button>
            </div>}
          </article>;
        })}
    </div>
  </section>;
}
