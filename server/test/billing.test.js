import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, prOpened, reviewSubmitted, invoice, MIN } from './helpers.js';

/** Open + review PRs: `lateFlags` true = late. Returns billing period in seconds. */
async function deliver(s, lateFlags) {
  const start = Math.floor(s.now() / 1000) - 1;
  let n = s.nextPr ?? 100;
  for (const late of lateFlags) {
    n++;
    await s.github('pull_request', prOpened(n));
    await s.accept(n);
    s.now.advance(late ? 90 * MIN : 30 * MIN);
    await s.github('pull_request_review', reviewSubmitted(n, 'priya-dev'));
  }
  s.nextPr = n;
  return { start, end: Math.floor(s.now() / 1000) + 60 };
}

test('invoice.finalized issues one credit note covering exactly the late reviews', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  const { start, end } = await deliver(s, [false, true, false, true]);

  const res = await s.stripeEvent('invoice.finalized', invoice({ quantity: 4, periodStart: start, periodEnd: end }));
  assert.equal(res.status, 200);
  assert.equal(s.stripe.calls.creditNotes.length, 1);

  const { params, opts } = s.stripe.calls.creditNotes[0];
  assert.equal(params.invoice, 'in_test_1');
  assert.equal(params.lines.length, 2);
  for (const line of params.lines) {
    assert.equal(line.type, 'custom_line_item');
    assert.equal(line.unit_amount, 4000);
    assert.match(line.description, /^Late review: acme\/api#10[24] \(30m 0s over\)$/);
  }
  assert.equal(params.credit_amount, undefined, 'open invoice: credit just lowers the amount due');
  assert.equal(opts.idempotencyKey, 'sla-credit-in_test_1-open');

  const ov = await s.api('/overview');
  assert.equal(ov.body.stats.credited_cents, 8000);
  assert.equal(ov.body.stats.net_cents, 8000);
  assert.equal(ov.body.stats.pending_credit_cents, 0);
  assert.equal(ov.body.creditNotes[0].review_count, 2);
  assert.equal(ov.body.invoices[0].id, 'in_test_1');
});

test('replayed or repeated invoice events never create a second credit note', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  const { start, end } = await deliver(s, [true]);
  const inv = invoice({ quantity: 1, periodStart: start, periodEnd: end });
  await s.stripeEvent('invoice.finalized', inv, { id: 'evt_same' });
  const replay = await s.stripeEvent('invoice.finalized', inv, { id: 'evt_same' });
  assert.equal(replay.body.result.duplicate, true);
  const other = await s.stripeEvent('invoice.finalized', inv, { id: 'evt_other' });
  assert.equal(other.body.result.skipped, 'already_credited');
  assert.equal(s.stripe.calls.creditNotes.length, 1);
});

test('no late reviews means no credit note', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  const { start, end } = await deliver(s, [false, false]);
  const res = await s.stripeEvent('invoice.finalized', invoice({ quantity: 2, periodStart: start, periodEnd: end }));
  assert.equal(res.body.result.skipped, 'no_late_reviews');
  assert.equal(s.stripe.calls.creditNotes.length, 0);
});

test('late reviews outside the invoice period wait for their own invoice', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  const first = await deliver(s, [true]);
  const second = await deliver(s, [true]); // reported after the first period ends

  await s.stripeEvent('invoice.finalized', invoice({ id: 'in_a', quantity: 1, periodStart: first.start, periodEnd: first.end }));
  assert.equal(s.stripe.calls.creditNotes.length, 1);
  assert.equal(s.stripe.calls.creditNotes[0].params.lines.length, 1);

  await s.stripeEvent('invoice.finalized', invoice({ id: 'in_b', quantity: 1, periodStart: first.end, periodEnd: second.end }));
  assert.equal(s.stripe.calls.creditNotes.length, 2);
  assert.equal(s.stripe.calls.creditNotes[1].params.lines.length, 1);
});

test('credit never exceeds the quantity billed on the invoice', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  const { start, end } = await deliver(s, [true, true, true]);
  await s.stripeEvent('invoice.finalized', invoice({ quantity: 2, periodStart: start, periodEnd: end }));
  assert.equal(s.stripe.calls.creditNotes[0].params.lines.length, 2);
});

test('paid invoice: credit goes to the customer balance, or refund when configured', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  const { start, end } = await deliver(s, [true]);
  await s.stripeEvent('invoice.finalized', invoice({ quantity: 1, periodStart: start, periodEnd: end, status: 'paid' }));
  assert.equal(s.stripe.calls.creditNotes[0].params.credit_amount, 4000);

  const r = setup({ turnaroundMinutes: 60, env: { CREDIT_SETTLEMENT: 'refund' } });
  t.after(r.close);
  const p = await deliver(r, [true]);
  await r.stripeEvent('invoice.finalized', invoice({ quantity: 1, periodStart: p.start, periodEnd: p.end, status: 'paid' }));
  assert.equal(r.stripe.calls.creditNotes[0].params.refund_amount, 4000);
});

test('invoices for other customers or without review usage are skipped', async (t) => {
  const s = setup({ turnaroundMinutes: 60 });
  t.after(s.close);
  const { start, end } = await deliver(s, [true]);
  const stranger = await s.stripeEvent('invoice.finalized', { ...invoice({ quantity: 1, periodStart: start, periodEnd: end }), customer: 'cus_other' });
  assert.equal(stranger.body.result.skipped, 'unknown_customer');
  const noUsage = await s.stripeEvent('invoice.finalized', invoice({ quantity: 0, periodStart: start, periodEnd: end }));
  assert.equal(noUsage.body.result.skipped, 'no_review_usage_on_invoice');
  assert.equal(s.stripe.calls.creditNotes.length, 0);
});

test('Stripe webhooks with a bad signature are rejected', async (t) => {
  const s = setup();
  t.after(s.close);
  const res = await s.stripeEvent('invoice.finalized', invoice({ quantity: 1, periodStart: 0, periodEnd: 1 }), { secret: 'whsec_wrong' });
  assert.equal(res.status, 400);
});

test('invoice paid after finalization: uses the live status and credits the balance', async (t) => {
  const s = setup({ turnaroundMinutes: 60, stripeOpts: { invoiceStatuses: ['paid'] } });
  t.after(s.close);
  const { start, end } = await deliver(s, [true]);
  await s.stripeEvent('invoice.finalized', invoice({ quantity: 1, periodStart: start, periodEnd: end, status: 'open' }));
  const { params, opts } = s.stripe.calls.creditNotes[0];
  assert.equal(params.credit_amount, 4000);
  assert.equal(opts.idempotencyKey, 'sla-credit-in_test_1-paid');
});

test('invoice paid between the status check and the credit note: retries once with the new status', async (t) => {
  const s = setup({ turnaroundMinutes: 60, stripeOpts: { invoiceStatuses: ['open', 'paid'], rejectOpenOnce: true } });
  t.after(s.close);
  const { start, end } = await deliver(s, [true]);
  const res = await s.stripeEvent('invoice.finalized', invoice({ quantity: 1, periodStart: start, periodEnd: end }));
  assert.equal(res.status, 200);
  assert.equal(s.stripe.calls.creditNotes.length, 1);
  assert.equal(s.stripe.calls.creditNotes[0].params.credit_amount, 4000);
  const ov = await s.api('/overview');
  assert.equal(ov.body.stats.credited_cents, 4000);
});
