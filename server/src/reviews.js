import { tx } from './db.js';
import { classify } from './sla.js';

export class ReviewError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * Review lifecycle: open → (pause/resume)* → submitted (on_time | late) or cancelled.
 * All state changes are synchronous SQLite transactions, so a review can only
 * be classified once even if webhooks arrive concurrently.
 */
export function createReviewService({ db, now = Date.now, config }) {
  const q = {
    clientForRepo: db.prepare(
      'SELECT c.* FROM repos r JOIN clients c ON c.id = r.client_id WHERE r.full_name = ?',
    ),
    byPr: db.prepare('SELECT * FROM reviews WHERE repo = ? AND pr_number = ?'),
    byId: db.prepare('SELECT * FROM reviews WHERE id = ?'),
    reviewerByLogin: db.prepare('SELECT * FROM reviewers WHERE github_login = ? AND active = 1'),
    reviewerById: db.prepare('SELECT * FROM reviewers WHERE id = ?'),
    leastLoadedSenior: db.prepare(`
      SELECT rv.*, (SELECT COUNT(*) FROM reviews r WHERE r.reviewer_id = rv.id AND r.status = 'pending') AS load
      FROM reviewers rv
      WHERE rv.active = 1 AND rv.level = 'senior'
      ORDER BY load ASC, rv.id ASC
      LIMIT 1`),
    insert: db.prepare(`
      INSERT INTO reviews (client_id, repo, pr_number, pr_title, pr_url, author, opened_at, turnaround_ms,
                           reviewer_id, price_cents)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    restart: db.prepare(`
      UPDATE reviews
      SET status = 'pending', opened_at = ?, turnaround_ms = ?, paused_ms = 0, paused_since = NULL,
          submitted_at = NULL, review_state = NULL, late_by_ms = NULL, pr_title = ?, reviewer_id = ?, price_cents = ?
      WHERE id = ? AND status = 'cancelled'`),
  };

  function open({ repo, prNumber, title, url, author, openedAt = now() }) {
    const client = q.clientForRepo.get(repo);
    if (!client) return { ignored: 'unknown_repo' };

    return tx(db, () => {
      const existing = q.byPr.get(repo, prNumber);
      const reviewer = q.leastLoadedSenior.get();
      const turnaroundMs = client.turnaround_minutes * 60_000;
      if (existing) {
        if (existing.status !== 'cancelled') return { ignored: 'already_tracked', review: existing };
        // Reopened after being closed unreviewed: start a fresh clock.
        q.restart.run(openedAt, turnaroundMs, title ?? existing.pr_title, reviewer?.id ?? null,
          client.price_per_pr_cents, existing.id);
        return { review: q.byId.get(existing.id), restarted: true };
      }
      const { lastInsertRowid } = q.insert.run(
        client.id, repo, prNumber, title ?? null, url ?? null, author ?? null,
        openedAt, turnaroundMs, reviewer?.id ?? null, client.price_per_pr_cents,
      );
      return { review: q.byId.get(lastInsertRowid) };
    });
  }

  function pause({ repo, prNumber, at = now() }) {
    const res = db
      .prepare(`UPDATE reviews SET paused_since = ? WHERE repo = ? AND pr_number = ? AND status = 'pending'
                AND paused_since IS NULL`)
      .run(at, repo, prNumber);
    return { changed: res.changes === 1, review: q.byPr.get(repo, prNumber) };
  }

  function resume({ repo, prNumber, at = now() }) {
    const res = db
      .prepare(`UPDATE reviews SET paused_ms = paused_ms + MAX(0, ? - paused_since), paused_since = NULL
                WHERE repo = ? AND pr_number = ? AND status = 'pending' AND paused_since IS NOT NULL`)
      .run(at, repo, prNumber);
    return { changed: res.changes === 1, review: q.byPr.get(repo, prNumber) };
  }

  /** PR closed or merged before any review: nothing is billed. */
  function cancel({ repo, prNumber }) {
    const res = db
      .prepare(`UPDATE reviews SET status = 'cancelled', paused_since = NULL
                WHERE repo = ? AND pr_number = ? AND status = 'pending'`)
      .run(repo, prNumber);
    return { changed: res.changes === 1, review: q.byPr.get(repo, prNumber) };
  }

  /**
   * The first review from a registered senior reviewer stops the clock. Reviews
   * from anyone else (the client's own engineers, or a junior helper's draft
   * pass) are ignored: the senior stays accountable for the final review.
   */
  function submit({ repo, prNumber, reviewerLogin, state, submittedAt = now() }) {
    const reviewer = reviewerLogin ? q.reviewerByLogin.get(reviewerLogin) : undefined;
    if (!reviewer) return { ignored: 'not_a_registered_reviewer' };
    if (reviewer.level !== 'senior') return { ignored: 'junior_review_does_not_stop_clock' };

    return tx(db, () => {
      const review = q.byPr.get(repo, prNumber);
      if (!review) return { ignored: 'untracked_pr' };
      if (review.status !== 'pending') return { ignored: 'already_reviewed', review };

      // Close an open pause at submission time before classifying.
      const settled = review.paused_since
        ? { ...review, paused_ms: review.paused_ms + Math.max(0, submittedAt - review.paused_since), paused_since: null }
        : review;
      const { status, lateByMs } = classify(settled, submittedAt);

      // Whoever submits is credited as the reviewer (another senior may pick up a PR).
      db.prepare(`
        UPDATE reviews
        SET status = ?, late_by_ms = ?, submitted_at = ?, review_state = ?, paused_ms = ?, paused_since = NULL,
            reviewer_id = ?, meter_status = 'pending', meter_identifier = ?
        WHERE id = ? AND status = 'pending'`).run(
        status, lateByMs, submittedAt, state ?? null, settled.paused_ms, reviewer.id,
        meterIdentifier(review), review.id,
      );
      return { review: q.byId.get(review.id) };
    });
  }

  /**
   * The assigned senior adds a junior helper and chooses the junior's share of the
   * reviewer payout (the senior keeps the rest). Clients and other reviewers can't:
   * the senior stays accountable for the review and decides how to split the work.
   * Calling it again while the review is pending changes the junior or the share.
   */
  function assignJunior({ reviewId, seniorId, juniorId, sharePct }) {
    const review = q.byId.get(reviewId);
    if (!review) throw new ReviewError('Review not found', 404);
    const senior = Number.isInteger(seniorId) ? q.reviewerById.get(seniorId) : undefined;
    if (!senior || senior.level !== 'senior' || !senior.active || senior.id !== review.reviewer_id) {
      throw new ReviewError('Only the senior reviewer assigned to this PR can add a junior helper', 403);
    }
    if (review.status !== 'pending') throw new ReviewError('Juniors can only join reviews that are still pending');
    const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(review.client_id);
    if (!client.allow_juniors) throw new ReviewError('This client has not opted in to junior helpers');
    const junior = q.reviewerById.get(juniorId);
    if (!junior || junior.level !== 'junior' || !junior.active) throw new ReviewError('Not an active junior reviewer');
    const share = Number(sharePct);
    if (!Number.isInteger(share) || share < config.minJuniorSharePct || share > 50) {
      throw new ReviewError(`Junior share must be a whole number between ${config.minJuniorSharePct} and 50`);
    }
    db.prepare('UPDATE reviews SET junior_id = ?, junior_share_pct = ? WHERE id = ?').run(junior.id, share, review.id);
    return q.byId.get(review.id);
  }

  return { open, pause, resume, cancel, submit, assignJunior, get: (id) => q.byId.get(id) };
}

/**
 * Stripe meter event identifier for one delivered review, e.g. "acme/api#412@mfx3k2a9".
 *
 * Stripe rejects a repeated identifier for about 24 hours. "repo#pr" alone repeats
 * whenever PR numbers are reused (a demo reset, or the same repo on a second
 * deployment against one Stripe account), so the clock start time is appended:
 * each review gets its own identifier, while retries of the same send still reuse
 * it and stay de-duplicated. Stripe allows at most 100 characters; the unique end
 * is kept if a long repo name has to be shortened.
 */
export function meterIdentifier(review) {
  const id = `${review.repo.toLowerCase()}#${review.pr_number}@${Number(review.opened_at).toString(36)}`;
  return id.length <= 100 ? id : id.slice(-100);
}

/** Reviewer payout for one review, in cents. Late or unbilled reviews earn nothing. */
export function payoutSplit(review, platformFeePct) {
  if (review.status !== 'on_time') return { totalCents: 0, seniorCents: 0, juniorCents: 0 };
  const total = Math.round((review.price_cents * (100 - platformFeePct)) / 100);
  const juniorCents = review.junior_id ? Math.round((total * (review.junior_share_pct ?? 0)) / 100) : 0;
  return { totalCents: total, seniorCents: total - juniorCents, juniorCents };
}
