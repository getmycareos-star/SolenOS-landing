import type { ReactNode } from "react";

export function ContextualHelp({ label = "Why does this matter?", children, className = "" }: { label?: string; children: ReactNode; className?: string }) {
  return (
    <details className={`contextual-help ${className}`.trim()}>
      <summary>{label}</summary>
      <div className="contextual-help-content">{children}</div>
    </details>
  );
}
