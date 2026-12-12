import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, prOpened, prAction, reviewSubmitted, MIN } from './helpers.js';

test('on-time review: clock starts, stops, and one meter event is sent', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);

  const opened = await s.github('pull_request', prOpened(1));
  assert.equal(opened.status, 200);
  assert.equal(opened.body.review.status, 'pending');
  assert.ok(opened.body.review.reviewer_id, 'a senior reviewer is assigned');

  s.now.advance(45 * MIN);
  const reviewed = await s.github('pull_request_review', reviewSubmitted(1, 'priya-dev'));
  assert.equal(reviewed.body.review.status, 'on_time');

  assert.equal(s.stripe.calls.meterEvents.length, 1);
  const ev = s.stripe.calls.meterEvents[0];
  assert.equal(ev.event_name, 'pr_reviewed');
  assert.equal(ev.identifier, `acme/api#1@${opened.body.review.opened_at.toString(36)}`);
  assert.deepEqual(ev.payload, { stripe_customer_id: 'cus_test_acme', value: '1' });
  assert.equal(s.reviews.get(reviewed.body.review.id).meter_status, 'sent');
});

test('late review is billed and flagged late', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  await s.github('pull_request', prOpened(2));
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
  assert.equal(ready.body.review.status, 'pending');
  const other = await s.github('pull_request', { ...prOpened(6), repository: { full_name: 'someone/else' } });
  assert.equal(other.body.ignored, 'unknown_repo');
});

test('PR closed before review is cancelled and never billed; reopening restarts the clock', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  await s.github('pull_request', prOpened(7));
  s.now.advance(120 * MIN);
  const closed = await s.github('pull_request', prAction('closed', 7));
  assert.equal(closed.body.review.status, 'cancelled');
  const late = await s.github('pull_request_review', reviewSubmitted(7, 'priya-dev'));
  assert.equal(late.body.ignored, 'already_reviewed');

  const reopened = await s.github('pull_request', { ...prOpened(7), action: 'reopened' });
  assert.equal(reopened.body.restarted, true);
  s.now.advance(30 * MIN);
  const ok = await s.github('pull_request_review', reviewSubmitted(7, 'priya-dev'));
  assert.equal(ok.body.review.status, 'on_time');
  assert.equal(s.stripe.calls.meterEvents.length, 1);
});

test('the sla-paused label stops the clock while the reviewer is blocked', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  await s.github('pull_request', prOpened(8));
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
  const res = await s.github('pull_request_review', reviewSubmitted(11, 'priya-dev'));
  assert.equal(s.reviews.get(res.body.review.id).meter_status, 'failed');
  assert.equal(s.stripe.calls.meterEvents.length, 0);

  const retry = await s.api('/billing/flush', { method: 'POST' });
  assert.deepEqual(retry.body, { sent: 1, failed: 0 });
  assert.equal(s.reviews.get(res.body.review.id).meter_status, 'sent');
  await s.api('/billing/flush', { method: 'POST' });
  assert.equal(s.stripe.calls.meterEvents.length, 1);
});

test('junior helper: only the assigned senior adds one and picks the share', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  const { body } = await s.github('pull_request', prOpened(12));
  const id = body.review.id;
  const senior = body.review.reviewer_id; // least-loaded senior: Priya (1)
  assert.equal(senior, 1);
  const add = (extra) => s.api(`/reviews/${id}/junior`, { method: 'POST', body: { juniorId: 3, sharePct: 30, ...extra } });

  // The client (no reviewer identity), another senior, and the junior themselves are refused.
  for (const who of [{}, { seniorId: 2 }, { seniorId: 3 }]) {
    const res = await add(who);
    assert.equal(res.status, 403, JSON.stringify(who));
    assert.match(res.body.error, /assigned to this PR/);
  }
  assert.equal((await add({ seniorId: senior, sharePct: 5 })).status, 400, 'below the minimum share');
  assert.equal((await add({ seniorId: senior, juniorId: 2 })).status, 400, 'not a junior');

  assert.equal((await add({ seniorId: senior, sharePct: 40 })).status, 200);
  const changed = await add({ seniorId: senior, sharePct: 30 });
  assert.equal(changed.status, 200, 'the senior can change the share while the review is pending');
  assert.equal(changed.body.review.junior_share_pct, 30);

  s.now.advance(10 * MIN);
  await s.github('pull_request_review', reviewSubmitted(12, 'priya-dev'));
  assert.equal((await add({ seniorId: senior })).status, 400, 'no changes after the review is in');
  const junior = await s.api('/reviewers/3');
  assert.equal(junior.body.stats.earned_cents, 1020); // 30% of $34 (after 15% fee)
  const seniorView = await s.api('/reviewers/1');
  assert.equal(seniorView.body.stats.earned_cents, 2380);
  assert.equal(seniorView.body.min_junior_share_pct, 20);
});

