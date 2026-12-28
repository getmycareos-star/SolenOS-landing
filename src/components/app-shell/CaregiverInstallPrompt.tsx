"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { LivingArchiveMark, SolenosWordmark } from "@/components/brand";
import styles from "./CaregiverInstallPrompt.module.css";

export type CaregiverInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type Props = {
  promptEvent: CaregiverInstallPromptEvent | null;
  onPromptConsumed: () => void;
};

const DISMISS_KEY = "solenos_install_prompt_dismissed_at";
const INSTALLED_KEY = "solenos_app_installed";
const DISMISS_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;
const CAREGIVER_IMAGE_URL = "/images/hero-caregiving-fallback.svg";

export function CaregiverInstallPrompt({ promptEvent, onPromptConsumed }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [installMessage, setInstallMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const installButtonRef = useRef<HTMLButtonElement | null>(null);

  const dismiss = useCallback(() => {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // The prompt remains dismissible when browser storage is unavailable.
    }
    setIsOpen(false);
  }, []);

  useEffect(() => {
    if (!promptEvent) {
      setIsOpen(false);
      return;
    }

    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;

    if (isStandalone) {
      onPromptConsumed();
      return;
    }

    try {
      if (window.localStorage.getItem(INSTALLED_KEY) === "1") {
        onPromptConsumed();
        return;
      }
      const dismissedAt = Number(window.localStorage.getItem(DISMISS_KEY));
      if (dismissedAt > 0 && Date.now() - dismissedAt < DISMISS_COOLDOWN_MS) return;
    } catch {
      // If storage is blocked, show the prompt once this browser offers installation.
    }

    const timeout = window.setTimeout(() => setIsOpen(true), 1800);
    return () => window.clearTimeout(timeout);
  }, [promptEvent, onPromptConsumed]);

  useEffect(() => {
    const handleInstalled = () => {
      try {
        window.localStorage.setItem(INSTALLED_KEY, "1");
      } catch {
        // Installation itself is controlled by the browser, not this preference.
      }
      setIsOpen(false);
      onPromptConsumed();
    };

    window.addEventListener("appinstalled", handleInstalled);
    return () => window.removeEventListener("appinstalled", handleInstalled);
  }, [onPromptConsumed]);

  useEffect(() => {
    if (!isOpen) return;

    const dialog = dialogRef.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    installButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;

      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'),
      ).filter((element) => !element.hasAttribute("hidden") && element.getAttribute("aria-hidden") !== "true");
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [isOpen, dismiss]);

  const install = async () => {
    if (!promptEvent || isInstalling) return;
    setIsInstalling(true);
    setInstallMessage(null);

    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "dismissed") {
        try {
          window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
        } catch {
          // A failed preference write must not block closing the prompt.
        }
      }
      setIsOpen(false);
      onPromptConsumed();
    } catch {
      setInstallMessage("Your browser couldn't open the install window. You can use its menu to install SolenOS.");
      onPromptConsumed();
    } finally {
      setIsInstalling(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className={styles.backdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <section
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="solenos-caregiver-install-title"
        aria-describedby="solenos-caregiver-install-description"
        tabIndex={-1}
      >
        <button type="button" className={styles.close} aria-label="Close install message" onClick={dismiss}>
          <X size={19} aria-hidden="true" />
        </button>

        <div className={styles.imagePanel}>
          <img src={CAREGIVER_IMAGE_URL} alt="A family caregiver sitting beside an older relative at home." loading="eager" decoding="async" />
        </div>

        <div className={styles.content}>
          <div className={styles.brand} aria-label="solenos">
            <LivingArchiveMark size="sm" className={styles.brandMark} />
            <SolenosWordmark size="md" as="span" />
          </div>

          <p className={styles.eyebrow}>FOR FAMILY CAREGIVERS</p>
          <h2 id="solenos-caregiver-install-title">
            Caring for someone you love is a lot to carry. You don't have to keep it all in your head.
          </h2>

          <p className={styles.description}>
            So much can happen between appointments. It's easy to lose track of the little changes, important
            conversations and things that still need attention. SolenOS helps you:
          </p>

          <ul className={styles.questions} aria-label="What solenos helps you understand">
            <li>What's happening?</li>
            <li>What changed?</li>
            <li>What deserves attention?</li>
            <li>What should I ask?</li>
          </ul>

          <p id="solenos-caregiver-install-description" className={styles.description}>
            Bring daily updates, care history, documents and important details together in one place. Be more
            informed, feel less overwhelmed and stay connected to their care journey.
          </p>

          {installMessage && <p className={styles.installMessage} role="status">{installMessage}</p>}

          <div className={styles.actions}>
            <button
              ref={installButtonRef}
              type="button"
              className={styles.installButton}
              onClick={() => void install()}
              disabled={isInstalling}
            >
              {isInstalling ? "Opening install…" : "Install SolenOS"}
            </button>
            <button type="button" className={styles.laterButton} onClick={dismiss}>
              Maybe later
            </button>
          </div>

          <p className={styles.tagline}>The care journey, remembered.</p>
        </div>
      </section>
    </div>
  );
}
