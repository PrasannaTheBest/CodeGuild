import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, prOpened, prAction, reviewSubmitted, MIN } from './helpers.js';

test('on-time review: posted open, clock starts on accept, one meter event at the PR price', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);

  const opened = await s.github('pull_request', prOpened(1));
  assert.equal(opened.status, 200);
  assert.equal(opened.body.review.status, 'open', 'waits on the board for a senior');
  assert.equal(opened.body.review.reviewer_id, null);

  s.now.advance(3 * 60 * MIN); // nobody accepts for 3 hours: no clock is running
  const accepted = await s.accept(1);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.review.status, 'pending');
  assert.equal(accepted.body.review.reviewer_id, 1);
  assert.equal(accepted.body.review.opened_at, s.now(), 'clock starts at acceptance');

  s.now.advance(45 * MIN);
  const reviewed = await s.github('pull_request_review', reviewSubmitted(1, 'priya-dev'));
  assert.equal(reviewed.body.review.status, 'on_time');

  assert.equal(s.stripe.calls.meterEvents.length, 1);
  const ev = s.stripe.calls.meterEvents[0];
  assert.equal(ev.event_name, 'pr_reviewed');
  assert.equal(ev.identifier, `acme/api#1@${accepted.body.review.opened_at.toString(36)}`);
  assert.deepEqual(ev.payload, { stripe_customer_id: 'cus_test_acme', value: '4000' }, 'meter value is the price in cents');
  assert.equal(s.reviews.get(reviewed.body.review.id).meter_status, 'sent');
});

test('late review is billed and flagged late', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  await s.github('pull_request', prOpened(2));
  await s.accept(2);
  s.now.advance(90 * MIN);
  const res = await s.github('pull_request_review', reviewSubmitted(2, 'arjun-codes', 'changes_requested'));
  assert.equal(res.body.review.status, 'late');
  assert.equal(res.body.review.late_by_ms, 30 * MIN);
  assert.equal(s.stripe.calls.meterEvents.length, 1, 'late reviews are still metered, then credited');
});

test('duplicate webhook deliveries and second reviews never double-bill', async (t) => {
  const s = setup();
  t.after(s.close);
  await s.github('pull_request', prOpened(3));
  await s.accept(3);
  const payload = reviewSubmitted(3, 'priya-dev');
  await s.github('pull_request_review', payload, { deliveryId: 'same-id' });
  const dup = await s.github('pull_request_review', payload, { deliveryId: 'same-id' });
  assert.deepEqual(dup.body, { duplicate: true });
  const second = await s.github('pull_request_review', reviewSubmitted(3, 'arjun-codes'));
  assert.equal(second.body.ignored, 'already_reviewed');
  assert.equal(s.stripe.calls.meterEvents.length, 1);
});

test('only registered senior reviewers stop the clock', async (t) => {
  const s = setup();
  t.after(s.close);
  await s.github('pull_request', prOpened(4));
  await s.accept(4);
  const outsider = await s.github('pull_request_review', reviewSubmitted(4, 'acme-dev'));
  assert.equal(outsider.body.ignored, 'not_a_registered_reviewer');
  const junior = await s.github('pull_request_review', reviewSubmitted(4, 'rahul-learns'));
  assert.equal(junior.body.ignored, 'junior_review_does_not_stop_clock');
  const pending = await s.github('pull_request_review', { ...reviewSubmitted(4, 'priya-dev', 'pending') });
  assert.match(pending.body.ignored, /review_state/);
  assert.equal(s.stripe.calls.meterEvents.length, 0);
});

test('draft PRs wait for ready_for_review; unknown repos are ignored', async (t) => {
  const s = setup();
  t.after(s.close);
  const draft = await s.github('pull_request', prOpened(5, { draft: true }));
  assert.equal(draft.body.ignored, 'draft');
  const ready = await s.github('pull_request', { ...prOpened(5), action: 'ready_for_review' });
  assert.equal(ready.body.review.status, 'open');
  const other = await s.github('pull_request', { ...prOpened(6), repository: { full_name: 'someone/else' } });
  assert.equal(other.body.ignored, 'unknown_repo');
});

