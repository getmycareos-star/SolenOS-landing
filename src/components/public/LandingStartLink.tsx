"use client";

import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";

type LandingStartLinkProps = {
  href: string;
  className?: string;
  children: ReactNode;
};

const LANDING_COMPLETED_COOKIE = "solenos_landing_completed";
const LANDING_COMPLETED_MAX_AGE = 60 * 60 * 24 * 365;

export default function LandingStartLink({ href, className, children }: LandingStartLinkProps) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    try {
      window.performance.mark("solenos.journey.landing-cta");
    } catch {
      // Local timing instrumentation must never affect navigation.
    }

    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) return;

    event.preventDefault();
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${LANDING_COMPLETED_COOKIE}=1; Path=/; Max-Age=${LANDING_COMPLETED_MAX_AGE}; SameSite=Lax${secure}`;
    // Replace rather than push: browser Back should not reopen the marketing page.
    window.location.replace(href);
  };

  return (
    <Link href={href} className={className} onClick={handleClick}>
      {children}
    </Link>
  );
}
