"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { getJSON, postJSON } from "@/api/client";
import { caregiverStatusLabel, caregiverSourceText } from "@/lib/caregiver-language";
import styles from "./today-home.module.css";
import { isOutstandingFollowUp, sortTodayFollowUps, type TodayFollowUp } from "./today-follow-up";

type TodayActivityItem = {
  type: "care_update" | "care_update_corrected" | "document_added";
  id: string;
  title: string;
  recorded_at: string | null;
};

async function loadOutstandingFollowUps(): Promise<{ items: TodayFollowUp[]; total: number }> {
  const pageSize = 100;
  const response = await getJSON(
    `/open-loops?status=open&sort=attention&limit=${pageSize}&offset=0`,
  ) as { items?: unknown; count?: unknown };
  if (
    !Array.isArray(response.items) ||
    typeof response.count !== "number" ||
    !Number.isInteger(response.count) ||
    response.count < 0 ||
    response.items.length > pageSize ||
    response.items.length > response.count
  ) {
    throw new Error("The saved follow-ups could not be checked completely.");
  }
  const rows = response.items as TodayFollowUp[];
  if (rows.some((row) =>
    !row ||
    typeof row.id !== "string" ||
    !row.id ||
    typeof row.title !== "string" ||
    typeof row.status !== "string"
  )) {
    throw new Error("The saved follow-up list contained an incomplete record.");
  }
  const seenIds = new Set<string>();
  for (const row of rows) {
    if (seenIds.has(row.id)) throw new Error("The saved follow-up list contained duplicate records.");
    seenIds.add(row.id);
  }
  return { items: sortTodayFollowUps(rows.filter(isOutstandingFollowUp)), total: response.count };
}

type TodayActivityResponse = {
  visit_id: string;
  opened_at: string | null;
  previous_visit_at: string | null;
  first_visit: boolean;
  activity: TodayActivityItem[];
  follow_ups: TodayFollowUp[];
  activity_complete: boolean;
  activity_truncated: boolean;
  documents_visible: boolean;
  requires_acknowledgement: boolean;
};

function displayDate(value: string | null): string {
  if (!value) return "Date not available";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Date not available";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(parsed);
}

function activityHref(item: TodayActivityItem): string {
  return item.type === "document_added"
    ? "/workspace/documents"
    : "/workspace/care-continuity";
}

