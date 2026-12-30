"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import {
  FileText,
  Info,
  Share2,
  Shield,
  Trash2,
  User,
  UserPlus,
} from "lucide-react";

import { Button, type ButtonVariant } from "@/components/ui/Button";
import { FeatureIntroduction } from "@/components/ui/FeatureIntroduction";
import { ContextualHelp } from "@/components/ui/ContextualHelp";
import { useToast } from "@/components/ui/Toast";
import { caregiverSafeErrorMessage, caregiverSafeGeneratedText, caregiverStatusLabel } from "@/lib/caregiver-language";
import { useWorkspace } from "@/lib/workspace-context";
import { SUPPORT_EMAIL } from "@/lib/early-access-trust";
import { ACCOUNT_SIGNED_IN_NOTICE_STORAGE, createAccount, deleteJSON, ensureAnonymousSession, getAnonymousAccessToken, getJSON, markAnonymousSessionRevokedLocally, patchJSON, postJSON, putJSON, revokeAnonymousSession, signInToAccount } from "@/api/client";
import { PolicySettingsPanel } from "@/components/mvp-workspace/PolicySettingsPanel";
import { HelpImproveSolenos } from "@/components/mvp-workspace/HelpImproveSolenos";
import { ProductLearningHistory } from "@/components/mvp-workspace/ProductLearningHistory";
import { IdentityDeviceRecoveryPanel } from "@/components/mvp-workspace/IdentityDeviceRecoveryPanel";
import { CaregiverAccessPanel } from "@/components/mvp-workspace/CaregiverAccessPanel";
import { CaregiverAdaptationCard } from "@/components/mvp-workspace/CaregiverAdaptationCard";
import { clearDurableWriteQueue } from "@/lib/offline-sync/durable-write-queue";

const CARE_RECIPIENT_NAME_STORAGE = "solenos_care_recipient_display_name";
const ACCOUNT_SIGNED_OUT_NOTICE_STORAGE = "solenos_account_signed_out_notice";
const ACCOUNT_SIGNED_OUT_NOTICE =
  "Signed out securely. Your Care Record is still saved. Sign in with the same account on this or another authorized device to access it.";

/** Profile fields are read from and written to the bearer-scoped care record. */
function ProfileCard() {
  const { show, render } = useToast();
  const [name, setName] = useState("");
  const [relationship, setRelationship] = useState("");
  const [condition, setCondition] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      setLoadError("");
      try {
        await ensureAnonymousSession();
        const persisted = await getJSON("/care-profile") as {
          name?: string;
          relationship?: string;
          condition?: string | null;
        };

        // One-time migration of older device-only profile values. They are
        // removed only after the server confirms the durable write.
        let legacyName = "";
        let legacyRelationship = "";
        let legacyCondition = "";
        try {
          legacyName = window.localStorage.getItem(CARE_RECIPIENT_NAME_STORAGE) ?? "";
          const legacy = window.localStorage.getItem("solenos_care_profile");
          if (legacy) {
            const parsed = JSON.parse(legacy) as { relationship?: string; condition?: string };
            legacyRelationship = parsed.relationship ?? "";
            legacyCondition = parsed.condition ?? "";
          }
        } catch {
          // Corrupt legacy device data is ignored; PostgreSQL remains authoritative.
        }

        const resolved = {
          name: legacyName.trim() && (!persisted.name?.trim() || persisted.name === "Care recipient")
            ? legacyName.trim()
            : persisted.name?.trim() || legacyName.trim(),
          relationship: legacyRelationship.trim() && (!persisted.relationship?.trim() || persisted.relationship === "Family")
            ? legacyRelationship.trim()
            : persisted.relationship?.trim() || legacyRelationship.trim(),
          condition: persisted.condition?.trim() || legacyCondition.trim(),
        };
        const needsLegacyMigration = Boolean(
          legacyName.trim() || legacyRelationship.trim() || legacyCondition.trim(),
        ) && Boolean(
          (legacyName.trim() && (!persisted.name?.trim() || persisted.name === "Care recipient")) ||
          (legacyRelationship.trim() && (!persisted.relationship?.trim() || persisted.relationship === "Family")) ||
          (legacyCondition.trim() && !persisted.condition?.trim()),
        );

        let profile = persisted;
        if (needsLegacyMigration && resolved.name) {
          profile = await putJSON("/care-profile", {
            name: resolved.name,
            relationship: resolved.relationship,
            condition: resolved.condition || null,
          }) as typeof persisted;
          try {
            window.localStorage.removeItem(CARE_RECIPIENT_NAME_STORAGE);
            window.localStorage.removeItem("solenos_care_profile");
          } catch {
            // The server write is already authoritative; stale legacy keys are harmless.
          }
        }

        if (!active) return;
        setName(profile.name ?? "");
        setRelationship(profile.relationship ?? "");
        setCondition(profile.condition ?? "");
      } catch {
        if (active) setLoadError("We couldn't load your saved profile. Your changes are not available until the care record reconnects.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      await ensureAnonymousSession();
      const saved = await putJSON("/care-profile", {
        name: name.trim(),
        relationship: relationship.trim(),
        condition: condition.trim() || null,
      }) as { name: string; relationship: string; condition?: string | null };
      setName(saved.name);
      setRelationship(saved.relationship);
      setCondition(saved.condition ?? "");
      show("Care profile saved to your care record.", "success");
    } catch {
      show("Your care profile wasn't saved. Check your connection and try again.", "error");
    } finally {
      setSaving(false);
    }
  }, [name, relationship, condition, show]);

  return (
    <section className="mobile-settings-card">
      <h2 className="mobile-settings-card-title">
        <User size={16} aria-hidden /> Profile
      </h2>
      {loading && <p className="mobile-settings-hint" role="status">Loading your saved care profile…</p>}
      {loadError && <p className="mobile-settings-hint" role="alert">{loadError}</p>}
      <div className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.4rem" }}>
        <label className="mobile-settings-label" htmlFor="mob-name">
          Care recipient name
        </label>
        <input
          id="mob-name"
          className="mobile-settings-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Enter the care recipient’s preferred name"
        />
      </div>
      <div className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.4rem" }}>
        <label className="mobile-settings-label" htmlFor="mob-relation">
          Relationship
        </label>
        <input
          id="mob-relation"
          className="mobile-settings-input"
          value={relationship}
          onChange={(e) => setRelationship(e.target.value)}
          placeholder="Enter your relationship (optional)"
        />
      </div>
      <div className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.4rem" }}>
        <label className="mobile-settings-label" htmlFor="mob-condition">
          Condition / stage
        </label>
        <input
          id="mob-condition"
          className="mobile-settings-input"
          value={condition}
          onChange={(e) => setCondition(e.target.value)}
          placeholder="Only enter a confirmed condition or stage (optional)"
        />
        <p className="mobile-settings-hint">This is retained as caregiver-reported context, not an independently verified clinical fact.</p>
      </div>
      <div className="mobile-settings-actions">
        <Button variant="primary" loading={saving} disabled={loading || Boolean(loadError) || !name.trim()} onClick={save}>
          {saving ? undefined : "Save"}
        </Button>
      </div>
      {render()}
    </section>
  );
}

