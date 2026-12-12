#!/usr/bin/env node
/**
 * End-to-end check without network access to Stripe or GitHub.
 *
 * Starts a tiny mock of the Stripe API, starts the real server pointed at it,
 * then sends signed GitHub and Stripe webhooks exactly as the real services would:
 *   PR #1 reviewed on time, PR #2 reviewed late, PR #3 closed unreviewed,
 *   then invoice.finalized → the server must create one credit note for PR #2.
 *
 * Usage: node server/scripts/e2e.js   (takes ~70 seconds: waits out a 1-minute turnaround)
 */
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Stripe from 'stripe';
import { signGithubPayload } from '../src/github.js';
import { ROOT_DIR } from '../src/config.js';

const MOCK_PORT = 12111;
const APP_PORT = Number(process.env.E2E_PORT || 3999);
const GH_SECRET = 'e2e_github_secret';
const WH_SECRET = 'whsec_e2e';
const CUSTOMER = 'cus_e2e';
const PRICE = 'price_e2e';
const keepRunning = process.argv.includes('--keep');

// ---- Mock Stripe API: records requests, returns plausible objects ----
const requests = [];
function parseForm(body) {
  const out = {};
  for (const [k, v] of new URLSearchParams(body)) out[k] = v;
  return out;
}
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const params = parseForm(body);
    requests.push({ method: req.method, url: req.url, params, idempotencyKey: req.headers['idempotency-key'] });
    res.setHeader('content-type', 'application/json');
    if (req.url.startsWith('/v1/billing/meter_events')) {
      return res.end(JSON.stringify({ object: 'billing.meter_event', event_name: params.event_name, identifier: params.identifier }));
    }
    if (req.url.startsWith('/v1/credit_notes')) {
      const lines = Object.keys(params).filter((k) => /^lines\[\d+\]\[unit_amount\]$/.test(k));
      const total = lines.reduce((n, k) => n + Number(params[k]), 0);
      return res.end(JSON.stringify({ id: 'cn_e2e_1', object: 'credit_note', total, pdf: 'https://example.test/cn.pdf' }));
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: { message: `mock: unhandled ${req.method} ${req.url}` } }));
  });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let delivery = 0;