test('PR closed before review is cancelled and never billed; reopening puts it back on the board', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  await s.github('pull_request', prOpened(7));
  await s.accept(7);
  s.now.advance(120 * MIN);
  const closed = await s.github('pull_request', prAction('closed', 7));
  assert.equal(closed.body.review.status, 'cancelled');
  const late = await s.github('pull_request_review', reviewSubmitted(7, 'priya-dev'));
  assert.equal(late.body.ignored, 'already_reviewed');

  const reopened = await s.github('pull_request', { ...prOpened(7), action: 'reopened' });
  assert.equal(reopened.body.restarted, true);
  assert.equal(reopened.body.review.status, 'open');
  assert.equal(reopened.body.review.reviewer_id, null);
  const early = await s.github('pull_request_review', reviewSubmitted(7, 'priya-dev'));
  assert.equal(early.body.ignored, 'not_accepted_yet', 'a review before anyone accepts does not count');
  await s.accept(7);
  s.now.advance(30 * MIN);
  const ok = await s.github('pull_request_review', reviewSubmitted(7, 'priya-dev'));
  assert.equal(ok.body.review.status, 'on_time');
  assert.equal(s.stripe.calls.meterEvents.length, 1);
});

test('the sla-paused label stops the clock while the reviewer is blocked', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  await s.github('pull_request', prOpened(8));
  await s.accept(8);
  s.now.advance(30 * MIN);
  await s.github('pull_request', prAction('labeled', 8, { label: { name: 'sla-paused' } }));
  s.now.advance(120 * MIN); // blocked on the author for 2 hours
  await s.github('pull_request', prAction('unlabeled', 8, { label: { name: 'sla-paused' } }));
  s.now.advance(20 * MIN);
  const res = await s.github('pull_request_review', reviewSubmitted(8, 'priya-dev'));
  assert.equal(res.body.review.status, 'on_time', '30 + 20 active minutes is within 60');
});

test('review submitted while still paused closes the pause first', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  await s.github('pull_request', prOpened(9));
  await s.accept(9);
  s.now.advance(50 * MIN);
  await s.github('pull_request', prAction('labeled', 9, { label: { name: 'sla-paused' } }));
  s.now.advance(500 * MIN);
  const res = await s.github('pull_request_review', reviewSubmitted(9, 'priya-dev'));
  assert.equal(res.body.review.status, 'on_time');
  assert.equal(res.body.review.paused_ms, 500 * MIN);
});

test('invalid GitHub signatures are rejected', async (t) => {
  const s = setup();
  t.after(s.close);
  const res = await s.github('pull_request', prOpened(10), { signature: 'sha256=deadbeef' });
  assert.equal(res.status, 401);
  const none = await s.api('/overview');
  assert.equal(none.body.reviews.length, 0);
});

test('meter events that fail are queued and retried without double counting', async (t) => {
  const s = setup({ stripeOpts: { failMeterTimes: 1 } });
  t.after(s.close);
  await s.github('pull_request', prOpened(11));
  await s.accept(11);
  const res = await s.github('pull_request_review', reviewSubmitted(11, 'priya-dev'));
  assert.equal(s.reviews.get(res.body.review.id).meter_status, 'failed');
  assert.equal(s.stripe.calls.meterEvents.length, 0);

  const retry = await s.api('/billing/flush', { method: 'POST' });
  assert.deepEqual(retry.body, { sent: 1, failed: 0 });
  assert.equal(s.reviews.get(res.body.review.id).meter_status, 'sent');
  await s.api('/billing/flush', { method: 'POST' });
  assert.equal(s.stripe.calls.meterEvents.length, 1);
});

