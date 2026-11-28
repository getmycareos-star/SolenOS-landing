"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { KeyRound, MonitorSmartphone, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { getAnonymousAccessToken, getJSON, postJSON, deleteJSON, signInToAccount } from "@/api/client";
import { caregiverSafeAssistantText } from "@/lib/caregiver-language";

type Device = {
  id: string;
  label: string;
  platform: string | null;
  trust_status: string;
  last_seen_at: string | null;
  created_at: string | null;
  recovery_can_use_device_alone: boolean;
};

const INSTALLATION_KEY = "solenos_device_installation_key_v1";
const RECOVERY_SUCCESS_STORAGE_KEY = "solenos_identity_recovery_success_v1";
export const IDENTITY_RECOVERY_SECTION_OPEN_STORAGE_KEY = "solenos_identity_recovery_section_open_v1";
const RECOVERY_SUCCESS_MESSAGE = "Your account is ready. You are signed in on this device.";

function getInstallationKey(): string {
  let key = window.localStorage.getItem(INSTALLATION_KEY);
  if (!key) {
    key = typeof window.crypto?.randomUUID === "function"
      ? window.crypto.randomUUID() + window.crypto.randomUUID()
      : Array.from(window.crypto.getRandomValues(new Uint8Array(32)), (v) => v.toString(16).padStart(2, "0")).join("");
    window.localStorage.setItem(INSTALLATION_KEY, key);
  }
  return key;
}

