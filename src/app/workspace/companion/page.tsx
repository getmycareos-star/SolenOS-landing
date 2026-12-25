"use client";

import dynamic from "next/dynamic";
import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { BrandLoading } from "@/components/brand";
import { recordProductUsageEvent } from "@/api/client";
import { FeatureIntroduction } from "@/components/ui/FeatureIntroduction";

const Companion = dynamic(() => import("@/components/workflows/AICompanion"), {
  ssr: false,
  loading: () => <BrandLoading animate message="Opening your Care Assistant…" />,
});

function WorkspaceHomeInner() {
  useEffect(() => { recordProductUsageEvent("workflow_started", "companion", { entry_point: "workspace_companion" }); }, []);
  const searchParams = useSearchParams();
  const promptValues = searchParams.getAll("prompt");
  const hasSinglePrompt = promptValues.length === 1;
  const rawPrompt = hasSinglePrompt ? promptValues[0] : null;
  const prompt = rawPrompt?.trim().slice(0, 4000) || null;

  useEffect(() => {
    if (hasSinglePrompt && rawPrompt?.trim()) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has("prompt")) return;
    params.delete("prompt");
    const remainingQuery = params.toString();
    const nextUrl = window.location.pathname + (remainingQuery ? `?${remainingQuery}` : "") + window.location.hash;
    window.history.replaceState(window.history.state, "", nextUrl);
  }, [hasSinglePrompt, rawPrompt]);
  return (
    <div className="mobile-screen feature-page companion-route solenos-companion-home">
      <FeatureIntroduction
        className="companion-feature-introduction"
        title="Care Assistant"
        purpose="Ask questions about the care information your family has saved. See what is recorded, what is uncertain and what still needs checking."
        actionLabel="Ask a question"
        actionHref="#companion-message-input"
        help={<p>Try: “What changed since the last appointment?”, “What questions remain unanswered?” or “What have we recorded about recent falls?”</p>}
      />
      <Companion home initialPrompt={prompt} />
      <style jsx global>{`
        .solenos-companion-home {
          display: flex;
          flex-direction: column;
          width: 100%;
          height: calc(100dvh - 186px);
          min-height: 420px;
          max-width: none;
          padding: 14px clamp(10px, 2.2vw, 28px) 18px;
          overflow: hidden;
        }
        .solenos-companion-home .companion-feature-introduction {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          width: min(100%, 920px);
          margin: 0 auto 10px;
          padding: 10px 14px;
          border: 1px solid #dce5dc;
          border-radius: 12px;
          background: var(--theme-panel-bg, #fff);
          color: var(--theme-field-fg, #26392c);
        }
        .solenos-companion-home .feature-introduction-copy { min-width: 0; }
        .solenos-companion-home .feature-introduction h1 { margin: 0; font-size: 15px; line-height: 1.3; }
        .solenos-companion-home .feature-introduction-copy > p { margin: 3px 0 0; font-size: 12px; line-height: 1.45; }
        .solenos-companion-home .feature-introduction-help p { margin: 3px 0 0; color: var(--text-secondary); font-size: 11px; line-height: 1.4; }
        .solenos-companion-home .feature-introduction-action { display: inline-flex; min-height: 42px; flex: 0 0 auto; align-items: center; justify-content: center; padding: 8px 12px; border-radius: 9px; background: var(--theme-action-bg, #294333); color: var(--theme-action-fg, #fff); font-size: 12px; font-weight: 700; text-decoration: none; }
        .solenos-companion-home .feature-introduction-action:focus-visible { outline: 3px solid var(--theme-link, #527d58); outline-offset: 3px; }
        .solenos-companion-home .companion-shell {
          display: flex;
          flex: 1 1 auto;
          width: 100%;
          max-width: 920px;
          height: 100%;
          min-height: 0;
          margin: 0 auto;
          gap: 12px;
        }
        .solenos-companion-home .companion-workspace {
          display: block;
          flex: 1 1 auto;
          min-height: 0;
        }
        .solenos-companion-home .companion-conversation {
          width: 100%;
          height: 100%;
          min-height: 0;
          overflow-y: auto;
          border-radius: 16px;
        }
        .solenos-companion-home .companion-side-note {
          display: none !important;
        }
        .solenos-companion-home .companion-composer-wrap {
          flex: 0 0 auto;
          margin-top: auto;
        }
        @media (max-width: 600px) {
          .solenos-companion-home {
            height: calc(100dvh - 164px);
            min-height: 360px;
            padding: 8px 8px 12px;
          }
          .solenos-companion-home .companion-feature-introduction { align-items: flex-start; padding: 9px 10px; }
          .solenos-companion-home .feature-introduction-help { display: none; }
          .solenos-companion-home .feature-introduction h1 { font-size: 14px; }
          .solenos-companion-home .feature-introduction-copy > p { font-size: 11px; }
          .solenos-companion-home .feature-introduction-action { min-height: 40px; padding: 7px 9px; }
          .solenos-companion-home .companion-shell { gap: 8px; }
          .solenos-companion-home .companion-conversation { border-radius: 13px; }
        }
        @media (max-height: 560px) {
          .solenos-companion-home { height: auto; min-height: 500px; overflow: visible; }
          .solenos-companion-home .companion-shell { min-height: 500px; }
        }
      `}</style>
    </div>
  );
}

export default function WorkspaceHomePage() {
  return (
    <Suspense fallback={<BrandLoading animate message="Opening your Care Assistant…" />}>
      <WorkspaceHomeInner />
    </Suspense>
  );
}
