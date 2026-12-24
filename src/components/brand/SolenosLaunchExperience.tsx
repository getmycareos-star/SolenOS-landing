import type { CSSProperties } from "react";
import { BRAND_COLORS, BRAND_TAGLINE } from "@/lib/brand";
import { LivingArchiveMark, SolenosWordmark } from "@/components/brand";

/**
 * First-paint brand signature.
 *
 * This is deliberately server-rendered and CSS-only: it appears in the initial
 * document, needs no client hydration, and can never hold up workspace access.
 * The underlying route continues rendering and remains interactive throughout.
 */
export function SolenosLaunchExperience() {
  const brandTokens = {
    "--solenos-slate": BRAND_COLORS.slate,
    "--solenos-sage": BRAND_COLORS.sage,
    "--solenos-paper": BRAND_COLORS.paper,
    "--solenos-muted": BRAND_COLORS.muted,
  } as CSSProperties;

  return (
    <div className="solenos-launch" style={brandTokens} aria-hidden="true">
      <div className="solenos-launch__content">
        <div className="solenos-launch__mark-wrap">
          <LivingArchiveMark size="lg" className="solenos-launch__mark" />
        </div>
        <SolenosWordmark
          size="lg"
          as="div"
          className="solenos-launch__wordmark"
        />
        <p className="solenos-launch__tagline">{BRAND_TAGLINE}</p>
      </div>
    </div>
  );
}
