/**
 * Turnaround (SLA) rules.
 *
 * The clock starts when a PR is ready for review and stops at the first review
 * from a registered reviewer. Time spent paused (e.g. the PR carries the
 * "sla-paused" label because the reviewer is blocked on the author) extends the
 * deadline. A review submitted exactly at the deadline counts as on time.
 */

export function totalPausedMs(review, now) {
  const running = review.paused_since ? Math.max(0, now - review.paused_since) : 0;
  return review.paused_ms + running;
}

export function deadlineOf(review, now) {
  return review.opened_at + review.turnaround_ms + totalPausedMs(review, now);
}

/** Classify a review submitted at `submittedAt`. */
export function classify(review, submittedAt) {
  const deadline = deadlineOf(review, submittedAt);
  const lateBy = submittedAt - deadline;
  return lateBy > 0 ? { status: 'late', lateByMs: lateBy } : { status: 'on_time', lateByMs: 0 };
}

/** Live view of a pending review, for dashboards and the deadline checker. */
export function timing(review, now) {
  const deadline = deadlineOf(review, now);
  return {
    deadline_at: deadline,
    remaining_ms: deadline - now,
    paused: !!review.paused_since,
    overdue: review.status === 'pending' && !review.paused_since && now > deadline,
  };
}

export function formatDuration(ms) {
  const abs = Math.abs(ms);
  const h = Math.floor(abs / 3_600_000);
  const m = Math.floor((abs % 3_600_000) / 60_000);
  const s = Math.floor((abs % 60_000) / 1000);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}
