import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS clients (
  id                     INTEGER PRIMARY KEY,
  name                   TEXT    NOT NULL,
  stripe_customer_id     TEXT    UNIQUE,
  stripe_subscription_id TEXT,
  price_per_pr_cents     INTEGER NOT NULL,
  currency               TEXT    NOT NULL DEFAULT 'usd',
  turnaround_minutes     INTEGER NOT NULL,
  allow_juniors          INTEGER NOT NULL DEFAULT 0,
  created_at             INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS repos (
  full_name TEXT PRIMARY KEY COLLATE NOCASE,
  client_id INTEGER NOT NULL REFERENCES clients(id)
);

CREATE TABLE IF NOT EXISTS reviewers (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  github_login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  level        TEXT NOT NULL CHECK (level IN ('senior', 'junior')),
  active       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS reviews (
  id               INTEGER PRIMARY KEY,
  client_id        INTEGER NOT NULL REFERENCES clients(id),
  repo             TEXT    NOT NULL COLLATE NOCASE,
  pr_number        INTEGER NOT NULL,
  pr_title         TEXT,
  pr_url           TEXT,
  author           TEXT,
  opened_at        INTEGER NOT NULL,           -- ms epoch: clock start
  turnaround_ms    INTEGER NOT NULL,           -- contract snapshot at clock start
  paused_ms        INTEGER NOT NULL DEFAULT 0, -- total completed pause time
  paused_since     INTEGER,                    -- set while paused
  reviewer_id      INTEGER REFERENCES reviewers(id),
  junior_id        INTEGER REFERENCES reviewers(id),
  junior_share_pct INTEGER,
  submitted_at     INTEGER,
  review_state     TEXT,
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'on_time', 'late', 'cancelled')),
  late_by_ms       INTEGER,
  price_cents      INTEGER NOT NULL,
  meter_status     TEXT NOT NULL DEFAULT 'none'
                   CHECK (meter_status IN ('none', 'pending', 'sent', 'failed')),
  meter_identifier TEXT UNIQUE,
  metered_at       INTEGER,                    -- ms epoch of the usage timestamp sent to Stripe
  meter_error      TEXT,
  credit_note_id   TEXT,
  invoice_id       TEXT,
  credited_at      INTEGER,
  UNIQUE (repo, pr_number)
);
CREATE INDEX IF NOT EXISTS reviews_status ON reviews (status, meter_status);
CREATE INDEX IF NOT EXISTS reviews_client ON reviews (client_id, status);

CREATE TABLE IF NOT EXISTS credit_notes (
  id           TEXT PRIMARY KEY,
  client_id    INTEGER NOT NULL REFERENCES clients(id),
  invoice_id   TEXT    NOT NULL UNIQUE,
  amount_cents INTEGER NOT NULL,
  review_count INTEGER NOT NULL,
  pdf_url      TEXT,
  created_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invoices (
  id                 TEXT PRIMARY KEY,
  client_id          INTEGER NOT NULL REFERENCES clients(id),
  number             TEXT,
  status             TEXT,
  total_cents        INTEGER,
  amount_due_cents   INTEGER,
  currency           TEXT,
  period_start       INTEGER,
  period_end         INTEGER,
  hosted_invoice_url TEXT,
  updated_at         INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS processed_events (
  source       TEXT NOT NULL,
  event_id     TEXT NOT NULL,
  processed_at INTEGER NOT NULL,
  PRIMARY KEY (source, event_id)
);
`;

export function openDb(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

/** Run fn inside an IMMEDIATE transaction; rolls back on throw. */
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Returns true the first time (source, id) is seen, false for duplicates. */
export function markProcessed(db, source, eventId, now) {
  const res = db
    .prepare('INSERT OR IGNORE INTO processed_events (source, event_id, processed_at) VALUES (?, ?, ?)')
    .run(source, eventId, now);
  return res.changes === 1;
}

export function isProcessed(db, source, eventId) {
  return !!db.prepare('SELECT 1 FROM processed_events WHERE source = ? AND event_id = ?').get(source, eventId);
}

/** Create the first client, repos and reviewers if the database is empty. */
export function seedIfEmpty(db, seed, now) {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM clients').get();
  if (n > 0) return false;
  tx(db, () => {
    const { lastInsertRowid: clientId } = db
      .prepare(
        `INSERT INTO clients (name, stripe_customer_id, stripe_subscription_id, price_per_pr_cents, currency,
                              turnaround_minutes, allow_juniors, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        seed.clientName,
        seed.stripeCustomerId || null,
        seed.stripeSubscriptionId || null,
        seed.pricePerPrCents,
        seed.currency,
        seed.turnaroundMinutes,
        seed.allowJuniors ? 1 : 0,
        now,
      );
    const addRepo = db.prepare('INSERT OR IGNORE INTO repos (full_name, client_id) VALUES (?, ?)');
    for (const repo of seed.repos) addRepo.run(repo, clientId);
    const addReviewer = db.prepare('INSERT OR IGNORE INTO reviewers (name, github_login, level) VALUES (?, ?, ?)');
    for (const r of seed.reviewers) addReviewer.run(r.name, r.login, r.level);
  });
  return true;
}

/**
 * Keep the first client in step with the environment on every start, so a
 * deployed app picks up new Stripe ids or contract terms without a DB reset.
 */
export function syncSeedClient(db, seed) {
  const client = db.prepare('SELECT * FROM clients ORDER BY id LIMIT 1').get();
  if (!client) return false;
  tx(db, () => {
    db.prepare(`UPDATE clients SET name = ?, stripe_customer_id = ?, stripe_subscription_id = ?, price_per_pr_cents = ?,
                currency = ?, turnaround_minutes = ?, allow_juniors = ? WHERE id = ?`).run(
      seed.clientName,
      seed.stripeCustomerId || client.stripe_customer_id,
      seed.stripeSubscriptionId || client.stripe_subscription_id,
      seed.pricePerPrCents,
      seed.currency,
      seed.turnaroundMinutes,
      seed.allowJuniors ? 1 : 0,
      client.id,
    );
    const addRepo = db.prepare('INSERT OR IGNORE INTO repos (full_name, client_id) VALUES (?, ?)');
    for (const repo of seed.repos) addRepo.run(repo, client.id);
    const addReviewer = db.prepare('INSERT OR IGNORE INTO reviewers (name, github_login, level) VALUES (?, ?, ?)');
    for (const r of seed.reviewers) addReviewer.run(r.name, r.login, r.level);
  });
  return true;
}

/** Demo reset: remove all review, invoice and credit-note history (keeps client and reviewers). */
export function resetHistory(db) {
  tx(db, () => {
    db.exec('DELETE FROM reviews; DELETE FROM credit_notes; DELETE FROM invoices; DELETE FROM processed_events;');
  });
}
