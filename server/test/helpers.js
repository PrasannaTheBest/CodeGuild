import Stripe from 'stripe';
import { openDb, seedIfEmpty } from '../src/db.js';
import { seedAcademyTasks } from '../src/academy.js';
import { buildConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { signGithubPayload } from '../src/github.js';

export const GITHUB_SECRET = 'gh_test_secret';
export const STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';
export const PRICE_ID = 'price_test_review';
export const CUSTOMER_ID = 'cus_test_acme';

const realStripe = new Stripe('sk_test_offline');

/** Fake Stripe client: records calls, never touches the network. */
export function fakeStripe({ failMeterTimes = 0, invoiceStatuses = [], rejectOpenOnce = false } = {}) {
  const calls = { meterEvents: [], creditNotes: [], checkoutSessions: [] };
  const sessions = new Map();
  let failures = failMeterTimes;
  let cn = 0;
  return {
    calls,
    webhooks: realStripe.webhooks,
    billing: {
      meterEvents: {
        create: async (params) => {
          if (failures > 0) {
            failures--;
            throw new Error('Simulated Stripe outage');
          }
          calls.meterEvents.push(params);
          return { object: 'billing.meter_event', ...params };
        },
      },
    },
    checkout: {
      sessions: {
        create: async (params) => {
          const id = `cs_test_${calls.checkoutSessions.length + 1}`;
          calls.checkoutSessions.push(params);
          const session = { id, object: 'checkout.session', url: `https://checkout.stripe.test/${id}`, payment_status: 'unpaid',
            status: 'open', metadata: params.metadata, payment_intent: null };
          sessions.set(id, session);
          return session;
        },
        retrieve: async (id) => {
          const s = sessions.get(id);
          if (!s) throw new Error('No such checkout session');
          return s;
        },
      },
      /** Test helper: mark a session as paid, as if the student completed Checkout. */
      pay(id) {
        Object.assign(sessions.get(id), { payment_status: 'paid', status: 'complete', payment_intent: `pi_for_${id}` });
        return sessions.get(id);
      },
    },
    creditNotes: {
      create: async (params, opts) => {
        if (rejectOpenOnce && !params.credit_amount && !params.refund_amount) {
          rejectOpenOnce = false;
          throw new Error('Invoice is paid: specify credit_amount, refund_amount or out_of_band_amount');
        }
        calls.creditNotes.push({ params, opts });
        const total = params.lines.reduce((n, l) => n + l.unit_amount * l.quantity, 0);
        return { id: `cn_test_${++cn}`, object: 'credit_note', total, pdf: 'https://example.test/cn.pdf' };
      },
    },
    invoices: {
      // Each retrieve returns the next queued status; with none queued it fails,
      // and billing falls back to the status in the webhook payload.
      retrieve: async (id) => {
        if (invoiceStatuses.length === 0) throw new Error('retrieve not stubbed');
        return { id, status: invoiceStatuses.length > 1 ? invoiceStatuses.shift() : invoiceStatuses[0] };
      },
      listLineItems: () => {
        throw new Error('not expected in tests');
      },
    },
    testHelpers: { testClocks: { retrieve: async () => ({ frozen_time: 0 }) } },
  };
}

/** Controllable clock (ms). */
export function fakeClock(start = Date.UTC(2026, 11, 1, 9, 0, 0)) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => {
    t += ms;
  };
  now.set = (ms) => {
    t = ms;
  };
  return now;
}

export const MIN = 60_000;

