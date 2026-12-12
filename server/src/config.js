import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Load ROOT/.env into process.env (values already set in the environment win). */
export function loadEnvFile(file = path.join(ROOT_DIR, '.env')) {
  if (existsSync(file)) process.loadEnvFile(file);
}

function int(value, fallback) {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

/**
 * Parse REVIEWERS="login:Display Name:senior,login2:Name Two:junior"
 */
export function parseReviewers(value) {
  if (!value) return [];
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const [login, name, level] = entry.split(':').map((p) => p?.trim());
      return { login, name: name || login, level: level === 'junior' ? 'junior' : 'senior' };
    })
    .filter((r) => r.login);
}

export function buildConfig(env = process.env) {
  return {
    port: int(env.PORT, 3000),
    databaseFile: env.DATABASE_FILE || path.join(ROOT_DIR, 'data', 'codeguild.db'),
    demoMode: bool(env.DEMO_MODE, true),
    platformFeePct: int(env.PLATFORM_FEE_PCT, 15),
    minJuniorSharePct: int(env.MIN_JUNIOR_SHARE_PCT, 20),
    pauseLabel: env.SLA_PAUSE_LABEL || 'sla-paused',
    deadlineCheckSeconds: int(env.DEADLINE_CHECK_SECONDS, 15),

    // Signs login cookies. Optional: derived from GITHUB_WEBHOOK_SECRET when unset.
    sessionSecret: env.SESSION_SECRET || '',
    // Password of the seeded demo client/senior/junior logins (shown on the login page in demo mode).
    demoPassword: env.DEMO_PASSWORD || 'codeguild-demo',

    // Public address of the site (for Stripe Checkout return links). Falls back to the request's host.
    publicUrl: (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/$/, ''),

    github: {
      webhookSecret: env.GITHUB_WEBHOOK_SECRET || '',
      // Optional: raises the GitHub API rate limit used to verify merged academy PRs.
      token: env.GITHUB_TOKEN || '',
    },

    academy: {
      courseFeeCents: int(env.ACADEMY_FEE_CENTS, 4900),
      currency: (env.ACADEMY_CURRENCY || env.CURRENCY || 'usd').toLowerCase(),
      requiredMerges: int(env.ACADEMY_REQUIRED_MERGES, 3),
      mentorReviewFeeCents: int(env.ACADEMY_MENTOR_REVIEW_CENTS, 500),
      mentorAssessmentFeeCents: int(env.ACADEMY_MENTOR_ASSESSMENT_CENTS, 1000),
    },

    stripe: {
      secretKey: env.STRIPE_SECRET_KEY || '',
      webhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
      meterEventName: env.STRIPE_METER_EVENT_NAME || 'pr_reviewed',
      priceId: env.STRIPE_PRICE_ID || '',
      testClockId: env.STRIPE_TEST_CLOCK_ID || '',
      // How to settle a credit note when the invoice is already paid: 'balance' or 'refund'.
      creditSettlement: env.CREDIT_SETTLEMENT === 'refund' ? 'refund' : 'balance',
    },

    // First client, created on startup if the database has no clients yet.
    seed: {
      clientName: env.CLIENT_NAME || 'Acme Labs',
      stripeCustomerId: env.STRIPE_CUSTOMER_ID || '',
      stripeSubscriptionId: env.STRIPE_SUBSCRIPTION_ID || '',
      pricePerPrCents: int(env.PRICE_PER_PR_CENTS, 4000),
      currency: (env.CURRENCY || 'usd').toLowerCase(),
      turnaroundMinutes: int(env.TURNAROUND_MINUTES, 480),
      allowJuniors: bool(env.ALLOW_JUNIORS, true),
      repos: (env.GITHUB_REPOS || 'acme/api').split(',').map((s) => s.trim()).filter(Boolean),
      reviewers: parseReviewers(
        env.REVIEWERS || 'priya-dev:Priya Sharma:senior,arjun-codes:Arjun Mehta:senior,rahul-learns:Rahul Verma:junior',
      ),
    },
  };
}