test('clients who have not opted in cannot get junior helpers', async (t) => {
  const s = setup({ env: { ALLOW_JUNIORS: 'false' } });
  t.after(s.close);
  const { body } = await s.github('pull_request', prOpened(13));
  const res = await s.api(`/reviews/${body.review.id}/junior`, {
    method: 'POST', body: { seniorId: body.review.reviewer_id, juniorId: 3, sharePct: 30 },
  });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /opted in/);
});

test('demo endpoints drive the same flow and the overview adds up', async (t) => {
  const s = setup({ turnaroundMinutes: 2 });
  t.after(s.close);
  const a = await s.api('/demo/open-pr', { method: 'POST', body: {} });
  const b = await s.api('/demo/open-pr', { method: 'POST', body: {} });
  assert.equal(a.status, 200);
  s.now.advance(1 * MIN);
  await s.api('/demo/submit-review', { method: 'POST', body: { reviewId: a.body.review.id, reviewerId: a.body.review.reviewer_id } });
  s.now.advance(5 * MIN);
  const ov1 = await s.api('/overview');
  assert.equal(ov1.body.stats.overdue, 1);
  await s.api('/demo/submit-review', { method: 'POST', body: { reviewId: b.body.review.id, reviewerId: b.body.review.reviewer_id } });

  const ov = await s.api('/overview');
  assert.equal(ov.body.stats.delivered, 2);
  assert.equal(ov.body.stats.on_time, 1);
  assert.equal(ov.body.stats.late, 1);
  assert.equal(ov.body.stats.billed_cents, 8000);
  assert.equal(ov.body.stats.pending_credit_cents, 4000);
  assert.equal(ov.body.stats.net_cents, 4000);
  assert.equal(s.stripe.calls.meterEvents.length, 2);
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
  await s.api('/demo/submit-review', { method: 'POST', body: { reviewId: first.body.review.id, reviewerId: first.body.review.reviewer_id } });
  await s.api('/demo/reset', { method: 'POST' });

  s.now.advance(1 * MIN);
  const again = await s.api('/demo/open-pr', { method: 'POST', body: {} });
  assert.equal(again.body.review.pr_number, first.body.review.pr_number, 'numbering restarts after reset');
  await s.api('/demo/submit-review', { method: 'POST', body: { reviewId: again.body.review.id, reviewerId: again.body.review.reviewer_id } });

  const ids = s.stripe.calls.meterEvents.map((e) => e.identifier);
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
  for (const id of ids) assert.ok(id.startsWith(`acme/api#${first.body.review.pr_number}@`), id);
  assert.equal(s.reviews.get(again.body.review.id).meter_status, 'sent');
});

test('demo: only the assigned senior can submit or pause a review; the client can still close the PR', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  const { body } = await s.api('/demo/open-pr', { method: 'POST', body: {} });
  const reviewId = body.review.id;
  const assigned = body.review.reviewer_id;
  const other = assigned === 1 ? 2 : 1;

  for (const path of ['/demo/submit-review', '/demo/toggle-pause']) {
    for (const reviewerId of [undefined, other, 3]) {
      const res = await s.api(path, { method: 'POST', body: { reviewId, reviewerId } });
      assert.equal(res.status, 403, `${path} as ${reviewerId}`);
    }
  }
  assert.equal(s.reviews.get(reviewId).status, 'pending', 'nothing changed');

  const paused = await s.api('/demo/toggle-pause', { method: 'POST', body: { reviewId, reviewerId: assigned } });
  assert.equal(paused.status, 200);
  assert.ok(s.reviews.get(reviewId).paused_since);
  await s.api('/demo/toggle-pause', { method: 'POST', body: { reviewId, reviewerId: assigned } });
  const done = await s.api('/demo/submit-review', { method: 'POST', body: { reviewId, reviewerId: assigned } });
  assert.equal(done.status, 200);
  assert.equal(done.body.review.status, 'on_time');

  const second = await s.api('/demo/open-pr', { method: 'POST', body: {} });
  const closed = await s.api('/demo/close-pr', { method: 'POST', body: { reviewId: second.body.review.id } });
  assert.equal(closed.body.review.status, 'cancelled');
});