export function IdentityDeviceRecoveryPanel() {
  const { show, render } = useToast();
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [requiresSignIn, setRequiresSignIn] = useState(false);
  const [savingDevice, setSavingDevice] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [replacementRecoveryCode, setReplacementRecoveryCode] = useState("");
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [error, setError] = useState("");

  const loadDevices = useCallback(async () => {
    setLoading(true);
    setError("");
    if (!getAnonymousAccessToken()) {
      setDevices([]);
      setRequiresSignIn(true);
      setLoading(false);
      return;
    }
    setRequiresSignIn(false);
    try {
      const result = await getJSON("/identity/devices") as { devices: Device[] };
      setDevices(result.devices ?? []);
    } catch {
      setError("We couldn't load the devices linked to your account. Your Care Record has not been changed.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadDevices(); }, [loadDevices]);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(RECOVERY_SUCCESS_STORAGE_KEY);
      if (!raw) return;
      window.sessionStorage.removeItem(RECOVERY_SUCCESS_STORAGE_KEY);
      const saved = JSON.parse(raw) as { message?: unknown; recovery_code?: unknown };
      if (saved.message === RECOVERY_SUCCESS_MESSAGE) {
        setRecoveryMessage(RECOVERY_SUCCESS_MESSAGE);
      }
      if (
        typeof saved.recovery_code === "string" &&
        saved.recovery_code.length >= 32 &&
        saved.recovery_code.length <= 200
      ) {
        setReplacementRecoveryCode(saved.recovery_code);
      }
    } catch {
      // Recovery confirmation is best-effort UI continuity; the server recovery
      // operation and authenticated identity do not depend on session storage.
    }
  }, []);

  useEffect(() => {
    if (!recoveryMessage) return;
    try { window.sessionStorage.removeItem(RECOVERY_SUCCESS_STORAGE_KEY); } catch {}
  }, [recoveryMessage]);

  const registerThisDevice = async () => {
    if (!getAnonymousAccessToken()) {
      setError("Sign in or restore your account before adding this device.");
      return;
    }
    setSavingDevice(true);
    setError("");
    try {
      const result = await postJSON("/identity/devices", {
        installation_key: getInstallationKey(),
        label: "This device",
        platform: typeof navigator === "undefined" ? "unknown" : navigator.platform || "browser",
      }) as { device: Device };
      show(
        result.device.trust_status === "verified"
          ? "This device is linked to your account."
          : "This device was added. Sign in to your account here to finish setting it up.",
        "success",
      );
      await loadDevices();
    } catch (e) {
      setError("We couldn't add this device. Please try again.");
    } finally {
      setSavingDevice(false);
    }
  };

  const revokeDevice = async (device: Device) => {
    setRevokingId(device.id);
    setError("");
    try {
      await deleteJSON(`/identity/devices/${encodeURIComponent(device.id)}`);
      setDevices((current) => current.filter((item) => item.id !== device.id));
      show("Device access removed.", "success");
    } catch (e) {
      setError("We couldn't remove this device from your account. Please try again.");
    } finally {
      setRevokingId(null);
    }
  };

  const recoverAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRecoveryBusy(true);
    setRecoveryMessage("");
    setReplacementRecoveryCode("");
    setError("");
    try {
      const response = await fetch("/api/v1/accounts/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, recovery_code: recoveryCode, new_password: newPassword }),
      });
      const body = await response.json().catch(() => ({})) as {
        message?: string;
        detail?: string;
        recovery_code?: string;
      };
      if (!response.ok) throw new Error(body.detail || "We couldn't recover this account.");
      // Preserve the one-time recovery result before sign-in changes the active
      // identity and can remount this panel. The remounted panel consumes it.
      const recoveryCodeToShow = typeof body.recovery_code === "string" ? body.recovery_code : "";
      try {
        window.sessionStorage.setItem(RECOVERY_SUCCESS_STORAGE_KEY, JSON.stringify({
          message: RECOVERY_SUCCESS_MESSAGE,
          recovery_code: recoveryCodeToShow,
        }));
      } catch {
        // If storage is unavailable, the still-mounted panel can render local state below.
      }
      // Keep the recovery section open if the identity change remounts Settings.
      // Otherwise the one-time recovery code and success notice would be hidden.
      try {
        window.sessionStorage.setItem(IDENTITY_RECOVERY_SECTION_OPEN_STORAGE_KEY, "1");
      } catch {
        // Recovery remains successful even when browser session storage is unavailable.
      }
      // The recovery endpoint revokes every old session. Sign in immediately
      // with the new password to establish a fresh bearer on this device.
      await signInToAccount(email, newPassword);
      await loadDevices();
      setRecoveryMessage(RECOVERY_SUCCESS_MESSAGE);
      setReplacementRecoveryCode(recoveryCodeToShow);
      setRecoveryCode("");
      setNewPassword("");
      show("You're back in your account.", "success");
    } catch (e) {
      try { window.sessionStorage.removeItem(RECOVERY_SUCCESS_STORAGE_KEY); } catch {}
      setError("We couldn't recover this account. Check your details and try again.");
    } finally {
      setRecoveryBusy(false);
    }
  };

  return (
    <section className="mobile-settings-card" aria-labelledby="identity-security-title">
      <h2 id="identity-security-title" className="mobile-settings-card-title">
        <ShieldCheck size={16} aria-hidden /> Devices and account access
      </h2>
      <p className="mobile-settings-hint">
        You can use your Care Record without creating an account. Adding a device helps you recognize it later, but this device alone cannot confirm who you are or recover your account.
      </p>
      {loading && <p className="mobile-settings-hint" role="status">Loading devices…</p>}
      {error && <p className="mobile-settings-hint" role="alert">{error}</p>}
      {!loading && requiresSignIn && (
        <p className="mobile-settings-hint">
          Sign in or restore your account to see the devices linked to it. You can restore access below.
        </p>
      )}
      {!loading && !requiresSignIn && devices.length === 0 && <p className="mobile-settings-hint">No devices are linked to your account yet.</p>}
      {devices.map((device) => (
        <div key={device.id} className="mobile-settings-row" style={{ alignItems: "flex-start" }}>
          <span>
            <span className="mobile-settings-label"><MonitorSmartphone size={14} aria-hidden /> {caregiverSafeAssistantText(device.label) || "This device"}</span>
            <span className="mobile-settings-hint">
              {device.trust_status === "verified" ? "Linked to your account" : device.trust_status === "unverified" ? "Not set up yet" : "Status not available"}
            </span>
            <span className="mobile-settings-hint">This device alone cannot help you recover your account.</span>
          </span>
          <Button variant="destructive" disabled={revokingId !== null} loading={revokingId === device.id} onClick={() => void revokeDevice(device)}>
            {revokingId === device.id ? undefined : <><Trash2 size={14} aria-hidden /> Remove device</>}
          </Button>
        </div>
      ))}
      <div className="mobile-settings-actions">
        <Button variant="primary" disabled={savingDevice || loading || requiresSignIn} loading={savingDevice} onClick={() => void registerThisDevice()}>
          {savingDevice ? undefined : "Add this device"}
        </Button>
        <Button variant="secondary" disabled={loading} onClick={() => void loadDevices()}>Refresh</Button>
      </div>
      <div style={{ borderTop: "1px solid var(--border, #d8ded8)", marginTop: "1rem", paddingTop: "1rem" }}>
        <h3 className="mobile-settings-label"><KeyRound size={14} aria-hidden /> Get back into your account</h3>
        <p className="mobile-settings-hint">
          Use the recovery code you saved when you created your account or last changed the code. This resets your password and signs out all devices. A registered device alone cannot recover your account.
        </p>
        <form onSubmit={(event) => void recoverAccount(event)} style={{ display: "grid", gap: "0.7rem" }}>
          <label className="mobile-settings-label" htmlFor="identity-recovery-email">Account email
            <input id="identity-recovery-email" className="mobile-settings-input" type="email" autoComplete="email" required maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label className="mobile-settings-label" htmlFor="identity-recovery-code">Recovery code
            <input id="identity-recovery-code" className="mobile-settings-input" type="text" autoComplete="off" required minLength={32} maxLength={200} value={recoveryCode} onChange={(event) => setRecoveryCode(event.target.value)} />
          </label>
          <label className="mobile-settings-label" htmlFor="identity-recovery-password">New password
            <input id="identity-recovery-password" className="mobile-settings-input" type="password" autoComplete="new-password" required minLength={12} maxLength={256} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
          </label>
          <Button type="submit" variant="secondary" loading={recoveryBusy} disabled={recoveryBusy}>
            {recoveryBusy ? undefined : "Restore account access"}
          </Button>
        </form>
        {recoveryMessage && <p className="mobile-settings-hint" role="status">{recoveryMessage}</p>}
        {replacementRecoveryCode && (
          <div className="mobile-settings-hint" role="alert" style={{ border: "1px solid var(--border, #d8ded8)", borderRadius: "0.75rem", padding: "0.8rem" }}>
            <strong>Save your new recovery code.</strong>
            <code style={{ display: "block", overflowWrap: "anywhere", userSelect: "all", padding: "0.5rem 0" }}>{replacementRecoveryCode}</code>
            <Button type="button" variant="secondary" onClick={() => setReplacementRecoveryCode("")}>I have saved the code</Button>
          </div>
        )}
      </div>
      {render()}
    </section>
  );
}
