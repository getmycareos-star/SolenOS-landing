import type { ReactNode } from "react";
import Link from "next/link";

type FeatureIntroductionProps = {
  title: string;
  purpose: string;
  actionLabel: string;
  actionHref: string;
  help?: ReactNode;
  className?: string;
};

/**
 * Compact, accessible feature orientation. The action must point to a real
 * control or workflow anchor supplied by the consuming feature.
 */
export function FeatureIntroduction({
  title,
  purpose,
  actionLabel,
  actionHref,
  help,
  className = "",
}: FeatureIntroductionProps) {
  return (
    <section className={`feature-introduction ${className}`.trim()} aria-labelledby="feature-introduction-title">
      <div className="feature-introduction-copy">
        <h1 id="feature-introduction-title">{title}</h1>
        <p>{purpose}</p>
        {help ? <div className="feature-introduction-help">{help}</div> : null}
      </div>
      <Link className="feature-introduction-action" href={actionHref}>
        {actionLabel}
      </Link>
    </section>
  );
}