/** Authenticated caregiver preferences used by Companion and local-time retrieval. */
function CaregiverPreferencesCard() {
  const { show, render } = useToast();
  const [preferredName, setPreferredName] = useState("");
  const [timezone, setTimezone] = useState("");
  const [timezoneSuggestion, setTimezoneSuggestion] = useState("");
  const [locale, setLocale] = useState("en-US");
  const [dateFormat, setDateFormat] = useState<"MM/DD/YYYY" | "DD/MM/YYYY" | "YYYY-MM-DD">("MM/DD/YYYY");
  const [measurementSystem, setMeasurementSystem] = useState<"us_customary" | "metric">("us_customary");
  const [communicationStyle, setCommunicationStyle] = useState<"concise" | "balanced" | "detailed">("balanced");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      await ensureAnonymousSession();
      const suggested = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      setTimezoneSuggestion(suggested);
      const saved = await getJSON("/caregiver/preferences") as {
        preferred_name?: string | null;
        timezone?: string | null;
        timezone_configured?: boolean;
        locale?: string | null;
        date_format?: "MM/DD/YYYY" | "DD/MM/YYYY" | "YYYY-MM-DD" | null;
        measurement_system?: "us_customary" | "metric" | null;
        communication_style?: "concise" | "balanced" | "detailed" | null;
      };
      setPreferredName(saved.preferred_name ?? "");
      setTimezone(saved.timezone_configured ? (saved.timezone ?? "") : "");
      setLocale(saved.locale ?? "en-US");
      setDateFormat(saved.date_format ?? "MM/DD/YYYY");
      setMeasurementSystem(saved.measurement_system ?? "us_customary");
      setCommunicationStyle(saved.communication_style ?? "balanced");
    } catch {
      setError("We couldn't load your preferences. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await ensureAnonymousSession();
      const saved = await patchJSON("/caregiver/preferences", {
        preferred_name: preferredName.trim() || null,
        timezone: timezone.trim() || null,
        locale,
        date_format: dateFormat,
        measurement_system: measurementSystem,
        communication_style: communicationStyle,
      }) as {
        preferred_name?: string | null;
        timezone?: string | null;
        timezone_configured?: boolean;
        locale?: string | null;
        date_format?: "MM/DD/YYYY" | "DD/MM/YYYY" | "YYYY-MM-DD" | null;
        measurement_system?: "us_customary" | "metric" | null;
        communication_style?: "concise" | "balanced" | "detailed" | null;
      };
      setPreferredName(saved.preferred_name ?? "");
      setTimezone(saved.timezone_configured ? (saved.timezone ?? "") : "");
      setLocale(saved.locale ?? "en-US");
      setDateFormat(saved.date_format ?? "MM/DD/YYYY");
      setMeasurementSystem(saved.measurement_system ?? "us_customary");
      setCommunicationStyle(saved.communication_style ?? "balanced");
      show("Your preferences were saved.", "success");
    } catch {
      setError("Your preferences weren't saved. Check the time zone and try again.");
      show("Your preferences weren't saved.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mobile-settings-card">
      <h2 className="mobile-settings-card-title"><User size={16} aria-hidden /> Your preferences</h2>
      <p className="mobile-settings-hint">These choices help SolenOS address you correctly and interpret dates and measurements. They do not change the care recipient's medical record.</p>
      {loading && <p className="mobile-settings-hint" role="status">Loading your preferences…</p>}
      {error && <div className="mobile-settings-hint" role="alert"><p>{error}</p><Button variant="secondary" onClick={() => void load()} disabled={loading || saving}>Try again</Button></div>}
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">What should SolenOS call you?</span>
        <input className="mobile-settings-input" value={preferredName} maxLength={80} disabled={loading || saving} onChange={(event) => setPreferredName(event.target.value)} placeholder="Your preferred name (optional)" />
      </label>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">Your time zone</span>
        <input className="mobile-settings-input" value={timezone} maxLength={64} disabled={loading || saving} onChange={(event) => setTimezone(event.target.value)} placeholder="America/New_York" autoComplete="off" />
        <span className="mobile-settings-hint">Choose a time zone such as New York (America/New_York), Los Angeles (America/Los_Angeles) or Lagos (Africa/Lagos). SolenOS uses it for greetings and date questions such as “yesterday.”</span>
        {timezoneSuggestion && !timezone && <Button variant="secondary" disabled={loading || saving} onClick={() => setTimezone(timezoneSuggestion)}>Use this device's time zone ({timezoneSuggestion})</Button>}
        {!timezone && <span className="mobile-settings-hint">No time zone is saved yet. SolenOS will not guess your local time or silently use UTC for date-based questions.</span>}
      </label>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">Regional format</span>
        <select className="mobile-settings-input" value={locale} disabled={loading || saving} onChange={(event) => setLocale(event.target.value)}>
          <option value="en-US">United States</option>
          <option value="en-GB">United Kingdom</option>
          <option value="es-ES">Spain</option>
          <option value="fr-FR">France</option>
        </select>
      </label>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">Date format</span>
        <select className="mobile-settings-input" value={dateFormat} disabled={loading || saving} onChange={(event) => setDateFormat(event.target.value as typeof dateFormat)}>
          <option value="MM/DD/YYYY">Month / day / year</option>
          <option value="DD/MM/YYYY">Day / month / year</option>
          <option value="YYYY-MM-DD">Year / month / day</option>
        </select>
      </label>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">Measurement units</span>
        <select className="mobile-settings-input" value={measurementSystem} disabled={loading || saving} onChange={(event) => setMeasurementSystem(event.target.value as typeof measurementSystem)}>
          <option value="us_customary">U.S. customary</option>
          <option value="metric">Metric</option>
        </select>
      </label>
      <label className="mobile-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
        <span className="mobile-settings-label">Response style</span>
        <select className="mobile-settings-input" value={communicationStyle} disabled={loading || saving} onChange={(event) => setCommunicationStyle(event.target.value as typeof communicationStyle)}>
          <option value="concise">Brief and direct</option>
          <option value="balanced">Balanced detail</option>
          <option value="detailed">More explanation</option>
        </select>
      </label>
      <Button onClick={() => void save()} disabled={loading || saving || Boolean(error)} loading={saving}>Save preferences</Button>
      {render()}
    </section>
  );
}

/** Account controls use the backend and remain scoped to the current care record. */
function AccountCard({ onSignedOut }: { onSignedOut: () => void }) {
  const { show, render } = useToast();
  const [account, setAccount] = useState<{ id: string; email: string; created_at: string | null } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [mode, setMode] = useState<"idle" | "create" | "login" | "delete">("idle");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [rotatingRecoveryCode, setRotatingRecoveryCode] = useState(false);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(ACCOUNT_SIGNED_OUT_NOTICE_STORAGE) === "1") {
        setSignedOut(true);
        setMessage(ACCOUNT_SIGNED_OUT_NOTICE);
      } else if (window.sessionStorage.getItem(ACCOUNT_SIGNED_IN_NOTICE_STORAGE) === "1") {
        window.sessionStorage.removeItem(ACCOUNT_SIGNED_IN_NOTICE_STORAGE);
        setMessage("Signed in. Your existing Care Record is available.");
      }
    } catch {
      // The notice is best-effort UI continuity; sign-in and server revocation
      // do not depend on browser session storage being available.
    }
  }, []);

  useEffect(() => {
    if (message !== "Signed in. Your existing Care Record is available.") return;
    // If AccountCard stayed mounted, consume the durable notice after its local
    // success message rendered. A remounted card consumes it in the effect above.
    try { window.sessionStorage.removeItem(ACCOUNT_SIGNED_IN_NOTICE_STORAGE); } catch {}
  }, [message]);

  const refreshAccount = useCallback(async () => {
    // Do not create a new anonymous care record merely to inspect account status.
    // A returning caregiver without a local token must be able to sign in first.
    if (!getAnonymousAccessToken()) {
      setAccount(null);
      setLoadFailed(false);
      setLoaded(true);
      setError("");
      return;
    }
    try {
      const result = await getJSON("/accounts/me") as { account: typeof account };
      setAccount(result.account ?? null);
      setError("");
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
      setError("We couldn’t check account status. Please try again.");
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { void refreshAccount(); }, [refreshAccount]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (mode === "create") {
        const result = await createAccount(email, password);
        setAccount(result.account ?? null);
        setRecoveryCode(result.recovery_code);
        try { window.sessionStorage.removeItem(ACCOUNT_SIGNED_OUT_NOTICE_STORAGE); } catch {}
        setSignedOut(false);
        setMessage("Account created and linked to your Care Record.");
        setMode("idle");
        setPassword("");
        show("Account created.", "success");
      } else if (mode === "login") {
        const result = await signInToAccount(email, password);
        setAccount(result.account);
        try {
          window.sessionStorage.removeItem(ACCOUNT_SIGNED_OUT_NOTICE_STORAGE);
        } catch {}
        setSignedOut(false);
        setMessage("Signed in. Your existing Care Record is available.");
        setMode("idle");
        setPassword("");
        show("Signed in to your care record.", "success");
      } else if (mode === "delete") {
        await deleteJSON("/accounts/me", { password });
        setAccount(null);
        setMessage("Account deleted. Your Care Record and care history were not deleted.");
        setMode("idle");
        setPassword("");
        show("Account deleted. Your Care Record was not deleted.", "success");
      }
    } catch (e) {
      const detail = e instanceof Error ? e.message : "";
      if (mode === "create" && (e instanceof TypeError || /network|fetch|timed out|timeout/i.test(detail))) {
        setError("We couldn’t confirm whether account creation completed. Your care record remains intact. Try signing in with the same email and password before attempting registration again.");
      } else {
        setError(caregiverSafeErrorMessage());
      }
    } finally {
      setBusy(false);
    }
  };

  const generateRecoveryCode = async () => {
    setRotatingRecoveryCode(true);
    setError("");
    setRecoveryCode("");
    try {
      const result = await postJSON("/accounts/recovery-code", {}) as { recovery_code: string; message: string };
      setRecoveryCode(result.recovery_code);
      setMessage("A new recovery code is ready. Store it somewhere safe.");
    } catch (e) {
      setError(caregiverSafeErrorMessage());
    } finally {
      setRotatingRecoveryCode(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      // Revoke on the server before removing the browser's bearer capability.
      // If the network call fails, revokeAnonymousSession leaves credentials intact.
      await revokeAnonymousSession();
      try { window.sessionStorage.setItem(ACCOUNT_SIGNED_OUT_NOTICE_STORAGE, "1"); } catch {}
      setAccount(null);
      setSignedOut(true);
      setMode("idle");
      setEmail("");
      setPassword("");
      setMessage(ACCOUNT_SIGNED_OUT_NOTICE);
      show("Signed out securely.", "success");
      onSignedOut();
    } catch (e) {
      const detail = e instanceof Error ? e.message : "";
      setError("We couldn’t sign you out. You are still signed in. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mobile-settings-account-controls">
      <h2 className="mobile-settings-card-title"><UserPlus size={16} aria-hidden /> Account</h2>
      {!loaded && <p className="mobile-settings-hint" role="status">Loading account options…</p>}
      {loaded && account && mode === "idle" && (
        <div className="mobile-settings-buttons">
          <Button variant="secondary" onClick={() => void generateRecoveryCode()} loading={rotatingRecoveryCode} disabled={busy || rotatingRecoveryCode}>
            Generate recovery code
          </Button>
          <Button variant="secondary" onClick={() => void signOut()} loading={busy} disabled={busy}>
            Sign out
          </Button>
          <Button variant="destructive" onClick={() => { setMode("delete"); setPassword(""); setError(""); setMessage(""); }} disabled={busy}>
            <Trash2 size={16} aria-hidden /> Delete account
          </Button>
        </div>
      )}
      {loaded && !account && mode === "idle" && (
        <div className="mobile-settings-buttons">
          {!signedOut && <Button variant="primary" onClick={() => { setMode("create"); setError(""); setMessage(""); }}>
            <UserPlus size={16} aria-hidden /> Create account
          </Button>}
          <Button variant="secondary" onClick={() => { setMode("login"); setError(""); setMessage(""); }}>
            Sign in to an existing account
          </Button>
          {loadFailed && <Button variant="secondary" onClick={() => void refreshAccount()} disabled={busy}>Check again</Button>}
        </div>
      )}
      {signedOut && !account && mode === "idle" && (
        <p className="mobile-settings-hint">Your previous Care Record is still saved. Sign in with the same account to access it; creating a new account will not bring that record back.</p>
      )}
      {mode !== "idle" && (
        <form onSubmit={(event) => void submit(event)} style={{ display: "grid", gap: "0.8rem", marginTop: "0.8rem" }}>
          <h3 className="mobile-settings-label" style={{ margin: 0 }}>
            {mode === "create" ? "Create your account" : mode === "login" ? "Sign in to your account" : "Confirm account deletion"}
          </h3>
          {(mode === "create" || mode === "login") && (
            <label className="mobile-settings-label" htmlFor="account-email">
              Email address
              <input id="account-email" className="mobile-settings-input" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
          )}
          <label className="mobile-settings-label" htmlFor="account-password">
            {mode === "delete" ? "Enter your password to confirm" : "Password"}
            <input id="account-password" className="mobile-settings-input" type="password" autoComplete={mode === "create" ? "new-password" : "current-password"} minLength={mode === "create" ? 12 : 1} maxLength={256} required value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {mode === "create" && (
            <>
              <p className="mobile-settings-hint">Use at least 12 characters.</p>
              <p className="mobile-settings-hint">
                SolenOS does not verify email addresses or send password-reset emails. Your email is only your sign-in name. Save your recovery code; it is the only way to reset your password.
              </p>
            </>
          )}
          {mode === "login" && <p className="mobile-settings-hint">Sign in with the email and password linked to your existing care record.</p>}

          {mode === "delete" && <p className="mobile-settings-hint">This deletes your account login. It does not delete your Care Record or care history.</p>}
          {error && <p className="mobile-settings-hint" role="alert">{error}</p>}
          <div className="mobile-settings-actions">
            <Button type="submit" variant={mode === "delete" ? "destructive" : "primary"} loading={busy} disabled={busy}>
              {busy ? "Please wait…" : mode === "create" ? "Create account" : mode === "login" ? "Sign in" : "Delete account"}
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => { setMode("idle"); setPassword(""); setError(""); }}>Cancel</Button>
          </div>
        </form>
      )}
      {message && <p className="mobile-settings-hint" role="status">{message}</p>}
      {recoveryCode && (
        <div className="mobile-settings-hint" role="alert" style={{ border: "1px solid var(--border, #d8ded8)", borderRadius: "0.75rem", padding: "0.8rem" }}>
          <strong>Save this recovery code now.</strong>
          <p>This code is shown only once. Store it somewhere private and separate from this device. Anyone with the code and your account email can reset the account password.</p>
          <code style={{ display: "block", overflowWrap: "anywhere", userSelect: "all", padding: "0.5rem 0" }}>{recoveryCode}</code>
          <Button type="button" variant="secondary" onClick={() => setRecoveryCode("")}>I have saved the code</Button>
        </div>
      )}
      {error && mode === "idle" && <p className="mobile-settings-hint" role="alert">{error} <button type="button" onClick={() => void refreshAccount()} className="mobile-settings-label">Try again</button></p>}
      {render()}
    </section>
  );
}

/** Legal — Terms / Privacy / Contact as real buttons. */
function LegalCard() {
  return (
    <section className="mobile-settings-card">
      <h2 className="mobile-settings-card-title">
        <FileText size={16} aria-hidden /> Legal
      </h2>
      <div className="mobile-settings-buttons">
        <Button variant="secondary" className="mobile-fab-sheet-item" asChild>
          <Link href="/terms">Terms of Service</Link>
        </Button>
        <Button variant="secondary" className="mobile-fab-sheet-item" asChild>
          <Link href="/privacy">Privacy Policy</Link>
        </Button>
        <Button variant="secondary" className="mobile-fab-sheet-item" asChild>
          <a href={`mailto:${SUPPORT_EMAIL}`}>Contact support</a>
        </Button>
      </div>
      <p className="mobile-settings-hint">Version 0.1.0</p>
    </section>
  );
}

function privacyRequestStatusLabel(status: string): string {
  switch (status) {
    case "received_pending_authority_review":
      return "Waiting for review";
    case "approved_pending_fulfilment_assessment":
      return "Approved; deletion still needs to be checked";
    case "fulfilled":
      return "Completed";
    case "rejected":
      return "Not approved";
    default:
      return "We’ll update you when we know more";
  }
}

/** Privacy & Data — clear/delete local data + data-training toggle. */
function PrivacyCard() {
  const { show, render } = useToast();
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearingLocalData, setClearingLocalData] = useState(false);
  const [erasureAuthority, setErasureAuthority] = useState<"self" | "parent_or_guardian" | "legal_representative" | "authorized_caregiver" | "other">("other");
  const [erasureAttested, setErasureAttested] = useState(false);
  const [erasureSubmitting, setErasureSubmitting] = useState(false);
  const [erasureRequest, setErasureRequest] = useState<{ id: string; status: string; message: string } | null>(null);
  const [erasureHistory, setErasureHistory] = useState<Array<{ id: string; request_type: string; status: string; requested_at: string | null }>>([]);
  const [erasureHistoryLoading, setErasureHistoryLoading] = useState(true);
  const [erasureError, setErasureError] = useState("");

  const loadErasureHistory = useCallback(async () => {
    setErasureHistoryLoading(true);
    setErasureError("");
    try {
      await ensureAnonymousSession();
      const result = await getJSON("/privacy/requests") as { requests?: Array<{ id: string; request_type: string; status: string; requested_at: string | null }> };
      setErasureHistory((result.requests ?? []).filter((item) => item.request_type === "deletion"));
    } catch {
      setErasureError("We couldn't load your previous privacy requests. You can try again.");
    } finally {
      setErasureHistoryLoading(false);
    }
  }, []);

  useEffect(() => { void loadErasureHistory(); }, [loadErasureHistory]);

  const hasUnresolvedErasureRequest = erasureHistory.some((item) =>
    ["received_pending_authority_review", "approved_pending_fulfilment_assessment"].includes(item.status)
  );

  const submitCareRecordErasureRequest = async () => {
    if (!erasureAttested || erasureSubmitting || hasUnresolvedErasureRequest) return;
    setErasureSubmitting(true);
    setErasureError("");
    try {
      const result = await postJSON("/privacy/requests", {
        request_type: "deletion",
        authority_basis: erasureAuthority,
        authority_attested: true,
      }) as { id: string; status: string; message: string };
      setErasureRequest(result);
      setErasureHistory((current) => [{
        id: result.id,
        request_type: "deletion",
        status: result.status,
        requested_at: new Date().toISOString(),
      }, ...current]);
      show("Your care-record erasure request was received.", "success");
    } catch {
      await loadErasureHistory();
      setErasureError("We couldn't submit a new request. If a request is already open, it will appear in your request history. Your care record has not been erased.");
      show("Your erasure request wasn't submitted.", "error");
    } finally {
      setErasureSubmitting(false);
    }
  };

  const clearLocalData = async () => {
    if (clearingLocalData) return;
    setClearingLocalData(true);
    try {
      // Clear device-only care submissions before revoking the session or
      // deleting identity keys. If another tab holds the database open, wait
      // for it to close before continuing with the rest of the cleanup.
      await clearDurableWriteQueue(() => {
        window.alert("SolenOS is waiting for another tab to close before clearing device-only updates. Close other SolenOS tabs and keep this page open; clearing will continue automatically.");
      });
    } catch (cause) {
      // Storage and browser exceptions are diagnostics, not caregiver copy.
      console.error("SolenOS device cleanup failed", cause);
      show(
        "We couldn't remove unsent updates from this device. Close other SolenOS tabs and try again.",
        "error",
      );
      setClearingLocalData(false);
      return;
    }
    let pushSubscriptionRemoved = true;
    try {
      if ("serviceWorker" in navigator) {
        const registration = await navigator.serviceWorker.getRegistration("/");
        const subscription = await registration?.pushManager.getSubscription();
        if (subscription) {
          if (getAnonymousAccessToken()) {
            await deleteJSON("/notifications/push/subscriptions", { endpoint: subscription.endpoint });
          } else {
            // Never create a replacement anonymous care session just to clean up
            // an old push subscription after the caregiver has already signed out.
            pushSubscriptionRemoved = false;
          }
          const browserUnsubscribed = await subscription.unsubscribe();
          pushSubscriptionRemoved = pushSubscriptionRemoved && browserUnsubscribed;
        }
      }
    } catch {
      // Do not claim push removal when the server or browser rejected it.
      pushSubscriptionRemoved = false;
    }

    let serverSessionRevoked = !getAnonymousAccessToken();
    let localRevocationMarkerSaved = false;
    if (!serverSessionRevoked) {
      try {
        await revokeAnonymousSession();
        serverSessionRevoked = true;
        localRevocationMarkerSaved = true;
      } catch {
        // Still clear local data, but do not claim that the server session was revoked.
      }
    }

    // A local deletion marker is required even when no bearer token exists or
    // server revocation fails. Otherwise the next background request could
    // silently mint a replacement care record on this device.
    if (!localRevocationMarkerSaved) {
      try {
        markAnonymousSessionRevokedLocally();
        localRevocationMarkerSaved = true;
      } catch {
        // Report the limitation below; never claim the local deletion boundary was retained.
      }
    }

    // Clear every SolenOS-owned browser key except the deletion marker. That
    // marker must survive this sweep so only explicit Care Record entry can
    // create a replacement session. Unrelated origin data is preserved.
    try {
      const ownedKeys = Array.from({ length: window.localStorage.length }, (_, index) =>
        window.localStorage.key(index)
      ).filter((key): key is string =>
        Boolean(key &&
          key !== "solenos_anonymous_session_revoked" &&
          (key.startsWith("solenos_") || key.startsWith("solenos:") || key === "onboarding_complete" || key === "onboarding_complete_at"))
      );
      ownedKeys.forEach((key) => window.localStorage.removeItem(key));
    } catch {
      // Continue clearing other browser storage even if localStorage is unavailable.
    }

    try {
      window.sessionStorage.clear();
    } catch {
      // Session storage may be unavailable in restricted browser contexts.
    }

    // Clear visible SolenOS notifications. Keep the service worker installed
    // so the browser can register a fresh subscription if the caregiver opts in later.
    try {
      if ("serviceWorker" in navigator) {
        const registration = await navigator.serviceWorker.getRegistration("/");
        const notifications = await registration?.getNotifications();
        notifications?.forEach((notification) => notification.close());
      }
    } catch {
      // Notification cleanup must not prevent local data removal.
    }

    const cleanupWarnings = [
      ...(!serverSessionRevoked ? ["We couldn’t confirm that you have been signed out everywhere. Your previous sign-in may stay active until it expires"] : []),
      ...(!localRevocationMarkerSaved ? ["this browser could not retain its deletion marker; automatic record creation may remain possible on a later visit"] : []),
      ...(!pushSubscriptionRemoved ? ["We couldn’t remove notifications from this browser. Check your notification settings"] : []),
    ];
    show(
      cleanupWarnings.length
        ? `Saved SolenOS information was cleared, but ${cleanupWarnings.join("; ")}.`
        : "Saved SolenOS information, unsent updates and this browser's push subscription were cleared.",
      cleanupWarnings.length ? "error" : "success",
    );
    setConfirmClear(false);
    setTimeout(() => {
      window.location.href = "/start";
    }, 1200);
  };

  return (
    <section className="mobile-settings-card">
      <h2 className="mobile-settings-card-title">
        <Shield size={16} aria-hidden /> Privacy &amp; Data
      </h2>

      <PolicySettingsPanel />

      <div className="mobile-settings-hint" role="note">
        <strong>These actions do different things:</strong>
        <ul>
          <li><strong>Clear this device:</strong> removes saved information and sign-in details from this browser. It does not delete care information held by SolenOS.</li>
          <li><strong>Close or delete an account:</strong> if account closure is available, it stops that account from being used. It does not delete the Care Record or other care information.</li>
          <li><strong>Ask us to delete care information:</strong> asks SolenOS to review your request and remove information that can be deleted. We first check that you are allowed to make the request. If information is shared with others, must be kept for legal reasons, or is still in saved backups or copies held by other services, some parts may take longer or may not be removable. We will tell you what was actually deleted. Sending a request does not delete anything by itself.</li>
        </ul>
      </div>

      {confirmClear && <p className="mobile-settings-hint" role="alert">This removes sign-in details and unsent updates saved only in this browser. Those updates have not reached SolenOS and will be deleted from this device. An update already being sent may still reach SolenOS. If you have no other way to sign in, you may not be able to open your Care Record on this device. It does not delete your Care Record from SolenOS.</p>}
      <div className="mobile-settings-buttons">
        {confirmClear ? (
          <div className="mobile-settings-actions">
            <Button variant="destructive" onClick={clearLocalData} disabled={clearingLocalData} loading={clearingLocalData}>
              {clearingLocalData ? "Clearing this device…" : "Clear now"}
            </Button>
            <Button variant="secondary" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            variant="destructive"
            onClick={() => setConfirmClear(true)}
          >
            Clear saved information from this device
          </Button>
        )}
        <div className="mobile-settings-hint" style={{ display: "grid", gap: "0.65rem" }}>
          <strong>Ask us to delete care information</strong>
          {erasureRequest && (
            <>
              <p role="status">We received your request. {privacyRequestStatusLabel(erasureRequest.status)}.</p>
              <p>{caregiverSafeGeneratedText(erasureRequest.message) || "Your request is saved. We will show its status here when an update is available."}</p>
              <p>This is only a request. Your Care Record stays in place until we finish reviewing it and tell you what has been deleted.</p>
            </>
          )}
          {erasureHistoryLoading ? <p>Loading previous requests…</p> : erasureHistory.length > 0 && (
            <div aria-label="Previous requests to delete care information">
              <strong>Request history</strong>
              {erasureHistory.map((item) => (
                <p key={item.id}>{privacyRequestStatusLabel(item.status)} · {item.requested_at ? new Date(item.requested_at).toLocaleDateString() : "Date unavailable"}</p>
              ))}
            </div>
          )}
          {!erasureRequest && (
            <>
              <label className="mobile-settings-label" htmlFor="erasure-authority">Why you can make this request</label>
              <select id="erasure-authority" className="mobile-settings-input" value={erasureAuthority} disabled={erasureSubmitting} onChange={(event) => setErasureAuthority(event.target.value as typeof erasureAuthority)}>
                <option value="self">I am the person this care information is about</option>
                <option value="parent_or_guardian">I am their parent or legal guardian</option>
                <option value="legal_representative">I am their legal representative</option>
                <option value="authorized_caregiver">I have permission to manage this care information</option>
                <option value="other">Another reason</option>
              </select>
              <label className="mobile-settings-label" style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start" }}>
                <input type="checkbox" checked={erasureAttested} disabled={erasureSubmitting} onChange={(event) => setErasureAttested(event.target.checked)} />
                I confirm that the information above is correct and that I am allowed to make this request.
              </label>
              {erasureError && <p role="alert">{erasureError} <button type="button" onClick={() => void loadErasureHistory()}>Try again</button></p>}
              {hasUnresolvedErasureRequest && <p role="status">You already have a request waiting for review. You do not need to send it again.</p>}
              <Button variant="secondary" onClick={() => void submitCareRecordErasureRequest()} disabled={!erasureAttested || erasureSubmitting || erasureHistoryLoading || Boolean(erasureError) || hasUnresolvedErasureRequest} loading={erasureSubmitting}>
                {erasureSubmitting ? "Sending request…" : "Send deletion request"}
              </Button>
              <p>Sending this request does not delete your care information right away. We first check that you are allowed to make the request and whether any information must be kept. We will tell you what we can remove and when it is done.</p>
            </>
          )}
        </div>
        <Button variant="secondary" className="mobile-fab-sheet-item" asChild>
          <a href={`mailto:${SUPPORT_EMAIL}`}>Contact support</a>
        </Button>
        <Button variant="secondary" className="mobile-fab-sheet-item" asChild>
          <Link href="/privacy">Read Privacy Policy</Link>
        </Button>
      </div>
      {render()}
    </section>
  );
}

/** Product — real product info + content links (How It Works, About, Help, etc.). */
function ProductCard() {
  const { show, render } = useToast();
  const items: { label: string; value: string }[] = [
    { label: "App version", value: "0.1.0" },
  ];

  const contentLinks: { label: string; href: string }[] = [
    { label: "How It Works", href: "/how-it-works" },
    { label: "About", href: "/about" },
    { label: "Help", href: "/help" },
    { label: "Capabilities", href: "/capabilities" },
    { label: "Founder's Story", href: "/our-story" },
    { label: "Our Mission", href: "/mission" },
  ];

  const handleShareSolenos = useCallback(async () => {
    const url = typeof window !== "undefined" ? window.location.origin : "https://solenosai.netlify.app/";
    const shareData = {
      title: "SolenOS",
      text: "I am using SolenOS to keep care information organized.",
      url,
    };
    try {
      if (typeof navigator.share === "function") {
        try {
          await navigator.share(shareData);
          show("SolenOS shared.", "success");
          return;
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") {
            show("Sharing cancelled.", "info");
            return;
          }
        }
      }
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(url);
          show("SolenOS link copied. You can paste it into a message.", "success");
          return;
        } catch {
          // Try the fallback below for browsers that restrict clipboard access.
        }
      }
      const field = document.createElement("textarea");
      field.value = url;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      const copied = document.execCommand("copy");
      document.body.removeChild(field);
      if (!copied) throw new Error("Copy failed");
      show("SolenOS link copied. You can paste it into a message.", "success");
    } catch {
      show("We couldn't open sharing or copy the link. Please copy the page address from your browser.", "error");
    }
  }, [show]);

  return (
    <section className="mobile-settings-card">
      <h2 className="mobile-settings-card-title">
        <Info size={16} aria-hidden /> Product
      </h2>
      <div className="mobile-settings-buttons">
        {contentLinks.map((link) => (
          <Button
            key={link.href}
            variant="secondary"
            className="mobile-fab-sheet-item"
            asChild
          >
            <Link href={link.href}>{link.label}</Link>
          </Button>
        ))}
      </div>
      <div className="mobile-settings-buttons" style={{ display: "block" }}>
        {items.map((item) => (
          <div key={item.label} className="mobile-settings-row">
            <span className="mobile-settings-label">{item.label}</span>
            <span className="mobile-settings-value">{item.value}</span>
          </div>
        ))}
      </div>
      <div className="settings-product-share">
        <p className="settings-product-share-text">
          Share SolenOS with someone who might find it helpful.
        </p>
        <div className="settings-product-share-actions">
          <Button variant="secondary" onClick={handleShareSolenos}>
            <Share2 size={16} aria-hidden />
            Share SolenOS
          </Button>
        </div>
      </div>
      <div className="settings-product-feedback">
        <h3>Using SolenOS during early access</h3>
        <p className="mobile-settings-hint">Tell us when something is confusing, not working or could be better.</p>
        <HelpImproveSolenos compact />
        <ProductLearningHistory />
      </div>
      {render()}
    </section>
  );
}

