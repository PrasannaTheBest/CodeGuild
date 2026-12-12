import { createStripe } from './stripeClient.js';
import { buildConfig, loadEnvFile } from './config.js';
import { openDb, seedIfEmpty, syncSeedClient } from './db.js';
import { seedAcademyTasks } from './academy.js';
import { createApp } from './app.js';
import { timing } from './sla.js';

loadEnvFile();
const config = buildConfig();

if (!config.stripe.secretKey) {
  console.warn('[setup] STRIPE_SECRET_KEY is not set: reviews will be tracked, but usage stays queued until it is.');
} else if (config.stripe.secretKey.startsWith('sk_live_') && config.demoMode) {
  console.error('[setup] Refusing to start: DEMO_MODE=true with a live Stripe key. Use a test key (sk_test_...).');
  process.exit(1);
}

const db = openDb(config.databaseFile);
if (seedIfEmpty(db, config.seed, Date.now())) {
  console.log(`[setup] Created client "${config.seed.clientName}" for repos: ${config.seed.repos.join(', ')}`);
} else {
  syncSeedClient(db, config.seed);
}
seedAcademyTasks(db, Date.now());

// A placeholder key keeps webhook verification helpers available before setup.
const stripe = createStripe(config.stripe.secretKey || 'sk_test_placeholder');
const { app, billing } = createApp({ db, stripe, config });

// Background job: retry failed meter events and log reviews that just went overdue.
const warned = new Set();
const timer = setInterval(async () => {
  try {
    if (config.stripe.secretKey) await billing.flushMeterEvents();
    const now = Date.now();
    for (const r of db.prepare("SELECT * FROM reviews WHERE status = 'pending'").all()) {
      const t = timing(r, now);
      if (t.overdue && !warned.has(r.id)) {
        warned.add(r.id);
        console.warn(`[sla] ${r.repo}#${r.pr_number} is past its turnaround deadline`);
      }
    }
  } catch (err) {
    console.error('[jobs] background check failed', err);
  }
}, config.deadlineCheckSeconds * 1000);
timer.unref();

const server = app.listen(config.port, () => {
  console.log(`CodeGuild running on http://localhost:${config.port} (demo mode: ${config.demoMode ? 'on' : 'off'})`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
