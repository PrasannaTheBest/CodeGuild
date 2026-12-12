import Stripe from 'stripe';

/**
 * Stripe client using the fetch-based HTTP client (works on every Node 22 host,
 * and behind HTTPS proxies when NODE_USE_ENV_PROXY=1 is set).
 * STRIPE_API_HOST/PORT/PROTOCOL point it at a local mock API (used by the e2e check).
 */
export function createStripe(secretKey, options = {}) {
  return new Stripe(secretKey, {
    httpClient: Stripe.createFetchHttpClient(),
    maxNetworkRetries: 2,
    appInfo: { name: 'CodeGuild' },
    ...(process.env.STRIPE_API_HOST
      ? {
          host: process.env.STRIPE_API_HOST,
          port: Number(process.env.STRIPE_API_PORT || 443),
          protocol: process.env.STRIPE_API_PROTOCOL || 'https',
        }
      : {}),
    ...options,
  });
}