export default function WorkspaceSettingsPage() {
  const { entryReady } = useWorkspace();
  const [activeCategory, setActiveCategory] = useState<"appearance" | "personal" | "notifications" | "access" | "privacy">("personal");
  useEffect(() => {
    const categoryForSection: Record<string, typeof activeCategory> = {
      "settings-appearance": "appearance", "settings-profile": "personal", "settings-caregiver-preferences": "personal", "settings-caregiver-adaptation": "personal",
      "settings-notifications": "notifications", "settings-account": "access",
      "settings-caregivers": "access", "settings-security": "access",
      "settings-privacy": "privacy", "settings-help": "privacy",
    };
    const openLinkedSection = () => {
      const sectionId = window.location.hash.slice(1);
      const category = categoryForSection[sectionId];
      if (!category) return;
      setActiveCategory(category);
      window.requestAnimationFrame(() => document.getElementById(sectionId)?.scrollIntoView({ block: "start" }));
    };
    openLinkedSection();
    window.addEventListener("hashchange", openLinkedSection);
    return () => window.removeEventListener("hashchange", openLinkedSection);
  }, []);
  const categories = [
    { id: "appearance" as const, label: "Appearance", description: "Theme and text size on this device" },
    { id: "personal" as const, label: "Personal", description: "Care recipient and caregiver details" },
    { id: "notifications" as const, label: "Notifications", description: "Care updates and reminder settings" },
    { id: "access" as const, label: "Access", description: "Sign-in, caregivers and devices" },
    { id: "privacy" as const, label: "Privacy & help", description: "Your data, support and product information" },
  ];
  return (
    <div className="mobile-screen">
      <FeatureIntroduction title="Settings" purpose="Choose how SolenOS works and communicates with you. These preferences do not change the care information your family has saved." actionLabel="Change a preference" actionHref="#settings-panel" help={<p>Use Appearance for theme and text size, Personal for care and caregiver details, Notifications for reminders and updates, Access for caregivers and devices, and Privacy & help for data and support information.</p>} />
      <div className="mobile-settings settings-page-grid" style={{ display: "grid", gap: "0.85rem" }}>
        <nav aria-label="Settings categories" role="tablist" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "0.5rem" }}>
          {categories.map((category, index) => <button
            key={category.id}
            id={`settings-tab-${category.id}`}
            type="button"
            role="tab"
            aria-selected={activeCategory === category.id}
            aria-controls="settings-panel"
            tabIndex={activeCategory === category.id ? 0 : -1}
            onClick={() => setActiveCategory(category.id)}
            onKeyDown={(event) => {
              let nextIndex = index;
              if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (index + 1) % categories.length;
              else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (index - 1 + categories.length) % categories.length;
              else if (event.key === "Home") nextIndex = 0;
              else if (event.key === "End") nextIndex = categories.length - 1;
              else return;
              event.preventDefault();
              const nextCategory = categories[nextIndex];
              setActiveCategory(nextCategory.id);
              document.getElementById(`settings-tab-${nextCategory.id}`)?.focus();
            }}
            style={{ textAlign: "left", padding: "0.8rem 0.9rem", borderRadius: "0.75rem", border: activeCategory === category.id ? "2px solid var(--accent, #7d8b75)" : "1px solid var(--border)", background: activeCategory === category.id ? "var(--surface)" : "transparent", color: "var(--text)", cursor: "pointer", minWidth: 0 }}
          >
            <span style={{ display: "block", fontWeight: 650 }}>{category.label}</span><span style={{ display: "block", marginTop: "0.2rem", color: "var(--text-secondary)", fontSize: "0.78rem", lineHeight: 1.35 }}>{category.description}</span>
          </button>)}
        </nav>
        <div id="settings-panel" tabIndex={-1} role="tabpanel" aria-labelledby={`settings-tab-${activeCategory}`} aria-busy={!entryReady} aria-label={categories.find((item) => item.id === activeCategory)?.label}>
          {!entryReady ? (
            <section className="mobile-settings-card" role="status">
              <p className="mobile-settings-hint">Getting your care information ready. You can choose a Settings category while this loads.</p>
            </section>
          ) : <>
          {activeCategory === "appearance" && <section className="mobile-settings-card" id="settings-appearance">
            <h2 className="mobile-settings-card-title">How SolenOS looks</h2>
            <p className="mobile-settings-hint">Change the colour theme or make text larger using Display in the workspace header. These choices affect how this device shows SolenOS; they do not change your family’s Care Record.</p>
            <ContextualHelp label="Where are these choices saved?">
              <p>Theme and text-size choices are saved in this device’s browser. If the browser cannot save them, they apply only until this session ends. They are not shared with other caregivers or devices.</p>
            </ContextualHelp>
            <Link href="#solenos-display-trigger" className="settings-section-summary-action">Go to Display controls</Link>
          </section>}
          {activeCategory === "personal" && <div style={{ display: "grid", gap: "0.85rem" }}><div id="settings-profile"><ProfileCard /></div><div id="settings-caregiver-preferences"><CaregiverPreferencesCard /></div><div id="settings-caregiver-adaptation"><CaregiverAdaptationCard /></div></div>}
          {activeCategory === "notifications" && <section className="mobile-settings-card" id="settings-notifications"><h2 className="mobile-settings-card-title">Notifications</h2><p className="mobile-settings-hint">Manage care reminders, quiet hours and updates from your care record.</p><Link href="/workspace/notifications" className="settings-section-summary-action">Open notifications</Link></section>}
          {activeCategory === "access" && <div style={{ display: "grid", gap: "0.85rem" }}><div id="settings-account"><AccountCard onSignedOut={() => setActiveCategory("access")} /></div><div id="settings-caregivers"><CaregiverAccessPanel enabled /></div><div id="settings-security"><IdentityDeviceRecoveryPanel /></div></div>}
          {activeCategory === "privacy" && <div style={{ display: "grid", gap: "0.85rem" }}><div id="settings-privacy"><PrivacyCard /></div><div id="settings-help"><LegalCard /><ProductCard /></div></div>}
          </>}
        </div>
      </div>
    </div>
  );
}
