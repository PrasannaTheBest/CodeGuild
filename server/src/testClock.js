/**
 * Stripe Test Clock helpers (test mode only). Advancing the clock past the end
 * of the billing period makes Stripe create and finalize the monthly invoice,
 * which triggers the automatic credit note for late reviews.
 */

export function testClockAllowed(config) {
  const key = config.stripe.secretKey || '';
  return !!(config.stripe.testClockId && (key.startsWith('sk_test_') || key.startsWith('rk_test_')));
}

export async function advanceTestClock(stripe, { testClockId, subscriptionId, days = null }) {
  const clock = await stripe.testHelpers.testClocks.retrieve(testClockId);
  if (clock.status !== 'ready') {
    return { status: clock.status, from: clock.frozen_time, to: null, alreadyAdvancing: clock.status === 'advancing' };
  }

  let target;
  if (days) {
    target = clock.frozen_time + days * 86400;
  } else {
    const sub = await stripe.subscriptions.retrieve(subscriptionId);
    // current_period_end lives on subscription items in recent API versions.
    const periodEnd = sub.items?.data?.[0]?.current_period_end ?? sub.current_period_end;
    // +2h: Stripe finalizes subscription invoices about one hour after creating them.
    target = periodEnd + 2 * 3600;
  }
  if (!target || target <= clock.frozen_time) target = clock.frozen_time + 3600;

  await stripe.testHelpers.testClocks.advance(testClockId, { frozen_time: target });
  return { status: 'advancing', from: clock.frozen_time, to: target };
}
