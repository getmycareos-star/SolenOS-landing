export type TodayFollowUp = {
  id: string;
  title: string;
  status: string;
  dependency_review_required?: boolean;
  review_at: string | null;
  deadline_at: string | null;
  updated_at?: string;
};

const CLOSED_FOLLOW_UP_STATUSES = new Set([
  "resolved", "closed", "completed", "answered", "reconciled",
  "withdrawn", "retracted", "superseded", "cancelled", "canceled",
  "dismissed", "not_applicable", "known",
]);

/**
 * A closed responsibility is not an outstanding task. The exception is a
 * closed step whose dependency review is still pending: it must remain visible
 * until the care-record reassessment has been reviewed.
 */
export function isOutstandingFollowUp(item: TodayFollowUp): boolean {
  const status = String(item.status ?? "").trim().toLowerCase();
  return item.dependency_review_required === true || !CLOSED_FOLLOW_UP_STATUSES.has(status);
}
