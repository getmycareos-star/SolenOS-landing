"use client";

import { useCallback, useEffect, useState } from "react";
import { HeartHandshake } from "lucide-react";
import { ensureAnonymousSession } from "@/api/client";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import {
  loadAdaptationProfile,
  saveAdaptationProfile,
  recordAdaptationEvent,
  loadFamilyCapacitySummary,
  loadAdaptationRevisions,
  restoreAdaptationRevision,
  type AdaptationBurdenReport,
  type PersistedAdaptationRevision,
  type PersistedAdaptationProfile,
  type FamilyCapacitySummary,
} from "@/lib/adaptation-engine/persistence";

const DEFAULT_PROFILE: PersistedAdaptationProfile = {
  version: 0,
  care_profile_version: 0,
  revision_version: 0,
  preferences: {},
  capacity_state: {},
  adaptation_state: {},
  updated_at: null,
};

export function CaregiverAdaptationCard() {
  const { show, render } = useToast();
  const [profile, setProfile] = useState(DEFAULT_PROFILE);
  const [capacity, setCapacity] = useState("unknown");
  const [sleep, setSleep] = useState("unknown");
  const [supportAvailable, setSupportAvailable] = useState("unknown");
  const [responseLength, setResponseLength] = useState<"short" | "standard" | "expanded">("standard");
  const [interactionDensity, setInteractionDensity] = useState<"reduced" | "standard" | "expanded">("standard");
  const [reminderTolerance, setReminderTolerance] = useState<"low" | "standard">("standard");
  const [burdenSource, setBurdenSource] = useState<AdaptationBurdenReport["source"] | "">("");
  const [burdenIntensity, setBurdenIntensity] = useState<"low" | "moderate" | "high">("moderate");
  const [family, setFamily] = useState<FamilyCapacitySummary | null>(null);
  const [revisions, setRevisions] = useState<PersistedAdaptationRevision[]>([]);
  const [feedback, setFeedback] = useState<"helpful" | "not_helpful" | "">("");
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      await ensureAnonymousSession();
      const [saved, familySummary, history] = await Promise.all([
        loadAdaptationProfile(),
        loadFamilyCapacitySummary().catch(() => null),
        loadAdaptationRevisions().catch(() => []),
      ]);
      setProfile(saved);
      const savedCapacity = saved.capacity_state.available_time;
      setCapacity(typeof savedCapacity === "string" ? savedCapacity : "unknown");
      setSleep(typeof saved.capacity_state.sleep === "string" ? saved.capacity_state.sleep : "unknown");
      setSupportAvailable(typeof saved.capacity_state.support_available === "string" ? saved.capacity_state.support_available : "unknown");
      setResponseLength(saved.preferences.response_length ?? "standard");
      setInteractionDensity(saved.preferences.interaction_density ?? "standard");
      setReminderTolerance(saved.preferences.reminder_tolerance ?? "standard");
      setFamily(familySummary);
      setRevisions(history);
    } catch {
      setError("We couldn't load your support preferences. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const restore = async (version: number) => {
    setSaving(true);
    setError("");
    try {
      const restored = await restoreAdaptationRevision(version, profile.version);
      setProfile(restored);
      const savedCapacity = restored.capacity_state.available_time;
      setCapacity(typeof savedCapacity === "string" ? savedCapacity : "unknown");
      setResponseLength(restored.preferences.response_length ?? "standard");
      setInteractionDensity(restored.preferences.interaction_density ?? "standard");
      setReminderTolerance(restored.preferences.reminder_tolerance ?? "standard");
      setRevisions(await loadAdaptationRevisions());
      show("Your earlier support preferences were restored.", "success");
    } catch {
      setError("We couldn't restore those preferences. Reload your settings and try again.");
      show("Your preferences weren't restored.", "error");
    } finally {
      setSaving(false);
    }
  };

  const sendFeedback = async (usefulness: "helpful" | "not_helpful") => {
    setFeedbackSaving(true);
    try {
      await recordAdaptationEvent({
        event_type: "adaptation_feedback",
        source: "caregiver_report",
        event_data: { usefulness },
      });
      setFeedback(usefulness);
      show("Thank you. Your feedback was saved.", "success");
    } catch {
      show("Your feedback couldn't be saved. You can try again later.", "error");
    } finally {
      setFeedbackSaving(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const next = await saveAdaptationProfile({
        version: profile.version,
        preferences: {
          ...profile.preferences,
          response_length: responseLength,
          interaction_density: interactionDensity,
          reminder_tolerance: reminderTolerance,
        },
        capacity_state: { ...profile.capacity_state, available_time: capacity, sleep, support_available: supportAvailable, self_reported: true },
        ...(burdenSource ? { burden_report: { source: burdenSource, intensity: burdenIntensity } } : {}),
      });
      setProfile(next);
      setRevisions(await loadAdaptationRevisions().catch(() => revisions));
      // Preferences, capacity check-ins, and an optional burden report are
      // committed together by the backend or not at all.
      setBurdenSource("");
      show("Your support preferences were saved.", "success");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      setError(message.includes("changed") || message.includes("409")
        ? "Your preferences changed in another session. Reload them before saving again."
        : "Your preferences weren't saved. Check your connection and try again.");
      show("Your preferences weren't saved.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mobile-settings-card" aria-labelledby="caregiver-adaptation-title">
      <h2 id="caregiver-adaptation-title" className="mobile-settings-card-title">
        <HeartHandshake size={16} aria-hidden /> Make SolenOS easier to use
      </h2>
      <p className="mobile-settings-hint">
        These optional choices help SolenOS adjust how it supports you. They do not change the care record or decide what is medically important.
      </p>
      {loading && <p className="mobile-settings-hint" role="status">Loading your support preferences…</p>}
      {error && <div className="mobile-settings-hint" role="alert"><p>{error}</p><Button variant="secondary" onClick={() => void load()} disabled={loading || saving}>Try again</Button></div>}
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">How much room do you have for caregiving right now?</span>
        <select className="mobile-settings-input" value={capacity} disabled={loading || saving} onChange={(event) => setCapacity(event.target.value)}>
          <option value="unknown">I'd rather not say</option>
          <option value="very_limited">Very little room right now</option>
          <option value="limited">Some room, but I'm stretched</option>
          <option value="some">I can manage most things</option>
          <option value="available">I have enough support and time</option>
        </select>
        <span className="mobile-settings-hint">This is your own report, not a score or a diagnosis. You can change it whenever things change.</span>
      </label>
      <details className="mobile-settings-row">
        <summary className="mobile-settings-label">Share a little more about your situation (optional)</summary>
        <div style={{ display: "grid", gap: "0.75rem", width: "100%", marginTop: "0.5rem" }}>
          <label className="mobile-settings-label">How has your sleep been?
            <select className="mobile-settings-input" value={sleep} disabled={loading || saving} onChange={(event) => setSleep(event.target.value)}>
              <option value="unknown">I'd rather not say</option>
              <option value="severely_disrupted">Very disrupted</option>
              <option value="disrupted">Somewhat disrupted</option>
              <option value="adequate">Getting enough rest</option>
            </select>
          </label>
          <label className="mobile-settings-label">How much help is available from other people?
            <select className="mobile-settings-input" value={supportAvailable} disabled={loading || saving} onChange={(event) => setSupportAvailable(event.target.value)}>
              <option value="unknown">I'm not sure / I'd rather not say</option>
              <option value="none">I have no regular help</option>
              <option value="limited">I have some help, but not enough</option>
              <option value="reliable">I have reliable help</option>
            </select>
          </label>
        </div>
        <p className="mobile-settings-hint">These answers are your own report. SolenOS will not assume that another family member is available unless they say so.</p>
      </details>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">How much detail should SolenOS show?</span>
        <select className="mobile-settings-input" value={responseLength} disabled={loading || saving} onChange={(event) => setResponseLength(event.target.value as typeof responseLength)}>
          <option value="short">Keep it short</option>
          <option value="standard">A helpful amount of detail</option>
          <option value="expanded">Explain things in more detail</option>
        </select>
      </label>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">How much should appear on each screen?</span>
        <select className="mobile-settings-input" value={interactionDensity} disabled={loading || saving} onChange={(event) => setInteractionDensity(event.target.value as typeof interactionDensity)}>
          <option value="reduced">Show less at a time</option>
          <option value="standard">Show the usual amount</option>
          <option value="expanded">Show more at a time</option>
        </select>
      </label>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">How often should SolenOS bring up non-urgent reminders?</span>
        <select className="mobile-settings-input" value={reminderTolerance} disabled={loading || saving} onChange={(event) => setReminderTolerance(event.target.value as typeof reminderTolerance)}>
          <option value="low">Only when they are important</option>
          <option value="standard">When they are useful</option>
        </select>
      </label>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">Is anything taking more effort than usual? (Optional)</span>
        <select className="mobile-settings-input" value={burdenSource} disabled={loading || saving} onChange={(event) => setBurdenSource(event.target.value)}>
          <option value="">Skip this</option>
          <option value="night_supervision">Nighttime supervision</option>
          <option value="medication">Medication</option>
          <option value="appointments">Appointments</option>
          <option value="administration">Paperwork and organizing care</option>
          <option value="family_coordination">Coordinating family support</option>
          <option value="employment">Balancing work and caregiving</option>
          <option value="physical_care">Physical care</option>
          <option value="emotional_strain">Emotional strain</option>
          <option value="other">Something else</option>
        </select>
        {burdenSource && <select className="mobile-settings-input" value={burdenIntensity} disabled={loading || saving} onChange={(event) => setBurdenIntensity(event.target.value as typeof burdenIntensity)}>
          <option value="low">A little</option>
          <option value="moderate">A fair amount</option>
          <option value="high">A lot</option>
        </select>}
      </label>
      {revisions.some((item) => item.version < profile.revision_version && item.change_source === "explicit_preference") && <details className="mobile-settings-hint">
        <summary>Previous support preferences</summary>
        <ul>
          {revisions.filter((item) => item.version < profile.version && item.change_source === "explicit_preference").slice(0, 5).map((item) => (
            <li key={item.version} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", marginTop: "0.5rem" }}>
              <span>Saved version {item.version}</span>
              <Button variant="secondary" disabled={loading || saving} onClick={() => void restore(item.version)}>Restore</Button>
            </li>
          ))}
        </ul>
      </details>}
      {family && <div className="mobile-settings-hint" aria-live="polite">
        <strong>Care team overview</strong>
        <p>{family.caregiver_count} caregiver profile(s) listed. {family.responsibilities.explicitly_accepted} responsibilities are explicitly accepted; {family.responsibilities.pending_confirmation} still need confirmation; {family.responsibilities.identified_gaps} identified gaps; {family.responsibilities.ambiguous_or_conflicting} unclear or conflicting responsibilities.</p>
        <p>{family.interpretation}</p>
      </div>}
      <Button onClick={() => void save()} disabled={loading || saving || Boolean(error)} loading={saving}>Save support preferences</Button>
      <div className="mobile-settings-hint">
        <strong>Is SolenOS making things easier to manage?</strong>
        <p>This is optional. Your answer helps us understand whether these changes are useful.</p>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <Button variant={feedback === "helpful" ? "primary" : "secondary"} disabled={loading || feedbackSaving} onClick={() => void sendFeedback("helpful")}>Yes, it helps</Button>
          <Button variant={feedback === "not_helpful" ? "primary" : "secondary"} disabled={loading || feedbackSaving} onClick={() => void sendFeedback("not_helpful")}>Not yet</Button>
        </div>
      </div>
      {render()}
    </section>
  );
}
