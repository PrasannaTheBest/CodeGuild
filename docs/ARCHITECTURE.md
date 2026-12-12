# Architecture

## Overview

```
┌──────────────┐  pull_request,        ┌─────────────────────────────────────────────┐
│    GitHub    │  pull_request_review  │                CodeGuild server              │
│ (client repo)│ ────────────────────▶ │                                             │
└──────────────┘   signed webhook      │  github.js   verify HMAC, map event          │
                                       │      │                                      │
                                       │      ▼                                      │
                                       │  reviews.js  open / pause / resume /        │
                                       │              cancel / submit (SQLite tx)    │
                                       │      │  classify with sla.js                │
                                       │      ▼                                      │
                                       │  billing.js  outbox → Stripe meter event    │──┐
                                       │              invoice.finalized → credit note│◀─┼─┐
                                       │      │                                      │  │ │
                                       │      ▼                                      │  │ │
                                       │  routes/api.js  dashboards + demo controls  │  │ │
                                       │  web/dist       React frontend              │  │ │
                                       └─────────────────────────────────────────────┘  │ │
                                                                                         │ │
                     ┌─────────────────────────── Stripe (test mode) ─────────────────┐ │ │
                     │ Billing Meter "pr_reviewed" ◀── meter events ──────────────────┼─┘ │
                     │ Subscription (metered price, $40/PR)                           │   │
                     │ Invoice (monthly) ── invoice.finalized webhook ────────────────┼───┘
                     │ Credit Note (one line per late review) ◀── creditNotes.create  │
                     └────────────────────────────────────────────────────────────────┘
```

## Review lifecycle

```
            opened / ready_for_review                  first review by a senior
  (none) ─────────────────────────────▶ pending ───────────────────────────────▶ on_time | late
                                         │   ▲                                         │
                       label sla-paused  │   │ label removed                           ▼
                                         ▼   │                             meter event (outbox)
                                       paused                                         │
                                         │                                            ▼
                         closed unreviewed│                     invoice.finalized: late → credited
                                         ▼
                                     cancelled ── reopened ──▶ pending (fresh clock)
```

Rules (`server/src/sla.js`):

- `deadline = opened_at + turnaround + total paused time`
- Submitted at or before the deadline is **on time**; after it is **late** (`late_by_ms` stored)
- The turnaround is snapshotted when the clock starts, so contract changes don't rewrite history

## Billing

**Usage, via Billing Meters.** When a review is classified, the same SQLite transaction sets
`meter_status = 'pending'` and `meter_identifier = repo#pr@<clock start, base 36>`. `flushMeterEvents()` sends:

```js
stripe.billing.meterEvents.create({
  event_name: 'pr_reviewed',
  identifier: 'acme/api#412@mfx3k2a9', // Stripe drops duplicates; unique per review
  timestamp,                           // test-clock time when a test clock is used
  payload: { stripe_customer_id, value: '1' },
});
```

Failures are marked `failed` and retried by the background job every 15 seconds.

**Credits, via Credit Notes.** On `invoice.finalized`:

1. Find the invoice lines for the CodeGuild price and their usage period.
2. Select late, not-yet-credited reviews metered inside that period. The count is capped by the billed quantity and the invoice total.
3. Read the invoice's **current** status, because Stripe usually charges right after finalizing.
4. Create one credit note with a `custom_line_item` per late review. For a paid invoice, add `credit_amount`, or `refund_amount` when `CREDIT_SETTLEMENT=refund`.
5. Use the idempotency key `sla-credit-<invoice>-<status>`, and retry once if the status changed mid-request.
6. Record the credit note and mark the reviews credited.

**Payouts (ledger only).** On-time review: `price × (1 − platform fee)`, split senior/junior if a
junior helper was added (minimum junior share 20%). Late review: nothing.

## Academy (`server/src/academy.js`)

```
enrol ──► Stripe Checkout (one-time fee) ──► checkout.session.completed ──► enrolled
                                     └─(student returns)─► confirm-payment retrieves the session
enrolled ──► 6 lessons + task board
student PR link ──► mentor review ──► changes requested ⇄ resubmitted
                                 └─► approved ──► merged (GitHub API: merged + opened by the student)
all lessons + N merged PRs ──► final assessment by a senior ──► certified
certified ──► junior reviewer account ──► a senior can add them to a paid client review
```

- Payment: one Checkout Session per enrolment attempt, with `billing_address_collection: required` (needed for
  international payments to accounts in India). The webhook and the return page both mark the student paid;
  either is enough and the update is idempotent.
- Merge check: `GET /repos/{owner}/{repo}/pulls/{n}` on the public GitHub API; the PR must be merged and opened by
  the student's GitHub login. `GITHUB_TOKEN` (optional) raises the rate limit. Manual "mark merged" exists only
  in demo mode.
- Mentors: any active senior. Each PR review and each final assessment records a mentor earning.
- Certification reuses the existing junior role, so junior payout rules (20–50% share, nothing on late reviews,
  only the senior's review stops the clock) apply unchanged.

## Data model (SQLite, `server/src/db.js`)

| Table | Purpose |
| --- | --- |
| `clients` | contract: price per PR, turnaround, Stripe customer and subscription, junior opt-in |
| `repos` | GitHub repo → client |
| `reviewers` | GitHub login, level (senior / junior) |
| `reviews` | one row per PR: clock, status, meter outbox, credit note link, junior split |
| `credit_notes`, `invoices` | mirror of Stripe objects for the dashboard |
| `students` | academy enrolment: GitHub login, payment (Checkout session), mentor, certification |
| `lesson_progress` | completed lessons per student |
| `academy_tasks` | task board of open-source issues |
| `contributions` | student pull requests: mentor review, feedback, merge (verified on GitHub or by a mentor in demo mode) |
| `mentor_earnings` | mentor pay per PR review and final assessment |
| `processed_events` | de-duplication of GitHub deliveries and Stripe events |

## Security

- GitHub webhooks: HMAC-SHA256 (`X-Hub-Signature-256`) with a constant-time compare.
- Stripe webhooks: `stripe.webhooks.constructEvent` with the endpoint's signing secret.
- Secrets come only from environment variables. `.env` is git-ignored.
- The server refuses to start with `DEMO_MODE=true` and a live Stripe key.
- The demo dashboards have no authentication. Add it before using real client data.
