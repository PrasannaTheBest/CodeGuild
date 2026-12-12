import express from 'express';
import { timing } from '../sla.js';
import { resetHistory } from '../db.js';
import { payoutSplit, ReviewError } from '../reviews.js';
import { handleGithubEvent } from '../github.js';
import { actingClientId, actingReviewerId, requireUser } from '../auth.js';
import { advanceTestClock, testClockAllowed } from '../testClock.js';

function reviewView(r, now, platformFeePct) {
  const base = {
    id: r.id,
    repo: r.repo,
    pr_number: r.pr_number,
    pr_title: r.pr_title,
    pr_url: r.pr_url,
    author: r.author,
    status: r.status,
    opened_at: r.opened_at,
    posted_at: r.posted_at ?? r.opened_at,
    accepted_at: r.accepted_at,
    submitted_at: r.submitted_at,
    turnaround_ms: r.turnaround_ms,
    late_by_ms: r.late_by_ms,
    price_cents: r.price_cents,
    reviewer: r.reviewer_id ? { id: r.reviewer_id, name: r.reviewer_name, login: r.reviewer_login } : null,
    junior: r.junior_id ? { id: r.junior_id, name: r.junior_name, login: r.junior_login, share_pct: r.junior_share_pct } : null,
    meter_status: r.meter_status,
    meter_error: r.meter_error,
    credit_note_id: r.credit_note_id,
    payout: payoutSplit(r, platformFeePct),
  };
  if (r.status === 'pending') Object.assign(base, timing(r, now));
  return base;
}

const REVIEW_SELECT = `
  SELECT r.*, s.name AS reviewer_name, s.github_login AS reviewer_login,
         j.name AS junior_name, j.github_login AS junior_login
  FROM reviews r
  LEFT JOIN reviewers s ON s.id = r.reviewer_id
  LEFT JOIN reviewers j ON j.id = r.junior_id`;

