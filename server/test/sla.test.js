import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, deadlineOf, timing, formatDuration } from '../src/sla.js';
import { payoutSplit } from '../src/reviews.js';

const MIN = 60_000;
const base = { opened_at: 0, turnaround_ms: 60 * MIN, paused_ms: 0, paused_since: null, status: 'pending' };

test('review exactly at the deadline is on time; one ms later is late', () => {
  assert.deepEqual(classify(base, 60 * MIN), { status: 'on_time', lateByMs: 0 });
  assert.deepEqual(classify(base, 60 * MIN + 1), { status: 'late', lateByMs: 1 });
});

test('completed and running pauses extend the deadline', () => {
  const paused = { ...base, paused_ms: 10 * MIN };
  assert.equal(deadlineOf(paused, 0), 70 * MIN);
  const running = { ...base, paused_since: 30 * MIN };
  assert.equal(deadlineOf(running, 50 * MIN), 80 * MIN); // 20 min of running pause
});

test('a paused review is never reported overdue', () => {
  const t = timing({ ...base, paused_since: 10 * MIN }, 500 * MIN);
  assert.equal(t.paused, true);
  assert.equal(t.overdue, false);
  assert.equal(timing(base, 61 * MIN).overdue, true);
});

test('payout: platform fee, junior share, and nothing for late reviews', () => {
  const onTime = { status: 'on_time', price_cents: 4000, junior_id: null };
  assert.deepEqual(payoutSplit(onTime, 15), { totalCents: 3400, seniorCents: 3400, juniorCents: 0 });
  const team = { ...onTime, junior_id: 3, junior_share_pct: 30 };
  assert.deepEqual(payoutSplit(team, 15), { totalCents: 3400, seniorCents: 2380, juniorCents: 1020 });
  assert.deepEqual(payoutSplit({ ...team, status: 'late' }, 15), { totalCents: 0, seniorCents: 0, juniorCents: 0 });
});

test('formatDuration', () => {
  assert.equal(formatDuration(42_000), '42s');
  assert.equal(formatDuration(3 * MIN + 5000), '3m 5s');
  assert.equal(formatDuration(3 * 60 * MIN + 12 * MIN), '3h 12m');
});
