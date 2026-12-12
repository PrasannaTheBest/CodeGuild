#!/usr/bin/env node
/**
 * One-time Stripe setup for CodeGuild (test mode).
 *
 * Creates, or reuses if they already exist:
 *   1. Billing Meter   "pr_reviewed" (sum of value)
 *   2. Product + metered monthly Price linked to the meter: $0.01 per unit (lookup key: codeguild_review_cents).
 *      Clients set a price per project, so each review reports its price in cents as the meter value.
 *   3. Test Clock      (optional, default on) so you can jump to the end of the billing month
 *   4. Customer        for the demo client, with the test card pm_card_visa as default
 *   5. Subscription    to the metered price
 *
 * Then writes the resulting ids into .env.
 *
 * Usage:
 *   npm run stripe:setup                      # with a test clock (recommended for demos)
 *   npm run stripe:setup -- --no-test-clock   # real-time billing
 *   npm run stripe:setup -- --new-customer    # create a fresh customer/subscription
 *   npm run stripe:setup -- --webhook-url https://your-app.onrender.com
 *                                             # also register the Stripe webhook for a deployed app
 */
import { createStripe } from '../src/stripeClient.js';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT_DIR, buildConfig, loadEnvFile } from '../src/config.js';

const ENV_FILE = path.join(ROOT_DIR, '.env');
loadEnvFile(ENV_FILE);
const config = buildConfig();
const args = new Set(process.argv.slice(2));
const useTestClock = !args.has('--no-test-clock');
const forceNewCustomer = args.has('--new-customer');
const urlIdx = process.argv.indexOf('--webhook-url');
const publicUrl = urlIdx > -1 ? String(process.argv[urlIdx + 1] || '').replace(/\/+$/, '') : '';
if (urlIdx > -1 && !/^https:\/\/[^\s/]+/.test(publicUrl)) {
  console.error('\n✖ --webhook-url needs your public https URL, e.g. --webhook-url https://codeguild.onrender.com\n');
  process.exit(1);
}
const WEBHOOK_EVENTS = [
  'invoice.finalized', 'invoice.paid', 'invoice.payment_failed', 'invoice.voided', 'invoice.updated',
  // Academy enrolment payments (Stripe Checkout)
  'checkout.session.completed', 'checkout.session.async_payment_succeeded',
];
const LOOKUP_KEY = 'codeguild_review_cents';

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

const key = config.stripe.secretKey;
if (!key) fail('Set STRIPE_SECRET_KEY=sk_test_... in .env first (Stripe Dashboard → Developers → API keys).');
if (!key.startsWith('sk_test_') && !key.startsWith('rk_test_')) {
  fail('This script only runs with a TEST key (sk_test_...). Never run demo setup against live mode.');
}

const stripe = createStripe(key);
const step = (msg) => console.log(`• ${msg}`);

function updateEnv(values) {
  let text = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, 'utf8') : '';
  for (const [k, v] of Object.entries(values)) {
    const line = `${k}=${v}`;
    const re = new RegExp(`^${k}=.*$`, 'm');
    text = re.test(text) ? text.replace(re, line) : `${text.replace(/\n?$/, '\n')}${line}\n`;
  }
  writeFileSync(ENV_FILE, text);
}

async function findOrCreateMeter() {
  for await (const meter of stripe.billing.meters.list({ status: 'active', limit: 100 })) {
    if (meter.event_name === config.stripe.meterEventName) {
      step(`Billing Meter exists: ${meter.id} (${meter.event_name})`);
      return meter;
    }
  }
  const meter = await stripe.billing.meters.create({
    display_name: 'Code review (USD cents)',
    event_name: config.stripe.meterEventName,
    default_aggregation: { formula: 'sum' },
    customer_mapping: { type: 'by_id', event_payload_key: 'stripe_customer_id' },
    value_settings: { event_payload_key: 'value' },
  });
  step(`Created Billing Meter: ${meter.id} (${meter.event_name})`);
  return meter;
}

async function findOrCreatePrice(meter) {
  const existing = await stripe.prices.list({ lookup_keys: [LOOKUP_KEY], active: true, limit: 1 });
  const found = existing.data[0];
  if (found && found.recurring?.meter === meter.id && found.unit_amount === 1 && found.currency === config.seed.currency) {
    step(`Metered Price exists: ${found.id} (0.01 ${found.currency.toUpperCase()} per unit; 1 unit = 1 cent of review price)`);
    return found;
  }
  const product = await stripe.products.create({
    name: 'Code review (per pull request)',
    description: 'Senior engineer code review, billed per pull request. Late reviews are credited automatically.',
    metadata: { app: 'codeguild' },
  });
  const price = await stripe.prices.create({
    product: product.id,
    currency: config.seed.currency,
    unit_amount: 1, // 1 cent per unit: each review sends its own price in cents
    recurring: { interval: 'month', usage_type: 'metered', meter: meter.id },
    lookup_key: LOOKUP_KEY,
    transfer_lookup_key: true,
    nickname: "Per review, at the client's price (USD cents)",
  });
  step(`Created Product ${product.id} and metered Price ${price.id} (0.01 ${price.currency.toUpperCase()} per unit)`);
  return price;
}

