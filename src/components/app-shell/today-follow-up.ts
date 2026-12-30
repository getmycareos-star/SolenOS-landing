export type TodayFollowUp = {
  id: string;
  title: string;
  status: string;
  dependency_review_required?: boolean;
  review_at: string | null;
  deadline_at: string | null;
  updated_at?: string;
  owner_label?: string | null;
  assigned_caregiver_id?: string | null;
  overdue?: boolean;
  priority?: string | null;
  priority_reasons?: string[] | null;
  dependency_blocked?: boolean;
  description?: string | null;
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

function timestamp(value: string | null | undefined): number {
  if (!value) return Number.POSITIVE_INFINITY;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
}

/** Sort only on persisted deadline/priority facts; never infer clinical urgency. */
export function sortTodayFollowUps<T extends TodayFollowUp>(items: T[]): T[] {
  return [...items].sort((left, right) => {
    const overdueOrder = Number(right.overdue === true) - Number(left.overdue === true);
    if (overdueOrder) return overdueOrder;
    const deadlineOrder = timestamp(left.deadline_at) - timestamp(right.deadline_at);
    if (deadlineOrder) return deadlineOrder;
    const reviewOrder = timestamp(left.review_at) - timestamp(right.review_at);
    if (reviewOrder) return reviewOrder;
    const priorityRank = (value: string | null | undefined) => {
      switch (String(value ?? "").trim().toLowerCase()) {
        case "critical": return 0;
        case "high": return 1;
        case "medium": return 2;
        case "low": return 3;
        default: return 4;
      }
    };
    return priorityRank(left.priority) - priorityRank(right.priority)
      || left.id.localeCompare(right.id);
  });
}