async function github(event, payload) {
  const body = JSON.stringify(payload);
  const res = await fetch(`http://127.0.0.1:${APP_PORT}/webhooks/github`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-github-event': event,
      'x-github-delivery': `e2e-${++delivery}`,
      'x-hub-signature-256': signGithubPayload(GH_SECRET, body),
    },
    body,
  });
  return res.json();
}
const repo = { full_name: 'acme/api' };
const pr = (n, title) => ({ action: 'opened', repository: repo, pull_request: { number: n, title, html_url: `https://github.com/acme/api/pull/${n}`, user: { login: 'acme-dev' }, draft: false } });
const review = (n, login) => ({ action: 'submitted', repository: repo, pull_request: { number: n }, review: { state: 'approved', user: { login }, submitted_at: new Date().toISOString() } });

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? '  ✔' : '  ✖'} ${label}${detail ? `: ${detail}` : ''}`);
  if (!ok) failures++;
}

async function main() {
  await new Promise((r) => mock.listen(MOCK_PORT, r));
  const dir = mkdtempSync(path.join(tmpdir(), 'codeguild-e2e-'));
  const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/src/index.js'], {
    cwd: ROOT_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: String(APP_PORT),
      DATABASE_FILE: path.join(dir, 'e2e.db'),
      DEMO_MODE: 'true',
      TURNAROUND_MINUTES: '1',
      GITHUB_WEBHOOK_SECRET: GH_SECRET,
      GITHUB_REPOS: 'acme/api',
      STRIPE_SECRET_KEY: 'sk_test_e2e',
      STRIPE_WEBHOOK_SECRET: WH_SECRET,
      STRIPE_PRICE_ID: PRICE,
      STRIPE_CUSTOMER_ID: CUSTOMER,
      STRIPE_SUBSCRIPTION_ID: 'sub_e2e',
      STRIPE_TEST_CLOCK_ID: '',
      STRIPE_API_HOST: '127.0.0.1',
      STRIPE_API_PORT: String(MOCK_PORT),
      STRIPE_API_PROTOCOL: 'http',
    },
  });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 50 && !log.includes('running on'); i++) await sleep(100);
  if (!log.includes('running on')) throw new Error(`server did not start:\n${log}`);

  const periodStart = Math.floor(Date.now() / 1000) - 5;
  console.log('\n1) GitHub: three PRs opened');
  const p1 = await github('pull_request', pr(1, 'Fix race condition in checkout'));
  const p2 = await github('pull_request', pr(2, 'Upgrade React to v19'));
  await github('pull_request', pr(3, 'Experiment: new cache layer'));
  check('PR #1 clock started', p1.review?.status === 'pending');
  check('PR #2 clock started', p2.review?.status === 'pending');

  console.log('\n2) PR #1 reviewed on time by a senior');
  const r1 = await github('pull_request_review', review(1, 'priya-dev'));
  check('PR #1 on time', r1.review?.status === 'on_time');

  console.log('\n3) PR #3 closed without review');
  const c3 = await github('pull_request', { action: 'closed', repository: repo, pull_request: { number: 3 } });
  check('PR #3 cancelled, not billed', c3.review?.status === 'cancelled');

  console.log('\n4) Waiting 65s for PR #2 to miss its 1-minute turnaround…');
  await sleep(65_000);
  const r2 = await github('pull_request_review', review(2, 'arjun-codes'));
  check('PR #2 late', r2.review?.status === 'late', `late by ${Math.round((r2.review?.late_by_ms ?? 0) / 1000)}s`);

  const meterCalls = requests.filter((r) => r.url.startsWith('/v1/billing/meter_events'));
  check('2 meter events sent to Stripe (PR #3 not billed)', meterCalls.length === 2);
  check('meter event payload', meterCalls[0]?.params['payload[stripe_customer_id]'] === CUSTOMER
    && meterCalls[0]?.params['payload[value]'] === '1' && meterCalls[0]?.params.event_name === 'pr_reviewed',
  JSON.stringify(meterCalls[0]?.params));
  check('meter identifiers are per PR', meterCalls.map((m) => m.params.identifier).join(',').replace(/@[0-9a-z]+/g, '') === 'acme/api#1,acme/api#2');

  console.log('\n5) Stripe: invoice.finalized for the billing period');
  const periodEnd = Math.floor(Date.now() / 1000) + 60;
  const invoice = {
    id: 'in_e2e_1', object: 'invoice', customer: CUSTOMER, status: 'open', total: 8000, amount_due: 8000, currency: 'usd',
    parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_e2e' } },
    lines: { has_more: false, data: [{ id: 'il_e2e', amount: 8000, quantity: 2, period: { start: periodStart, end: periodEnd },
      pricing: { type: 'price_details', price_details: { price: PRICE } } }] },
  };
  const payload = JSON.stringify({ id: 'evt_e2e_1', object: 'event', type: 'invoice.finalized', data: { object: invoice } });
  const sig = new Stripe('sk_test_x').webhooks.generateTestHeaderString({ payload, secret: WH_SECRET });
  const send = () => fetch(`http://127.0.0.1:${APP_PORT}/webhooks/stripe`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': sig }, body: payload }).then((r) => r.json());
  const wh = await send();
  check('webhook accepted', wh.received === true, JSON.stringify(wh.result).slice(0, 80));

  const cn = requests.filter((r) => r.url.startsWith('/v1/credit_notes'));
  check('exactly one credit note requested', cn.length === 1);
  check('credit note is for the invoice', cn[0]?.params.invoice === 'in_e2e_1');
  check('one line for the late PR #2', cn[0]?.params['lines[0][description]']?.startsWith('Late review: acme/api#2') && !cn[0]?.params['lines[1][type]'],
    cn[0]?.params['lines[0][description]']);
  check('credit amount $40', cn[0]?.params['lines[0][unit_amount]'] === '4000');
  check('idempotency key set', cn[0]?.idempotencyKey === 'sla-credit-in_e2e_1-open');

  await send();
  check('replayed webhook does not create a second credit note',
    requests.filter((r) => r.url.startsWith('/v1/credit_notes')).length === 1);

  console.log('\n6) Dashboard API');
  const ov = await fetch(`http://127.0.0.1:${APP_PORT}/api/overview`).then((r) => r.json());
  check('billed $80, credited $40, client pays $40',
    ov.stats.billed_cents === 8000 && ov.stats.credited_cents === 4000 && ov.stats.net_cents === 4000,
    JSON.stringify({ billed: ov.stats.billed_cents, credited: ov.stats.credited_cents, net: ov.stats.net_cents }));
  const priya = await fetch(`http://127.0.0.1:${APP_PORT}/api/reviewers/1`).then((r) => r.json());
  const arjun = await fetch(`http://127.0.0.1:${APP_PORT}/api/reviewers/2`).then((r) => r.json());
  check('on-time reviewer earns $34, late reviewer earns $0',
    priya.stats.earned_cents === 3400 && arjun.stats.earned_cents === 0);

  console.log(failures ? `\n✖ ${failures} check(s) failed` : '\n✔ End-to-end flow passed');
  if (keepRunning) {
    console.log(`\nServer still running at http://127.0.0.1:${APP_PORT} (Ctrl+C to stop)`);
    await new Promise(() => {});
  }
  server.kill('SIGTERM');
  mock.close();
  rmSync(dir, { recursive: true, force: true });
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
