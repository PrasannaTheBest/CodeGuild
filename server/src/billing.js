import { tx, isProcessed, markProcessed } from './db.js';
import { formatDuration } from './sla.js';

/** Price id of an invoice line, across Stripe API versions. */
export function linePriceId(line) {
  return line?.pricing?.price_details?.price ?? line?.price?.id ?? line?.plan?.id ?? null;
}

function invoiceSubscriptionId(invoice) {
  const s = invoice?.parent?.subscription_details?.subscription ?? invoice?.subscription ?? null;
  return typeof s === 'string' ? s : s?.id ?? null;
}

/**
 * Billing: reports each delivered review to a Stripe Billing Meter, and issues a
 * Credit Note for late reviews when the subscription invoice is finalized.
 *
 * Clients set a price per project, so the meter counts money, not PRs: each
 * review sends value = its price in cents, and the subscription's metered Price
 * charges $0.01 per unit. A $40 review and a $75 review land on the same invoice
 * line as 4000 + 7500 units = $115.
 *
 * Meter events go through an outbox (reviews.meter_status): a review is marked
 * 'pending' in the same transaction that classifies it, then sent. Failed sends
 * are retried by flushMeterEvents(). Each event carries a stable identifier, so
 * Stripe drops duplicates if a send is retried after a timeout.
 */