/** Register (or re-register) the webhook endpoint for a deployed app. Returns its signing secret. */
async function registerWebhook(url) {
  const target = `${url}/webhooks/stripe`;
  for await (const ep of stripe.webhookEndpoints.list({ limit: 100 })) {
    // A signing secret is only shown at creation, so replace an existing endpoint for this URL.
    if (ep.url === target) {
      await stripe.webhookEndpoints.del(ep.id);
      step(`Replaced existing webhook endpoint ${ep.id}`);
    }
  }
  const ep = await stripe.webhookEndpoints.create({
    url: target,
    enabled_events: WEBHOOK_EVENTS,
    description: 'CodeGuild: invoices → automatic credit notes for late reviews',
  });
  step(`Created webhook endpoint ${ep.id} → ${target}`);
  return ep.secret;
}

async function main() {
  console.log('\nSetting up Stripe (test mode) for CodeGuild…\n');
  const meter = await findOrCreateMeter();
  const price = await findOrCreatePrice(meter);

  const reuse = !forceNewCustomer && process.env.STRIPE_CUSTOMER_ID && process.env.STRIPE_SUBSCRIPTION_ID;
  let customerId = process.env.STRIPE_CUSTOMER_ID;
  let subscriptionId = process.env.STRIPE_SUBSCRIPTION_ID;
  let testClockId = process.env.STRIPE_TEST_CLOCK_ID || '';

  if (reuse) {
    const sub = await stripe.subscriptions.retrieve(subscriptionId).catch(() => null);
    if (!sub || ['canceled', 'incomplete_expired'].includes(sub.status)) {
      fail('The subscription in .env is missing or canceled. Re-run with --new-customer.');
    }
    step(`Reusing customer ${customerId} and subscription ${subscriptionId}`);
  } else {
    if (useTestClock) {
      const clock = await stripe.testHelpers.testClocks.create({
        frozen_time: Math.floor(Date.now() / 1000),
        name: 'CodeGuild demo clock',
      });
      testClockId = clock.id;
      step(`Created Test Clock: ${clock.id}`);
    } else {
      testClockId = '';
    }

    const customer = await stripe.customers.create({
      name: config.seed.clientName,
      description: 'CodeGuild demo client',
      email: 'billing@acme.example',
      // Indian Stripe accounts need the customer's name and address for international (export) payments.
      address: { line1: '1 Market St', city: 'San Francisco', state: 'CA', postal_code: '94105', country: 'US' },
      metadata: { app: 'codeguild' },
      ...(testClockId ? { test_clock: testClockId } : {}),
    });
    customerId = customer.id;
    const pm = await stripe.paymentMethods.attach('pm_card_visa', { customer: customer.id });
    await stripe.customers.update(customer.id, { invoice_settings: { default_payment_method: pm.id } });
    step(`Created Customer ${customer.id} with test card •••• ${pm.card?.last4 ?? '4242'}`);

    const sub = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: price.id }],
      metadata: { app: 'codeguild', turnaround_minutes: String(config.seed.turnaroundMinutes) },
    });
    subscriptionId = sub.id;
    step(`Created Subscription ${sub.id} (status: ${sub.status})`);
  }

  const ids = {
    STRIPE_METER_EVENT_NAME: meter.event_name,
    STRIPE_PRICE_ID: price.id,
    STRIPE_CUSTOMER_ID: customerId,
    STRIPE_SUBSCRIPTION_ID: subscriptionId,
    STRIPE_TEST_CLOCK_ID: testClockId,
  };
  let webhookSecret = '';
  if (publicUrl) webhookSecret = await registerWebhook(publicUrl);
  updateEnv(ids);

  if (publicUrl) {
    console.log('\n✔ Stripe is set up for your deployed app.');
    console.log('\nAdd these environment variables in your hosting dashboard (e.g. Render → your service → Environment),');
    console.log('then redeploy. Keep STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET private.\n');
    console.log('STRIPE_SECRET_KEY=<your sk_test_ key>');
    console.log(`STRIPE_WEBHOOK_SECRET=${webhookSecret}`);
    for (const [k, v] of Object.entries(ids)) console.log(`${k}=${v}`);
    console.log('\nIf the app already started with old settings, clear its database (see docs/DEPLOY.md, "Reset the live demo").\n');
    return;
  }

  console.log(`\n✔ Done. Wrote ids to ${path.relative(process.cwd(), ENV_FILE) || '.env'}.`);
  console.log('\nNext steps:');
  console.log('  1. Forward Stripe webhooks to your server (keep this running):');
  console.log('       stripe listen --forward-to localhost:3000/webhooks/stripe');
  console.log('     and copy the printed "whsec_..." into STRIPE_WEBHOOK_SECRET in .env');
  console.log('  2. If the server already created a database with old ids, delete data/codeguild.db');
  console.log('  3. npm start   (or: npm run dev)');
  if (testClockId) console.log('  4. After a few reviews:  npm run stripe:advance   → invoice + automatic credit note');
  console.log('');
}

main().catch((err) => fail(err?.raw?.message ?? err?.message ?? String(err)));
