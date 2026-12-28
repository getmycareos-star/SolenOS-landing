import { useId, type ReactNode } from "react";
import Link from "next/link";
import { ContextualHelp } from "@/components/ui/ContextualHelp";

type FeatureIntroductionProps = {
  title: string;
  titleId?: string;
  purpose: string;
  actionLabel: string;
  actionHref: string;
  help?: ReactNode;
  className?: string;
};

/** A compact, accessible orientation whose action targets a real feature workflow. */
export function FeatureIntroduction({ title, titleId: providedTitleId, purpose, actionLabel, actionHref, help, className = "" }: FeatureIntroductionProps) {
  const generatedTitleId = useId();
  const titleId = providedTitleId || generatedTitleId;
  return (
    <section className={`feature-introduction ${className}`.trim()} aria-labelledby={titleId}>
      <div className="feature-introduction-copy">
        <h1 id={titleId}>{title}</h1>
        <p>{purpose}</p>
        {help ? <ContextualHelp className="feature-introduction-help" label="More about this">{help}</ContextualHelp> : null}
      </div>
      <Link
        className="feature-introduction-action"
        href={actionHref}
        onClick={() => {
          if (!actionHref.startsWith("#")) return;
          const targetId = actionHref.slice(1);
          window.requestAnimationFrame(() => {
            document.getElementById(targetId)?.focus({ preventScroll: true });
          });
        }}
      >{actionLabel}</Link>
    </section>
  );
}