export function createBilling({ db, stripe, now = Date.now, config, log = console, eventHandlers = {} }) {
  const { meterEventName, priceId, testClockId, creditSettlement } = config.stripe;
  let flushing = null;

  async function usageTimestampSeconds() {
    // Customers attached to a Stripe test clock must report usage in the clock's time.
    if (testClockId) {
      const clock = await stripe.testHelpers.testClocks.retrieve(testClockId);
      return clock.frozen_time;
    }
    return Math.floor(now() / 1000);
  }

  async function sendOne(row) {
    if (!row.stripe_customer_id) throw new Error(`Client ${row.client_id} has no Stripe customer`);
    const timestamp = await usageTimestampSeconds();
    await stripe.billing.meterEvents.create({
      event_name: meterEventName,
      identifier: row.meter_identifier,
      timestamp,
      payload: { stripe_customer_id: row.stripe_customer_id, value: String(row.price_cents) },
    });
    db.prepare(`UPDATE reviews SET meter_status = 'sent', metered_at = ?, meter_error = NULL WHERE id = ?`)
      .run(timestamp * 1000, row.id);
  }

  /** Send every pending/failed meter event. Safe to call often; runs one flush at a time. */
  function flushMeterEvents() {
    // Without a key, usage stays queued ('pending') and is sent once Stripe is configured.
    if (!config.stripe.secretKey) return Promise.resolve({ sent: 0, failed: 0, skipped: 'stripe_not_configured' });
    if (flushing) return flushing;
    flushing = (async () => {
      const rows = db.prepare(`
        SELECT r.id, r.client_id, r.meter_identifier, r.price_cents, c.stripe_customer_id
        FROM reviews r JOIN clients c ON c.id = r.client_id
        WHERE r.meter_status IN ('pending', 'failed') AND r.status IN ('on_time', 'late')
        ORDER BY r.id`).all();
      let sent = 0;
      let failed = 0;
      for (const row of rows) {
        try {
          await sendOne(row);
          sent++;
        } catch (err) {
          failed++;
          db.prepare(`UPDATE reviews SET meter_status = 'failed', meter_error = ? WHERE id = ?`)
            .run(String(err?.message ?? err).slice(0, 500), row.id);
          log.error?.(`[billing] meter event failed for review ${row.id}: ${err?.message ?? err}`);
        }
      }
      return { sent, failed };
    })().finally(() => {
      flushing = null;
    });
    return flushing;
  }

  function clientForCustomer(customerId) {
    return customerId ? db.prepare('SELECT * FROM clients WHERE stripe_customer_id = ?').get(customerId) : undefined;
  }

  function saveInvoice(invoice, client) {
    db.prepare(`
      INSERT INTO invoices (id, client_id, number, status, total_cents, amount_due_cents, currency,
                            period_start, period_end, hosted_invoice_url, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET number = excluded.number, status = excluded.status,
        total_cents = excluded.total_cents, amount_due_cents = excluded.amount_due_cents,
        hosted_invoice_url = excluded.hosted_invoice_url, updated_at = excluded.updated_at`).run(
      invoice.id, client.id, invoice.number ?? null, invoice.status ?? null, invoice.total ?? null,
      invoice.amount_due ?? null, invoice.currency ?? null, invoice.period_start ?? null,
      invoice.period_end ?? null, invoice.hosted_invoice_url ?? null, now(),
    );
  }

  async function currentStatus(invoice) {
    try {
      const fresh = await stripe.invoices.retrieve(invoice.id);
      return fresh?.status ?? invoice.status;
    } catch {
      return invoice.status;
    }
  }

  async function allLines(invoice) {
    const lines = [...(invoice.lines?.data ?? [])];
    if (invoice.lines?.has_more) {
      lines.length = 0;
      for await (const line of stripe.invoices.listLineItems(invoice.id, { limit: 100 })) lines.push(line);
    }
    return lines;
  }

  /**
   * Credit every late, not-yet-credited review that was billed on this invoice.
   * Returns the created credit note, or { skipped: reason }.
   */
  async function creditLateReviews(invoice) {
    const client = clientForCustomer(typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id);
    if (!client) return { skipped: 'unknown_customer' };
    saveInvoice(invoice, client);

    if (!invoiceSubscriptionId(invoice)) return { skipped: 'not_a_subscription_invoice' };
    if (db.prepare('SELECT 1 FROM credit_notes WHERE invoice_id = ?').get(invoice.id)) {
      return { skipped: 'already_credited' };
    }

    const lines = await allLines(invoice);
    const usageLines = lines.filter((l) => linePriceId(l) === priceId && (l.quantity ?? 0) > 0);
    if (usageLines.length === 0) return { skipped: 'no_review_usage_on_invoice' };

    // Usage periods covered by this invoice, and what was billed for reviews.
    const billedAmount = usageLines.reduce((n, l) => n + (l.amount ?? 0), 0);
    const start = Math.min(...usageLines.map((l) => l.period.start)) * 1000;
    const end = Math.max(...usageLines.map((l) => l.period.end)) * 1000;

    // Never credit more than the invoice can absorb.
    const cap = Math.min(billedAmount, Math.max(0, invoice.total ?? billedAmount));
    if (cap <= 0) return { skipped: 'nothing_to_credit' };

    // Each late review is credited at the price the client set for it.
    const candidates = db.prepare(`
      SELECT * FROM reviews
      WHERE client_id = ? AND status = 'late' AND meter_status = 'sent' AND credit_note_id IS NULL
        AND metered_at >= ? AND metered_at < ?
      ORDER BY metered_at, id`).all(client.id, start, end);
    const late = [];
    let running = 0;
    for (const r of candidates) {
      if (running + r.price_cents > cap) continue;
      late.push(r);
      running += r.price_cents;
    }
    if (late.length === 0) return { skipped: candidates.length ? 'nothing_to_credit' : 'no_late_reviews' };

    const total = running;
    const buildParams = (status) => {
      const params = baseParams();
      // On an open invoice the credit simply lowers the amount due. On a paid one
      // (Stripe usually charges right after finalizing), say where the money goes.
      if (status === 'paid') {
        if (creditSettlement === 'refund') params.refund_amount = total;
        else params.credit_amount = total;
      }
      return params;
    };
    const baseParams = () => ({
      invoice: invoice.id,
      reason: 'order_change',
      memo: `Automatic turnaround credit: ${late.length} review${late.length === 1 ? '' : 's'} delivered after the agreed turnaround.`,
      lines: late.map((r) => ({
        type: 'custom_line_item',
        description: `Late review: ${r.repo}#${r.pr_number} (${formatDuration(r.late_by_ms)} over)`.slice(0, 250),
        quantity: 1,
        unit_amount: r.price_cents,
      })),
      metadata: {
        source: 'sla_auto_credit',
        review_ids: late.map((r) => r.id).join(',').slice(0, 500),
      },
    });

    // The webhook payload is a snapshot from finalization; the invoice may have been
    // paid since. Use its current status, and retry once if it changes mid-request.
    const create = (status) =>
      stripe.creditNotes.create(buildParams(status), { idempotencyKey: `sla-credit-${invoice.id}-${status}` });
    let status = await currentStatus(invoice);
    let creditNote;
    try {
      creditNote = await create(status);
    } catch (err) {
      const fresh = await currentStatus(invoice);
      if (fresh === status) throw err;
      status = fresh;
      creditNote = await create(status);
    }

    tx(db, () => {
      db.prepare(`INSERT OR IGNORE INTO credit_notes (id, client_id, invoice_id, amount_cents, review_count, pdf_url, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(creditNote.id, client.id, invoice.id, creditNote.total ?? total, late.length, creditNote.pdf ?? null, now());
      const mark = db.prepare('UPDATE reviews SET credit_note_id = ?, invoice_id = ?, credited_at = ? WHERE id = ?');
      for (const r of late) mark.run(creditNote.id, invoice.id, now(), r.id);
    });
    log.info?.(`[billing] credit note ${creditNote.id} for ${late.length} late review(s) on invoice ${invoice.id}`);
    return creditNote;
  }

  /** Handle a verified Stripe event. Duplicates (same event id) are ignored. */
  async function handleStripeEvent(event) {
    if (isProcessed(db, 'stripe', event.id)) return { duplicate: true };
    let result = { ignored: event.type };
    const obj = event.data?.object;
    switch (event.type) {
      case 'invoice.finalized':
        result = await creditLateReviews(obj);
        break;
      case 'invoice.paid':
      case 'invoice.payment_failed':
      case 'invoice.voided':
      case 'invoice.updated': {
        const client = clientForCustomer(typeof obj.customer === 'string' ? obj.customer : obj.customer?.id);
        if (client) saveInvoice(obj, client);
        result = { saved: !!client };
        break;
      }
      default:
        // Other features (e.g. the academy's Checkout payments) register their own handlers.
        if (eventHandlers[event.type]) result = await eventHandlers[event.type](obj);
        break;
    }
    // Only mark processed after success, so a failure makes Stripe retry.
    markProcessed(db, 'stripe', event.id, now());
    return result;
  }

  return { flushMeterEvents, creditLateReviews, handleStripeEvent };
}
