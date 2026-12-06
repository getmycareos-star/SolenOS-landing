"use client";

import { useCallback, useState } from "react";
import { deleteJSON, getJSON } from "@/api/client";

type FeedbackItem = {
  id: string;
  category: string;
  workflow: string | null;
  rating: number | null;
  detail: string | null;
  status: string;
  created_at: string;
};

const categoryLabels: Record<string, string> = {
  confusing: "Something was confusing",
  difficult: "Something was difficult",
  missing_feature: "Feature suggestion",
  incorrect_ai: "Information seemed wrong",
  missing_context: "Missing context",
  too_many_questions: "Too many questions",
  document_problem: "Document problem",
  positive: "Helpful response",
  other: "Other feedback",
  help_improve: "General feedback",
  human_validation: "Understanding feedback",
};

export function ProductLearningHistory() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await getJSON("/learning/feedback") as FeedbackItem[];
      setItems(Array.isArray(result) ? result : []);
      setLoaded(true);
    } catch {
      setError("We couldn't load the feedback you've sent. Try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && !loaded && !loading) await load();
  };

  const withdraw = async (id: string) => {
    if (withdrawingId) return;
    setWithdrawingId(id);
    setError(null);
    try {
      await deleteJSON("/learning/feedback/" + encodeURIComponent(id));
      setItems(current => current.filter(item => item.id !== id));
      setConfirmingId(null);
    } catch {
      setError("We couldn't withdraw this feedback. Your saved choice has not changed.");
    } finally {
      setWithdrawingId(null);
    }
  };

  return (
    <section className="product-learning-history" aria-label="Feedback history">
      <button type="button" className="link-button" onClick={() => void toggle()} aria-expanded={open}>
        {open ? "Hide feedback you've sent" : "View or withdraw feedback you've sent"}
      </button>
      {open && (
        <div className="product-learning-history-content">
          <p className="panel-muted">This list contains feedback you chose to send. Withdrawing an item removes its detail from future review.</p>
          {loading && <p className="panel-muted" role="status">Loading your feedback…</p>}
          {error && <p className="panel-muted" role="alert">{error} <button type="button" className="link-button" onClick={() => void load()}>Try again</button></p>}
          {!loading && loaded && items.length === 0 && <p className="panel-muted">You haven't sent any feedback that is still available for review.</p>}
          {items.map(item => (
            <article className="product-learning-history-item" key={item.id}>
              <p><strong>{categoryLabels[item.category] ?? "Feedback"}</strong></p>
              <p className="panel-muted">{item.workflow ?? "General"} · {new Date(item.created_at).toLocaleDateString()}</p>
              {item.rating !== null && <p className="panel-muted">Your rating: {item.rating} of 5</p>}
              {item.detail && <p>{item.detail}</p>}
              {confirmingId === item.id ? (
                <div className="situation-actions">
                  <span className="panel-muted">Withdraw this feedback from review?</span>
                  <button type="button" className="workspace-primary" disabled={withdrawingId !== null} onClick={() => void withdraw(item.id)}>
                    {withdrawingId === item.id ? "Withdrawing…" : "Confirm withdrawal"}
                  </button>
                  <button type="button" className="workspace-secondary" disabled={withdrawingId !== null} onClick={() => setConfirmingId(null)}>Keep it</button>
                </div>
              ) : (
                <button type="button" className="link-button" disabled={withdrawingId !== null} onClick={() => setConfirmingId(item.id)}>Withdraw feedback</button>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
