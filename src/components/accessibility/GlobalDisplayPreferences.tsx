"use client";

import { useEffect, useRef, useState } from "react";

type ThemePreference = "light" | "dark" | "system";
type TextScale = "100" | "125" | "150" | "200";
type Preferences = { theme: ThemePreference; scale: TextScale };

const STORAGE_KEY = "solenos_display_preferences_v1";
const DEFAULTS: Preferences = { theme: "light", scale: "100" };

function validPreferences(value: unknown): Preferences {
  if (!value || typeof value !== "object") return DEFAULTS;
  const candidate = value as Partial<{ theme: unknown; scale: unknown }>;
  const scale: TextScale =
    candidate.scale === "125" || candidate.scale === "150" || candidate.scale === "200"
      ? candidate.scale
      : "100";
  return {
    theme:
      candidate.theme === "light" || candidate.theme === "dark" || candidate.theme === "system"
        ? candidate.theme
        : DEFAULTS.theme,
    scale,
  };
}

export function GlobalDisplayPreferences() {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULTS);
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "session-only">("saved");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const saved = validPreferences(JSON.parse(stored));
        // "system" was the previous first-run default. Migrate that legacy
        // default to the new SolenOS light default while preserving an
        // explicitly selected dark theme.
        setPrefs(saved.theme === "system" ? { ...saved, theme: "light" } : saved);
      }
    } catch {
      // Keep safe defaults when browser storage is unavailable or corrupt.
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const root = document.documentElement;
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");

    const applyTheme = () => {
      const resolvedTheme =
        prefs.theme === "system" ? (systemTheme.matches ? "dark" : "light") : prefs.theme;
      root.dataset.solenosTheme = resolvedTheme;
      root.style.colorScheme = resolvedTheme;
    };

    applyTheme();
    if (prefs.theme === "system") {
      systemTheme.addEventListener("change", applyTheme);
    }

    root.style.setProperty("--solenos-text-scale", String(Number(prefs.scale) / 100));
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
      setSaveState("saved");
    } catch {
      // The active preference still applies for this session.
      setSaveState("session-only");
    }

    return () => {
      systemTheme.removeEventListener("change", applyTheme);
    };
  }, [prefs, ready]);

  useEffect(() => {
    if (!open) return;

    const closeOnOutsidePress = (event: PointerEvent) => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    };

    document.addEventListener("pointerdown", closeOnOutsidePress);
    document.addEventListener("keydown", closeOnEscape);
    panelRef.current?.focus({ preventScroll: true });

    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePress);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function update(next: Partial<Preferences>) {
    setPrefs((current) => ({ ...current, ...next }));
  }

  return (
    <div ref={containerRef} className={`solenos-display-preferences${open ? " is-open" : ""}`}>
      <button
        ref={triggerRef}
        id="solenos-display-trigger"
        type="button"
        className="solenos-display-trigger"
        aria-expanded={open}
        aria-controls="solenos-display-panel"
        aria-label="Display and accessibility settings"
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true">Aa</span>
        <span>Display</span>
      </button>
      {open && (
        <section ref={panelRef} id="solenos-display-panel" className="solenos-display-panel" role="dialog" aria-modal="false" aria-labelledby="solenos-display-panel-title" tabIndex={-1}>
          <div className="solenos-display-panel-heading">
            <h2 id="solenos-display-panel-title">Display & accessibility</h2>
            <button type="button" className="solenos-display-close" onClick={() => { setOpen(false); triggerRef.current?.focus({ preventScroll: true }); }} aria-label="Close display settings">×</button>
          </div>
          <fieldset>
            <legend>Colour theme</legend>
            {(["light", "dark", "system"] as const).map((theme) => (
              <label key={theme}>
                <input type="radio" name="solenos-theme" value={theme} checked={prefs.theme === theme} onChange={() => update({ theme })} />
                {theme === "system" ? "System default" : theme === "light" ? "Light" : "Dark"}
              </label>
            ))}
          </fieldset>
          <fieldset>
            <legend>Font size</legend>
            {(["100", "125", "150", "200"] as const).map((scale) => (
              <label key={scale}>
                <input type="radio" name="solenos-text-scale" value={scale} checked={prefs.scale === scale} onChange={() => update({ scale })} />
                {scale === "100" ? "Default (100%)" : `${scale}%`}
              </label>
            ))}
          </fieldset>
          <p className="solenos-display-note" role="status">{saveState === "saved" ? "Your display preferences are saved on this device." : "Your display preferences apply for this session but could not be saved on this device."}</p>
        </section>
      )}
    </div>
  );
}
