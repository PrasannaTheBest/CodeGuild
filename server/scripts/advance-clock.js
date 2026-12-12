#!/usr/bin/env node
/**
 * Advance the Stripe Test Clock past the end of the current billing period, so
 * Stripe creates and finalizes the monthly invoice. The invoice.finalized
 * webhook then makes the server issue the automatic credit note for late reviews.
 * (The dashboard's "End billing month" button does the same thing.)
 *
 * Usage:
 *   npm run stripe:advance              # to just after the current period end
 *   npm run stripe:advance -- --days 3  # advance by N days instead
 */
import { createStripe } from '../src/stripeClient.js';
import { buildConfig, loadEnvFile } from '../src/config.js';
import { advanceTestClock, testClockAllowed } from '../src/testClock.js';

loadEnvFile();
const config = buildConfig();

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}
if (!testClockAllowed(config)) fail('Needs a test key in STRIPE_SECRET_KEY and STRIPE_TEST_CLOCK_ID (run `npm run stripe:setup`).');

const stripe = createStripe(config.stripe.secretKey);
const daysIdx = process.argv.indexOf('--days');
const days = daysIdx > -1 ? Number(process.argv[daysIdx + 1]) : null;

async function main() {
  const result = await advanceTestClock(stripe, {
    testClockId: config.stripe.testClockId,
    subscriptionId: process.env.STRIPE_SUBSCRIPTION_ID,
    days,
  });
  if (result.status !== 'advancing') fail(`Test clock is "${result.status}". Wait a few seconds and try again.`);
  console.log(`Advancing test clock ${config.stripe.testClockId}`);
  console.log(`  from ${new Date(result.from * 1000).toISOString()}`);
  console.log(`  to   ${new Date(result.to * 1000).toISOString()}`);

  for (let i = 0; i < 60; i++) {
    const c = await stripe.testHelpers.testClocks.retrieve(config.stripe.testClockId);
    if (c.status === 'ready') {
      console.log('✔ Clock advanced. Stripe is creating and finalizing the invoice.');
      console.log('  Watch the server log for "credit note", then refresh the dashboard.');
      return;
    }
    if (c.status === 'internal_failure') fail('Stripe reported internal_failure while advancing the clock.');
    await new Promise((r) => setTimeout(r, 2000));
  }
  console.log('Clock is still advancing; check the Stripe Dashboard → Billing → Test clocks.');
}

main().catch((err) => fail(err?.raw?.message ?? err?.message ?? String(err)));