export function TodayRecentActivity() {
  const visitId = useRef<string | null>(null);
  const [result, setResult] = useState<TodayActivityResponse | null>(null);
  const [outstandingFollowUps, setOutstandingFollowUps] = useState<TodayFollowUp[] | null>(null);
  const [outstandingFollowUpCount, setOutstandingFollowUpCount] = useState<number | null>(null);
  const [followUpsFailed, setFollowUpsFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [acknowledgementPending, setAcknowledgementPending] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    setResult(null);
    setAcknowledgementPending(false);

    if (!visitId.current) {
      if (typeof crypto === "undefined" || typeof crypto.randomUUID !== "function") {
        setLoading(false);
        setFailed(true);
        return () => { active = false; };
      }
      visitId.current = crypto.randomUUID();
    }

    setOutstandingFollowUps(null);
    setOutstandingFollowUpCount(null);
    setFollowUpsFailed(false);
    loadOutstandingFollowUps()
      .then((all) => {
        if (active) {
          setOutstandingFollowUps(all.items);
          setOutstandingFollowUpCount(all.total);
        }
      })
      .catch(() => { if (active) setFollowUpsFailed(true); });

    postJSON("/workspace-activity/open", { visit_id: visitId.current })
      .then((response) => {
        if (!active) return;
        const data = response as TodayActivityResponse;
        if (
          !data ||
          data.visit_id !== visitId.current ||
          !Array.isArray(data.activity) ||
          !Array.isArray(data.follow_ups) ||
          typeof data.first_visit !== "boolean" ||
          typeof data.activity_complete !== "boolean" ||
          typeof data.activity_truncated !== "boolean" ||
          typeof data.documents_visible !== "boolean" ||
          typeof data.requires_acknowledgement !== "boolean"
        ) {
          throw new Error("The recent activity response was incomplete.");
        }
        setResult(data);
        setFailed(false);
        setAcknowledgementPending(false);
        if (data.requires_acknowledgement && visitId.current) {
          postJSON("/workspace-activity/acknowledge", { visit_id: visitId.current })
            .then((acknowledgement) => {
              if (!active) return;
              setAcknowledgementPending(
                !acknowledgement || acknowledgement.acknowledged !== true,
              );
            })
            .catch(() => {
              if (active) setAcknowledgementPending(true);
            });
        }
      })
      .catch(() => {
        if (!active) return;
        setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const refreshForPersonChange = () => {
      // Clear previous-person activity before starting the next scoped read.
      visitId.current = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : null;
      setResult(null);
      setOutstandingFollowUps(null);
      setOutstandingFollowUpCount(null);
      setFollowUpsFailed(false);
      setLoading(true);
      setFailed(false);
      setAcknowledgementPending(false);
      setRetryCount((value) => value + 1);
    };
    window.addEventListener("personIdChanged", refreshForPersonChange);
    return () => {
      active = false;
      window.removeEventListener("personIdChanged", refreshForPersonChange);
    };
  }, [retryCount]);

  return (
    <section className={styles.activityPanel} aria-labelledby="today-recent-activity-title">
      <div className={styles.activityHeading}>
        <div>
          <h2 id="today-recent-activity-title">New since your last visit</h2>
          <p>New notes and documents added to the record. Changes in care are summarized above.</p>
        </div>
      </div>

      {loading && (
        <p className={styles.activityMessage} role="status">Checking for new updates…</p>
      )}

      {!loading && failed && (
        <div className={styles.activityMessage} role="alert">
          <p>We couldn’t load your recent updates. Your saved care information has not been changed.</p>
          <button
            className={styles.activityRetry}
            type="button"
            onClick={() => setRetryCount((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      )}

      {!loading && !failed && result && (
        <>
          {result.activity.length > 0 ? (
            <ul className={styles.activityList}>
              {result.activity.map((item) => (
                <li className={styles.activityItem} key={`${item.type}:${item.id}`}>
                  <div className={styles.activityItemCopy}>
                    <span className={styles.activityItemType}>
                      {item.type === "document_added" ? "Document added" : item.type === "care_update_corrected" ? "Care update corrected" : "Care update"}
                    </span>
                    <span className={styles.activityItemTitle}>{item.title || "Saved care information"}</span>
                    <time className={styles.activityItemDate} dateTime={item.recorded_at || undefined}>
                      {displayDate(item.recorded_at)}
                    </time>
                  </div>
                  <Link className={styles.activityItemLink} href={activityHref(item)}>
                    Open
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.activityMessage}>
              {result.first_visit
                ? "This is your first visit. Updates you can access will appear here when you come back."
                : result.activity_complete
                  ? "No new care updates or documents have been added since your last visit."
                  : "No new care updates are available to show here. Some document updates may be hidden because your access is limited."}
            </p>
          )}


          {result.activity_truncated && (
            <p className={styles.activityFootnote}>
              There are more updates than shown here.{" "}
              <Link className={styles.activityItemLink} href="/workspace/care-continuity">Open Care history</Link> to see more.
            </p>
          )}
          {!result.documents_visible && (
            <p className={styles.activityFootnote}>
              Some document updates are not shown because your access is limited.
            </p>
          )}
          {acknowledgementPending && (
            <p className={styles.activityFootnote} role="status">
              These updates may appear again until SolenOS confirms you have seen them.
            </p>
          )}
        </>
      )}

      <div className={styles.followUpBlock} aria-labelledby="today-open-followups-title">
        <h3 id="today-open-followups-title">Follow-ups to review</h3>
        <p>Open care matters and completed steps that need another check.</p>
        {outstandingFollowUpCount !== null && outstandingFollowUpCount > 0 && (
          <p className={styles.activityFootnote}>
            Showing overdue items and the earliest recorded deadlines first. Saved priority is shown where recorded. {outstandingFollowUpCount} outstanding {outstandingFollowUpCount === 1 ? "follow-up" : "follow-ups"} in the record.
            {outstandingFollowUpCount > 100 ? " Open the full list to review the remaining items." : ""}
          </p>
        )}
        {outstandingFollowUps === null && !followUpsFailed && (
          <p className={styles.activityMessage} role="status">Checking saved follow-ups…</p>
        )}
        {followUpsFailed && (
          <div className={styles.activityMessage} role="alert">
            <p>We couldn’t check your saved follow-ups. Some items may still need attention.</p>
            <button
              className={styles.activityRetry}
              type="button"
              onClick={() => setRetryCount((value) => value + 1)}
            >
              Try again
            </button>
          </div>
        )}
        {outstandingFollowUps !== null && outstandingFollowUps.length === 0 && (
          <p className={styles.activityMessage}>There are no open follow-ups in the saved record.</p>
        )}
        {outstandingFollowUps && outstandingFollowUps.length > 0 && (
          <>
            <ul className={styles.followUpList}>
              {outstandingFollowUps.slice(0, 3).map((item) => (
                <li key={item.id}>
                  <span>
                    <strong>{caregiverSourceText(item.title) || "Care follow-up"}</strong>
                    <small>Status: {caregiverStatusLabel(item.status) || "Status not available"}</small>
                    {item.priority && item.priority !== "normal" ? (
                      <small>Saved priority: {caregiverStatusLabel(item.priority) || item.priority}</small>
                    ) : null}
                    {item.priority_reasons?.filter(Boolean).slice(0, 2).map((reason, index) => (
                      <small key={index}>{caregiverSourceText(reason)}</small>
                    ))}
                    {item.owner_label ? (
                      <small>Responsible: {caregiverSourceText(item.owner_label) || "Not available"}</small>
                    ) : item.assigned_caregiver_id ? (
                      <small>A caregiver is assigned, but their name is not available here.</small>
                    ) : (
                      <small>No responsible person is named in this record.</small>
                    )}
                    {item.description ? (
                      <small>{caregiverSourceText(item.description)}</small>
                    ) : null}
                    {item.overdue === true
                      ? <small>Past due</small>
                      : item.deadline_at
                        ? <small>Due {displayDate(item.deadline_at)}</small>
                        : item.review_at
                          ? <small>Review {displayDate(item.review_at)}</small>
                          : null}
                    {item.dependency_blocked === true && <small>Waiting for a required earlier step.</small>}
                    {item.dependency_review_required === true && <small>This completed step needs another check.</small>}
                  </span>
                  <Link href="/workspace/open-loops">Review</Link>
                </li>
              ))}
            </ul>
            <Link className={styles.followUpSeeAll} href="/workspace/open-loops">See all follow-ups</Link>
          </>
        )}
      </div>
    </section>
  );
}