test('junior helper: only the senior who accepted adds one and picks the share', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  const { body } = await s.github('pull_request', prOpened(12));
  const id = body.review.id;
  const accepted = await s.api(`/reviews/${id}/accept`, { method: 'POST', body: {}, as: 'priya' });
  assert.equal(accepted.body.review.reviewer_id, 1);
  const add = (as, extra = {}) => s.api(`/reviews/${id}/junior`, { method: 'POST', body: { juniorId: 3, sharePct: 30, ...extra }, as });

  // The client, another senior and the junior are refused; signed-out users too.
  assert.equal((await add('client')).status, 403);
  assert.match((await add('arjun')).body.error, /assigned to this PR/);
  assert.equal((await add('rahul')).status, 403);
  assert.equal((await add('anon')).status, 401);
  assert.equal((await add('priya', { seniorId: 2 })).status, 403, 'a senior cannot act as someone else');

  assert.equal((await add('priya', { sharePct: 5 })).status, 400, 'below the minimum share');
  assert.equal((await add('priya', { juniorId: 2 })).status, 400, 'not a junior');
  assert.equal((await add('priya', { sharePct: 40 })).status, 200);
  const changed = await add('priya', { sharePct: 30 });
  assert.equal(changed.status, 200, 'the senior can change the share while the review is pending');
  assert.equal(changed.body.review.junior_share_pct, 30);

  s.now.advance(10 * MIN);
  await s.github('pull_request_review', reviewSubmitted(12, 'priya-dev'));
  assert.equal((await add('priya')).status, 400, 'no changes after the review is in');
  const junior = await s.api('/reviewers/3', { as: 'rahul' });
  assert.equal(junior.body.stats.earned_cents, 1020); // 30% of $34 (after 15% fee)
  const seniorView = await s.api('/reviewers/1', { as: 'priya' });
  assert.equal(seniorView.body.stats.earned_cents, 2380);
  assert.equal(seniorView.body.min_junior_share_pct, 20);
  assert.equal((await s.api('/reviewers/1', { as: 'rahul' })).status, 403, 'reviewers only see their own dashboard');
});

test('clients who have not opted in cannot get junior helpers', async (t) => {
  const s = setup({ env: { ALLOW_JUNIORS: 'false' } });
  t.after(s.close);
  const { body } = await s.github('pull_request', prOpened(13));
  await s.accept(13);
  const res = await s.api(`/reviews/${body.review.id}/junior`, {
    method: 'POST', body: { seniorId: 1, juniorId: 3, sharePct: 30 },
  });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /opted in/);
});

