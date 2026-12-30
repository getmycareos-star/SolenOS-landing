"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, MessageCircle, NotebookPen } from "lucide-react";
import { getJSON, postJSON, putJSON } from "@/api/client";
import { HelpImproveSolenos } from "@/components/mvp-workspace/HelpImproveSolenos";
import { useWorkspace } from "@/lib/workspace-context";

type CareProfile = {
  name?: string;
  relationship?: string;
  condition?: string | null;
  first_use_orientation_completed_at?: string | null;
};

type LoadState = "loading" | "ready" | "error";

const STARTING_POINTS = [
  { href: "/workspace/daily-care", title: "Add a care update", description: "Record something that happened or changed.", icon: NotebookPen },
  { href: "/workspace/documents", title: "Upload a document", description: "Keep care documents together.", icon: FileText },
  { href: "/workspace/companion", title: "Ask the Care Assistant a question", description: "Ask about information in the care record.", icon: MessageCircle },
] as const;

/**
 * First-use orientation is an inline state of Today, not a separate route or
 * wizard. Completion is stored on the authenticated caregiver identity.
 */
export function FirstUseOrientation() {
  const router = useRouter();
  const { hasCareHistory, recordLoadError, entryReady } = useWorkspace();
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [profile, setProfile] = useState<CareProfile | null>(null);
  const [recipientName, setRecipientName] = useState("");
  const [relationship, setRelationship] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoadState("loading");
    setError("");
    try {
      const saved = await getJSON("/care-profile") as CareProfile;
      setProfile(saved);
      const hasNamedRecipient = Boolean(saved.name?.trim() && saved.name.trim() !== "Care recipient");
      const hasExplicitRelationship = Boolean(saved.relationship?.trim() && saved.relationship.trim() !== "Family");
      setRecipientName(hasNamedRecipient ? saved.name!.trim() : "");
      setRelationship(hasExplicitRelationship ? saved.relationship!.trim() : "");
      if (hasCareHistory && !saved.first_use_orientation_completed_at) {
        const completion = await postJSON("/care-profile/orientation-complete", {}) as { completed?: boolean; completed_at?: string | null };
        if (completion.completed !== true || !completion.completed_at) throw new Error("The server did not confirm orientation completion.");
        setProfile((current) => ({ ...current, first_use_orientation_completed_at: completion.completed_at }));
      }
      setLoadState("ready");
    } catch {
      setLoadState("error");
      setError("We couldn't check your saved care details. Your information has not been changed. Try again.");
    }
  }, [hasCareHistory]);

  useEffect(() => {
    if (!entryReady || recordLoadError) return;
    void load();
  }, [entryReady, load, recordLoadError]);

  const completed = Boolean(profile?.first_use_orientation_completed_at) || hasCareHistory;

  const finish = useCallback(async (destination?: string) => {
    if (saving || !profile) return;
    setSaving(true);
    setError("");
    try {
      const name = recipientName.trim();
      const relation = relationship.trim();
      if (name || relation) {
        const saved = await putJSON("/care-profile", {
          name: name || profile.name || "Care recipient",
          relationship: relation,
          condition: profile.condition ?? null,
        }) as CareProfile;
        setProfile((current) => ({ ...current, ...saved }));
      }
      const completion = await postJSON("/care-profile/orientation-complete", {}) as { completed?: boolean; completed_at?: string | null };
      if (completion.completed !== true || !completion.completed_at) throw new Error("The server did not confirm orientation completion.");
      setProfile((current) => ({ ...current, first_use_orientation_completed_at: completion.completed_at }));
      if (destination) router.push(destination);
    } catch {
      setError("We couldn't save that yet. Your details are still here. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }, [profile, recipientName, relationship, router, saving]);

  const startWithUpdate = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const name = recipientName.trim();
      const relation = relationship.trim();
      if (name || relation) {
        const saved = await putJSON("/care-profile", {
          name: name || profile?.name || "Care recipient",
          relationship: relation,
          condition: profile?.condition ?? null,
        }) as CareProfile;
        setProfile((current) => ({ ...current, ...saved }));
      }
      // A caregiver can begin recording care without first completing
      // orientation. The existing capture workflow remains responsible for
      // reviewing and confirming any proposed care information.
      router.push("/workspace/daily-care");
    } catch {
      setError("We couldn't save those details yet. Your information is still here. Try again, or continue without adding them.");
    } finally {
      setSaving(false);
    }
  }, [profile, recipientName, relationship, router, saving]);

  if (!entryReady) return null;

  if (recordLoadError) {
    return (
      <section className="first-use-status" role="status" aria-live="polite">
        <p>Reconnect to check your saved care history. We won't assume this is a new care record while your information is unavailable.</p>
        <button type="button" className="workspace-secondary" onClick={() => window.location.reload()}>Retry connection</button>
      </section>
    );
  }
  if (loadState === "loading") return <p className="first-use-hint" role="status">Checking your saved care details…</p>;
  if (loadState === "error") {
    return (
      <section className="first-use-status" role="status" aria-live="polite">
        <p>{error}</p>
        <button type="button" className="workspace-secondary" onClick={() => void load()}>Try again</button>
      </section>
    );
  }
  if (completed) {
    return (
      <section className="first-use-returning" aria-label="Returning caregiver">
        <div className="first-use-returning-welcome">
          <span className="first-use-brand">Welcome back</span>
          <h2>{recipientName ? "Care for " + recipientName : "Your care record is ready."}</h2>
          <p>Your saved care information is below. You can continue where you left off.</p>
        </div>
        <aside className="early-access-compact" aria-label="SolenOS early access">
          <div>
            <span className="early-access-badge">Early Access</span>
            <p>SolenOS is still being tested. Some features may change as we improve it with caregiver feedback.</p>
          </div>
          <HelpImproveSolenos compact />
        </aside>
      </section>
    );
  }

  return (
    <section className="first-use-orientation panel panel-input" aria-labelledby="first-use-title">
      <header className="first-use-intro">
        <span className="first-use-brand">Welcome to SolenOS</span>
        <h2 id="first-use-title">Let's make care easier to keep track of.</h2>
        <p>Keep important care details together. Add what happened in your own words; SolenOS helps organize it over time.</p>
      </header>

      <p className="first-use-early-access-note">
        <span className="early-access-badge">Early access · We&apos;re testing SolenOS</span>
        Some features are still being tested and may change.
      </p>

      <section className="first-use-recipient" aria-labelledby="first-use-recipient-title">
        <h3 id="first-use-recipient-title">Who is this care record for?</h3>
        <label htmlFor="first-use-recipient-name">Their name <span>(optional)</span></label>
        <input
          id="first-use-recipient-name"
          className="mobile-settings-input"
          value={recipientName}
          maxLength={160}
          autoComplete="off"
          onChange={(event) => setRecipientName(event.target.value)}
          placeholder="Name or the name you call them"
          disabled={saving}
        />
        <p className="first-use-hint">You can add or change this later. You do not need to complete a medical questionnaire.</p>
      </section>

      <div className="first-use-primary-action">
        <button type="button" className="workspace-primary first-use-continue" disabled={saving} onClick={() => void startWithUpdate()}>
          {saving ? "Opening…" : "Add your first care update"}
        </button>
        <p className="first-use-hint">Start in your own words. You do not need to choose a category or complete these optional details. Nothing else is required.</p>
        <button type="button" className="workspace-secondary first-use-skip" disabled={saving} onClick={() => void finish()}>
          Continue to Today
        </button>
      </div>

      <details className="first-use-disclosure">
        <summary>Other ways to start</summary>
        <section className="first-use-starting-points" aria-labelledby="first-use-start-title">
          <h3 id="first-use-start-title">Choose another starting point</h3>
          <div className="first-use-path-list">
            {STARTING_POINTS.map(({ href, title, description, icon: Icon }) => (
              <button type="button" className="first-use-path" key={href} disabled={saving} onClick={() => void finish(href)}>
                <Icon aria-hidden="true" size={20} />
                <span><strong>{title}</strong><small>{description}</small></span>
              </button>
            ))}
          </div>
        </section>
      </details>

      <details className="first-use-disclosure">
        <summary>Add your relationship to the person</summary>
        <section className="first-use-recipient" aria-label="Optional caregiver relationship">
          <label htmlFor="first-use-relationship">Your relationship <span>(optional)</span></label>
          <input
            id="first-use-relationship"
            className="mobile-settings-input"
            value={relationship}
            maxLength={120}
            autoComplete="off"
            onChange={(event) => setRelationship(event.target.value)}
            placeholder="For example, daughter or spouse"
            disabled={saving}
          />
          <p className="first-use-hint">This helps label the care record. You can leave it blank.</p>
        </section>
      </details>

      <details className="first-use-disclosure">
        <summary>How SolenOS handles care information</summary>
        <section className="first-use-lcr-explainer" aria-labelledby="first-use-lcr-title">
          <h3 id="first-use-lcr-title">Your care information builds a continuing picture.</h3>
          <p>Updates and documents help build a record of what has happened, what is changing and what may need attention.</p>
          <ul>
            <li>Information can come from different sources.</li>
            <li>Some details may be incomplete, uncertain or conflicting.</li>
            <li>Corrections preserve the history of what was previously recorded.</li>
            <li>AI suggestions are not confirmed medical facts.</li>
          </ul>
          <p className="first-use-hint">SolenOS helps organize care information. It does not replace medical professionals.</p>
        </section>
      </details>

      <details className="first-use-disclosure">
        <summary>About early access and feedback</summary>
        <section className="first-use-early-access" aria-labelledby="first-use-early-access-title">
          <h3 id="first-use-early-access-title">Help us make it more useful for caregivers.</h3>
          <p>SolenOS is still in its early stages. Some features may change, and you may encounter things that don't work as expected.</p>
          <p>Your experience and feedback will help us improve it.</p>
          <HelpImproveSolenos compact />
        </section>
      </details>

      {error && <p className="first-use-error" role="alert">{error}</p>}
    </section>
  );
}
