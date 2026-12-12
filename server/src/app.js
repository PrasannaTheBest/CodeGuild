import express from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './config.js';
import { isProcessed, markProcessed } from './db.js';
import { createReviewService, ReviewError } from './reviews.js';
import { createBilling } from './billing.js';
import { handleGithubEvent, verifyGithubSignature } from './github.js';
import { createApiRouter } from './routes/api.js';
import { AuthError, createAuth } from './auth.js';
import { createAcademy } from './academy.js';
import { createAcademyRouter } from './routes/academy.js';

/**
 * Build the Express app. Dependencies are injected so tests can use an
 * in-memory database, a fake Stripe client and a controllable clock.
 */
export function createApp({ db, stripe, config, now = Date.now, log = console, staticDir, fetchImpl }) {
  const reviews = createReviewService({ db, now, config });
  const academy = createAcademy({ db, stripe, config, now, log, fetchImpl });
  const billing = createBilling({
    db, stripe, now, config, log,
    eventHandlers: {
      'checkout.session.completed': (session) => academy.applyCheckoutSession(session),
      'checkout.session.async_payment_succeeded': (session) => academy.applyCheckoutSession(session),
    },
  });
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind Render/Railway/Fly load balancers
  const auth = createAuth({ db, config, now });
  auth.seedDemoUsers(config.demoPassword);

  // ---- GitHub webhooks (raw body needed for signature verification) ----
  app.post('/webhooks/github', express.raw({ type: '*/*', limit: '5mb' }), async (req, res) => {
    const secret = config.github.webhookSecret;
    if (!secret) return res.status(500).json({ error: 'GITHUB_WEBHOOK_SECRET is not configured' });
    if (!verifyGithubSignature(secret, req.body, req.get('x-hub-signature-256'))) {
      return res.status(401).json({ error: 'Invalid signature' });
    }
    const deliveryId = req.get('x-github-delivery');
    if (deliveryId && isProcessed(db, 'github', deliveryId)) return res.json({ duplicate: true });

    let payload;
    try {
      payload = JSON.parse(req.body.toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'Invalid JSON' });
    }
    try {
      const result = handleGithubEvent(req.get('x-github-event'), payload, { reviews, config, now });
      if (deliveryId) markProcessed(db, 'github', deliveryId, now());
      // Report usage right away; failures stay queued and are retried by the background job.
      if (result?.review && result.review.meter_status === 'pending') await billing.flushMeterEvents();
      res.json(result);
    } catch (err) {
      log.error?.('[github] webhook failed', err);
      res.status(500).json({ error: 'Webhook processing failed' });
    }
  });

  // ---- Stripe webhooks ----
  app.post('/webhooks/stripe', express.raw({ type: '*/*', limit: '5mb' }), async (req, res) => {
    const secret = config.stripe.webhookSecret;
    if (!secret) return res.status(500).json({ error: 'STRIPE_WEBHOOK_SECRET is not configured' });
    let event;
    try {
      event = stripe.webhooks.constructEvent(req.body, req.get('stripe-signature'), secret);
    } catch (err) {
      return res.status(400).json({ error: `Invalid signature: ${err.message}` });
    }
    try {
      const result = await billing.handleStripeEvent(event);
      res.json({ received: true, result });
    } catch (err) {
      log.error?.(`[stripe] ${event.type} ${event.id} failed`, err);
      res.status(500).json({ error: 'Webhook processing failed' });
    }
  });

  // ---- JSON API ----
  app.use('/api/academy', createAcademyRouter({ academy, config }));
  // Accounts: super admin registration and client/senior/junior sign-in.
  app.use('/api', auth.attach);
  app.use('/api/auth', auth.router);
  app.use('/api', createApiRouter({ db, reviews, billing, config, stripe, now }));

  // ---- Frontend (built by Vite) ----
  const dist = staticDir ?? path.join(ROOT_DIR, 'web', 'dist');
  if (existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api|webhooks).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // ---- Errors ----
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof ReviewError || err instanceof AuthError) return res.status(err.status).json({ error: err.message });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    log.error?.('[api] unexpected error', err);
    res.status(500).json({ error: 'Internal error' });
  });

  return { app, reviews, billing, academy, auth };
}