test('client sets price and deadline per project; seniors accept first come first served', async (t) => {
  const s = setup({ turnaroundMinutes: 2 });
  t.after(s.close);
  const post = (body) => s.api('/demo/open-pr', { method: 'POST', body, as: 'client' });
  const a = await post({ title: 'Payments refactor', priceCents: 7500, turnaroundMinutes: 3 });
  const b = await post({ title: 'Small fix', priceCents: 2500, turnaroundMinutes: 1 });
  assert.equal(a.status, 200);
  assert.equal(a.body.review.status, 'open');
  assert.equal(a.body.review.price_cents, 7500);
  assert.equal(a.body.review.turnaround_ms, 3 * MIN);
  assert.equal(a.body.review.pr_title, 'Payments refactor');
  assert.equal((await post({ priceCents: 50 })).status, 400, 'price below $1');
  assert.equal((await post({ turnaroundMinutes: 0 })).status, 400, 'deadline below 1 minute');
  assert.equal((await s.api('/demo/open-pr', { method: 'POST', body: {}, as: 'priya' })).status, 403, 'reviewers cannot post projects');

  // Both projects are on the board for every senior; juniors cannot accept.
  const board = await s.api('/reviewers/1', { as: 'priya' });
  assert.deepEqual(board.body.open_projects.map((r) => r.pr_title), ['Payments refactor', 'Small fix']);
  assert.equal((await s.api(`/reviews/${a.body.review.id}/accept`, { method: 'POST', body: {}, as: 'rahul' })).status, 403);

  // First come, first served.
  s.now.advance(10 * MIN); // waiting on the board does not count against the deadline
  const win = await s.api(`/reviews/${a.body.review.id}/accept`, { method: 'POST', body: {}, as: 'arjun' });
  assert.equal(win.body.review.reviewer_id, 2);
  const lose = await s.api(`/reviews/${a.body.review.id}/accept`, { method: 'POST', body: {}, as: 'priya' });
  assert.equal(lose.status, 409);
  assert.match(lose.body.error, /already accepted/);
  await s.api(`/reviews/${b.body.review.id}/accept`, { method: 'POST', body: {}, as: 'priya' });

  s.now.advance(2 * MIN); // Arjun is inside 3 min; Priya is past 1 min
  const ov1 = await s.api('/overview', { as: 'client' });
  assert.equal(ov1.body.stats.overdue, 1);
  await s.api('/demo/submit-review', { method: 'POST', body: { reviewId: a.body.review.id }, as: 'arjun' });
  await s.api('/demo/submit-review', { method: 'POST', body: { reviewId: b.body.review.id }, as: 'priya' });

  const ov = await s.api('/overview', { as: 'client' });
  assert.equal(ov.body.stats.delivered, 2);
  assert.equal(ov.body.stats.on_time, 1);
  assert.equal(ov.body.stats.late, 1);
  assert.equal(ov.body.stats.billed_cents, 10000, '$75 + $25');
  assert.equal(ov.body.stats.pending_credit_cents, 2500, 'the late $25 project is credited');
  assert.equal(ov.body.stats.net_cents, 7500);
  assert.deepEqual(s.stripe.calls.meterEvents.map((e) => e.payload.value), ['7500', '2500']);
});