export function setup({ turnaroundMinutes = 60, stripeOpts, env = {}, fetchImpl } = {}) {
  const config = buildConfig({
    GITHUB_WEBHOOK_SECRET: GITHUB_SECRET,
    STRIPE_SECRET_KEY: 'sk_test_offline',
    STRIPE_WEBHOOK_SECRET,
    STRIPE_PRICE_ID: PRICE_ID,
    STRIPE_CUSTOMER_ID: CUSTOMER_ID,
    STRIPE_SUBSCRIPTION_ID: 'sub_test_acme',
    PRICE_PER_PR_CENTS: '4000',
    TURNAROUND_MINUTES: String(turnaroundMinutes),
    GITHUB_REPOS: 'acme/api',
    REVIEWERS: 'priya-dev:Priya:senior,arjun-codes:Arjun:senior,rahul-learns:Rahul:junior',
    DEMO_MODE: 'true',
    ...env,
  });
  const db = openDb(':memory:');
  const now = fakeClock();
  seedIfEmpty(db, config.seed, now());
  seedAcademyTasks(db, now());
  const stripe = fakeStripe(stripeOpts);
  const silent = { info() {}, warn() {}, error() {} };
  const { app, billing, reviews, academy } = createApp({ db, stripe, config, now, log: silent, staticDir: '/nonexistent', fetchImpl });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let delivery = 0;

  async function github(event, payload, { deliveryId = `d-${++delivery}`, signature } = {}) {
    const body = JSON.stringify(payload);
    const res = await fetch(`${base}/webhooks/github`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': event,
        'x-github-delivery': deliveryId,
        'x-hub-signature-256': signature ?? signGithubPayload(GITHUB_SECRET, body),
      },
      body,
    });
    return { status: res.status, body: await res.json() };
  }

  async function stripeEvent(type, object, { id = `evt_${Math.random().toString(36).slice(2)}`, secret } = {}) {
    const payload = JSON.stringify({ id, object: 'event', type, data: { object } });
    const header = realStripe.webhooks.generateTestHeaderString({ payload, secret: secret ?? STRIPE_WEBHOOK_SECRET });
    const res = await fetch(`${base}/webhooks/stripe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': header },
      body: payload,
    });
    return { status: res.status, body: await res.json() };
  }

  // Sessions per identity. Default: a registered super admin (sees everything).
  // as: 'superadmin' | 'client' | 'priya' | 'arjun' | 'rahul' | 'anon'
  const cookies = {};
  const DEMO_EMAILS = { client: 'client@codeguild.dev', priya: 'priya@codeguild.dev', arjun: 'arjun@codeguild.dev', rahul: 'rahul@codeguild.dev' };
  async function signIn(as) {
    if (as === 'anon') return '';
    if (cookies[as]) return cookies[as];
    const res = as === 'superadmin'
      ? await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Admin', email: 'admin@test.dev', password: 'admin-password' }) })
      : await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: DEMO_EMAILS[as], password: config.demoPassword }) });
    if (!res.ok) throw new Error(`sign-in as ${as} failed: ${res.status} ${await res.text()}`);
    cookies[as] = res.headers.get('set-cookie').split(';')[0];
    return cookies[as];
  }

  async function api(path, { method = 'GET', body, as = 'superadmin' } = {}) {
    const cookie = await signIn(as);
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  }

  /** A senior accepts an open PR (first come, first served); the clock starts at s.now(). */
  async function accept(prNumber, reviewerId = 1, repo = 'acme/api') {
    const review = db.prepare('SELECT id FROM reviews WHERE repo = ? AND pr_number = ?').get(repo, prNumber);
    return api(`/reviews/${review.id}/accept`, { method: 'POST', body: { reviewerId } });
  }

  const close = () => new Promise((r) => server.close(r));
  return { db, now, stripe, config, billing, reviews, academy, github, stripeEvent, api, accept, signIn, close, base };
}

// ---- GitHub payload builders ----
export const prOpened = (number, extra = {}) => ({
  action: 'opened',
  repository: { full_name: 'acme/api' },
  pull_request: { number, title: `PR ${number}`, html_url: `https://github.com/acme/api/pull/${number}`, user: { login: 'acme-dev' }, draft: false, ...extra },
});

export const prAction = (action, number, extra = {}) => ({
  action,
  repository: { full_name: 'acme/api' },
  pull_request: { number },
  ...extra,
});

export const reviewSubmitted = (number, login, state = 'approved', submittedAt) => ({
  action: 'submitted',
  repository: { full_name: 'acme/api' },
  pull_request: { number },
  review: { state, user: { login }, submitted_at: submittedAt },
});

/** A finalized subscription invoice with one metered line for `quantity` reviews. */
export function invoice({ id = 'in_test_1', quantity, periodStart, periodEnd, status = 'open', unit = 4000 }) {
  return {
    id,
    object: 'invoice',
    customer: CUSTOMER_ID,
    status,
    total: quantity * unit,
    amount_due: status === 'paid' ? 0 : quantity * unit,
    currency: 'usd',
    parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_test_acme' } },
    lines: {
      has_more: false,
      data: [
        {
          id: 'il_1',
          amount: quantity * unit,
          quantity,
          period: { start: periodStart, end: periodEnd },
          pricing: { type: 'price_details', price_details: { price: PRICE_ID } },
        },
      ],
    },
  };
}