export function createApiRouter({ db, reviews, billing, config, stripe, now = Date.now }) {
  const router = express.Router();
  const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

  router.get('/health', (_req, res) => res.json({ ok: true }));

  router.get('/clients', (req, res) => {
    requireUser(req, ['superadmin']);
    res.json(db.prepare('SELECT id, name, price_per_pr_cents, currency, turnaround_minutes, allow_juniors FROM clients').all());
  });

  /** Everything the client dashboard needs, in one call. */
  router.get('/overview', (req, res) => {
    const clientId = actingClientId(req, req.query.clientId);
    const client = clientId
      ? db.prepare('SELECT * FROM clients WHERE id = ?').get(clientId)
      : db.prepare('SELECT * FROM clients ORDER BY id LIMIT 1').get();
    if (!client) return res.status(404).json({ error: 'No client configured' });

    const t = now();
    const rows = db.prepare(`${REVIEW_SELECT} WHERE r.client_id = ? ORDER BY r.opened_at DESC, r.id DESC`).all(client.id);
    const list = rows.map((r) => reviewView(r, t, config.platformFeePct));
    const delivered = list.filter((r) => r.status === 'on_time' || r.status === 'late');
    const onTime = delivered.filter((r) => r.status === 'on_time').length;
    const creditNotes = db.prepare('SELECT * FROM credit_notes WHERE client_id = ? ORDER BY created_at DESC').all(client.id);
    const creditedCents = creditNotes.reduce((n, c) => n + c.amount_cents, 0);
    const billedCents = delivered.reduce((n, r) => n + r.price_cents, 0);
    const lateUncreditedCents = delivered
      .filter((r) => r.status === 'late' && !r.credit_note_id)
      .reduce((n, r) => n + r.price_cents, 0);

    res.json({
      now: t,
      demoMode: config.demoMode,
      stripeConfigured: !!(config.stripe.secretKey && client.stripe_customer_id),
      testClock: config.demoMode && testClockAllowed(config) && !!client.stripe_subscription_id,
      client: {
        id: client.id,
        name: client.name,
        price_per_pr_cents: client.price_per_pr_cents,
        currency: client.currency,
        turnaround_minutes: client.turnaround_minutes,
        allow_juniors: !!client.allow_juniors,
        repos: db.prepare('SELECT full_name FROM repos WHERE client_id = ?').all(client.id).map((r) => r.full_name),
      },
      stats: {
        total: list.length,
        open: list.filter((r) => r.status === 'open').length,
        pending: list.filter((r) => r.status === 'pending').length,
        overdue: list.filter((r) => r.overdue).length,
        delivered: delivered.length,
        on_time: onTime,
        late: delivered.length - onTime,
        on_time_rate: delivered.length ? onTime / delivered.length : null,
        billed_cents: billedCents,
        credited_cents: creditedCents,
        // Late reviews are always credited back, so the net already excludes them.
        net_cents: billedCents - creditedCents - lateUncreditedCents,
        pending_credit_cents: lateUncreditedCents,
      },
      reviews: list,
      creditNotes,
      invoices: db.prepare('SELECT * FROM invoices WHERE client_id = ? ORDER BY updated_at DESC').all(client.id),
      reviewers: db.prepare('SELECT id, name, github_login, level FROM reviewers WHERE active = 1 ORDER BY level, id').all(),
    });
  });

  /** Reviewer earnings and queue. */
  router.get('/reviewers/:id', (req, res) => {
    const reviewerId = actingReviewerId(req, req.params.id);
    const reviewer = db.prepare('SELECT id, name, github_login, level FROM reviewers WHERE id = ?').get(reviewerId);
    if (!reviewer) return res.status(404).json({ error: 'Reviewer not found' });
    const t = now();
    const rows = db
      .prepare(`${REVIEW_SELECT} WHERE r.reviewer_id = ? OR r.junior_id = ? ORDER BY r.opened_at DESC, r.id DESC`)
      .all(reviewer.id, reviewer.id);
    const list = rows.map((r) => reviewView(r, t, config.platformFeePct));
    const earned = list.reduce(
      (n, r) => n + (r.junior?.id === reviewer.id ? r.payout.juniorCents : r.reviewer?.id === reviewer.id ? r.payout.seniorCents : 0),
      0,
    );
    const delivered = list.filter((r) => r.status === 'on_time' || r.status === 'late');
    res.json({
      reviewer,
      platform_fee_pct: config.platformFeePct,
      min_junior_share_pct: config.minJuniorSharePct,
      stats: {
        queue: list.filter((r) => r.status === 'pending').length,
        delivered: delivered.length,
        on_time: delivered.filter((r) => r.status === 'on_time').length,
        late: delivered.filter((r) => r.status === 'late').length,
        earned_cents: earned,
        lost_to_late_cents: delivered
          .filter((r) => r.status === 'late')
          .reduce((n, r) => n + Math.round((r.price_cents * (100 - config.platformFeePct)) / 100), 0),
      },
      reviews: list,
      // Open board: projects no one has accepted yet (first come, first served).
      open_projects: reviewer.level === 'senior'
        ? db.prepare(`${REVIEW_SELECT} WHERE r.status = 'open' ORDER BY r.posted_at ASC, r.id ASC`).all()
          .map((r) => reviewView(r, t, config.platformFeePct))
        : [],
      juniors: db.prepare("SELECT id, name, github_login FROM reviewers WHERE active = 1 AND level = 'junior' ORDER BY id").all(),
      allow_juniors: !!db.prepare('SELECT allow_juniors FROM clients ORDER BY id LIMIT 1').get()?.allow_juniors,
      demo_mode: config.demoMode,
    });
  });

  /** A senior accepts an open project. First come, first served; the clock starts now. */
  router.post('/reviews/:id/accept', express.json(), (req, res) => {
    const reviewerId = actingReviewerId(req, req.body?.reviewerId);
    const review = reviews.accept({ reviewId: Number(req.params.id), reviewerId });
    res.json({ ok: true, review });
  });

  // The assigned senior adds a junior helper (checked by the service).
  router.post('/reviews/:id/junior', express.json(), (req, res) => {
    const review = reviews.assignJunior({
      reviewId: Number(req.params.id),
      seniorId: actingReviewerId(req, req.body?.seniorId),
      juniorId: Number(req.body?.juniorId),
      sharePct: req.body?.sharePct ?? config.minJuniorSharePct,
    });
    res.json({ ok: true, review });
  });

  /** Retry any meter events that failed to send. */
  router.post('/billing/flush', asyncRoute(async (req, res) => {
    requireUser(req, ['superadmin']);
    res.json(await billing.flushMeterEvents());
  }));

  // ---- Demo controls: drive the exact same code paths as real GitHub webhooks. ----
  if (config.demoMode) {
    const demo = express.Router();
    demo.use(express.json());

    /** The client's own projects only (a super admin may act for any client). */
    const clientReview = (req) => {
      const clientId = actingClientId(req, req.body?.clientId);
      const review = reviews.get(Number(req.body?.reviewId));
      if (!review || (clientId && review.client_id !== clientId)) throw new ReviewError('Project not found', 404);
      return review;
    };

    /**
     * The client posts a project with its own price and submission deadline. In the
     * demo it becomes a simulated PR on the client's repo; real PRs come from GitHub.
     */
    demo.post('/open-pr', (req, res) => {
      const clientId = actingClientId(req, req.body?.clientId);
      const client = clientId
        ? db.prepare('SELECT * FROM clients WHERE id = ?').get(clientId)
        : db.prepare('SELECT * FROM clients ORDER BY id LIMIT 1').get();
      const repo = db.prepare('SELECT full_name FROM repos WHERE client_id = ? LIMIT 1').get(client.id)?.full_name;
      if (!repo) throw new ReviewError('This client has no repository connected');
      const { n } = db.prepare('SELECT COALESCE(MAX(pr_number), 100) + 1 AS n FROM reviews WHERE repo = ?').get(repo);
      const titles = ['Fix race condition in checkout', 'Add rate limiting to auth API', 'Refactor invoice service',
        'Upgrade React to v19', 'Cache user sessions in Redis', 'Handle webhook retries idempotently'];
      const title = String(req.body?.title ?? '').trim().slice(0, 140) || titles[n % titles.length];
      const result = reviews.open({
        repo,
        prNumber: n,
        title,
        url: `https://github.com/${repo}/pull/${n}`,
        author: 'acme-dev',
        priceCents: req.body?.priceCents,
        turnaroundMinutes: req.body?.turnaroundMinutes,
      });
      res.json(result);
    });

    /**
     * Reviews are submitted (and paused) by the assigned senior from their own
     * reviewer dashboard, never from the client's. The demo identifies the reviewer
     * by reviewerId; real reviews arrive from GitHub and don't go through here.
     */
    const reviewForAssignedSenior = (req) => {
      const body = req.body;
      const review = reviews.get(Number(body?.reviewId));
      if (!review) throw new ReviewError('Review not found', 404);
      const reviewer = db.prepare('SELECT * FROM reviewers WHERE id = ? AND active = 1').get(actingReviewerId(req, body?.reviewerId));
      if (!reviewer || reviewer.level !== 'senior' || reviewer.id !== review.reviewer_id) {
        throw new ReviewError('Only the senior reviewer assigned to this PR can do this, from their reviewer dashboard', 403);
      }
      return { review, reviewer };
    };

    demo.post('/submit-review', asyncRoute(async (req, res) => {
      const { review, reviewer } = reviewForAssignedSenior(req);
      const login = reviewer.github_login;
      const result = handleGithubEvent('pull_request_review', {
        action: 'submitted',
        repository: { full_name: review.repo },
        pull_request: { number: review.pr_number },
        review: { state: req.body?.state || 'approved', user: { login }, submitted_at: new Date(now()).toISOString() },
      }, { reviews, config, now });
      const billingResult = await billing.flushMeterEvents();
      res.json({ ...result, billing: billingResult });
    }));

    demo.post('/toggle-pause', (req, res) => {
      const { review } = reviewForAssignedSenior(req);
      const result = handleGithubEvent('pull_request', {
        action: review.paused_since ? 'unlabeled' : 'labeled',
        label: { name: config.pauseLabel },
        repository: { full_name: review.repo },
        pull_request: { number: review.pr_number },
      }, { reviews, config, now });
      res.json(result);
    });

    demo.post('/close-pr', (req, res) => {
      const review = clientReview(req);
      res.json(handleGithubEvent('pull_request', {
        action: 'closed',
        repository: { full_name: review.repo },
        pull_request: { number: review.pr_number },
      }, { reviews, config, now }));
    });

    // Jump the Stripe test clock to the end of the billing month (test mode only).
    demo.post('/advance-clock', asyncRoute(async (req, res) => {
      requireUser(req, ['superadmin', 'client']);
      const client = db.prepare('SELECT * FROM clients ORDER BY id LIMIT 1').get();
      if (!testClockAllowed(config) || !client?.stripe_subscription_id) {
        throw new ReviewError('Test clock is not configured. Run `npm run stripe:setup` with a test key.', 400);
      }
      // Report any queued usage first so it lands on this month's invoice.
      await billing.flushMeterEvents();
      const result = await advanceTestClock(stripe, {
        testClockId: config.stripe.testClockId,
        subscriptionId: client.stripe_subscription_id,
      });
      res.json(result);
    }));

    // Clear demo history (reviews, invoices, credit notes). Stripe objects are untouched.
    demo.post('/reset', (req, res) => {
      requireUser(req, ['superadmin', 'client']);
      resetHistory(db);
      res.json({ ok: true });
    });

    router.use('/demo', demo);
  }

  return router;
}