test('sign-in: super admin registers; client, senior and junior log in to their own slot', async (t) => {
  const s = setup();
  t.after(s.close);
  const call = (path, body) => fetch(`${s.base}/api/auth${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await s.api('/overview', { as: 'anon' })).status, 401, 'dashboards need a login');

  const reg = await call('/register', { name: 'Ada', email: 'ada@x.dev', password: 'long-password' });
  assert.equal(reg.status, 200);
  assert.equal((await reg.json()).user.role, 'superadmin');
  assert.equal((await call('/register', { name: 'Ada', email: 'ada@x.dev', password: 'long-password' })).status, 409);
  assert.equal((await call('/register', { name: 'B', email: 'b@x.dev', password: 'short' })).status, 400);

  const demo = await (await fetch(`${s.base}/api/auth/demo-accounts`)).json();
  assert.deepEqual(demo.accounts.map((a) => a.role), ['client', 'senior', 'senior', 'junior']);
  const ok = await call('/login', { email: 'client@codeguild.dev', password: demo.password, role: 'client' });
  assert.equal(ok.status, 200);
  assert.equal((await call('/login', { email: 'client@codeguild.dev', password: 'wrong', role: 'client' })).status, 401);
  const wrongSlot = await call('/login', { email: 'priya@codeguild.dev', password: demo.password, role: 'client' });
  assert.equal(wrongSlot.status, 403, 'a senior cannot sign in through the client slot');

  assert.equal((await s.api('/overview', { as: 'client' })).status, 200);
  assert.equal((await s.api('/overview', { as: 'priya' })).status, 403, 'reviewers do not see client billing');
  assert.equal((await s.api('/reviewers/2', { as: 'superadmin' })).status, 200, 'super admin sees every dashboard');
});

test('demo reset clears history; the test-clock endpoint advances to period end', async (t) => {
  const s = setup({ env: { STRIPE_TEST_CLOCK_ID: 'clock_test_1' } });
  t.after(s.close);
  const advanced = [];
  s.stripe.testHelpers.testClocks = {
    retrieve: async () => ({ id: 'clock_test_1', status: 'ready', frozen_time: 1_000_000 }),
    advance: async (id, params) => advanced.push({ id, ...params }),
  };
  s.stripe.subscriptions = { retrieve: async () => ({ items: { data: [{ current_period_end: 2_000_000 }] } }) };

  const ov = await s.api('/overview');
  assert.equal(ov.body.testClock, true);
  const res = await s.api('/demo/advance-clock', { method: 'POST' });
  assert.equal(res.body.status, 'advancing');
  assert.deepEqual(advanced, [{ id: 'clock_test_1', frozen_time: 2_000_000 + 7200 }]);

  await s.api('/demo/open-pr', { method: 'POST', body: {} });
  assert.equal((await s.api('/overview')).body.reviews.length, 1);
  await s.api('/demo/reset', { method: 'POST' });
  assert.equal((await s.api('/overview')).body.reviews.length, 0);
});

test('a PR number reused after a demo reset gets a new meter identifier', async (t) => {
  // Stripe rejects a repeated identifier for ~24h, so "repo#pr" alone breaks the
  // demo after a reset (numbering starts again at #101).
  const s = setup({ turnaroundMinutes: 2 });
  t.after(s.close);

  const first = await s.api('/demo/open-pr', { method: 'POST', body: {} });
  await s.api(`/reviews/${first.body.review.id}/accept`, { method: 'POST', body: {}, as: 'priya' });
  await s.api('/demo/submit-review', { method: 'POST', body: { reviewId: first.body.review.id }, as: 'priya' });
  await s.api('/demo/reset', { method: 'POST' });

  s.now.advance(1 * MIN);
  const again = await s.api('/demo/open-pr', { method: 'POST', body: {} });
  assert.equal(again.body.review.pr_number, first.body.review.pr_number, 'numbering restarts after reset');
  await s.api(`/reviews/${again.body.review.id}/accept`, { method: 'POST', body: {}, as: 'priya' });
  await s.api('/demo/submit-review', { method: 'POST', body: { reviewId: again.body.review.id }, as: 'priya' });

  const ids = s.stripe.calls.meterEvents.map((e) => e.identifier);
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
  for (const id of ids) assert.ok(id.startsWith(`acme/api#${first.body.review.pr_number}@`), id);
  assert.equal(s.reviews.get(again.body.review.id).meter_status, 'sent');
});

test('demo: only the senior who accepted can submit or pause; the client can still close the PR', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  const { body } = await s.api('/demo/open-pr', { method: 'POST', body: {}, as: 'client' });
  const reviewId = body.review.id;
  assert.equal((await s.api('/demo/submit-review', { method: 'POST', body: { reviewId }, as: 'priya' })).status, 403, 'not accepted yet');
  await s.api(`/reviews/${reviewId}/accept`, { method: 'POST', body: {}, as: 'priya' });

  for (const path of ['/demo/submit-review', '/demo/toggle-pause']) {
    for (const as of ['client', 'arjun', 'rahul']) {
      const res = await s.api(path, { method: 'POST', body: { reviewId }, as });
      assert.equal(res.status, 403, `${path} as ${as}`);
    }
  }
  assert.equal(s.reviews.get(reviewId).status, 'pending', 'nothing changed');

  const paused = await s.api('/demo/toggle-pause', { method: 'POST', body: { reviewId }, as: 'priya' });
  assert.equal(paused.status, 200);
  assert.ok(s.reviews.get(reviewId).paused_since);
  await s.api('/demo/toggle-pause', { method: 'POST', body: { reviewId }, as: 'priya' });
  const done = await s.api('/demo/submit-review', { method: 'POST', body: { reviewId }, as: 'priya' });
  assert.equal(done.status, 200);
  assert.equal(done.body.review.status, 'on_time');

  const second = await s.api('/demo/open-pr', { method: 'POST', body: {}, as: 'client' });
  const closed = await s.api('/demo/close-pr', { method: 'POST', body: { reviewId: second.body.review.id }, as: 'client' });
  assert.equal(closed.body.review.status, 'cancelled', 'an open project can be withdrawn');
});
