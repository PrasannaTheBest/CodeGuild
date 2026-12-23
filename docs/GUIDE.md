# CodeGuild: study guide

For revising the project before an interview. A [PDF version](GUIDE.pdf) is next to this file.

## In one minute

Startups pay hourly for code review with no promise on speed. CodeGuild charges a fixed price per pull request and gives money back when a review is late.

**Built with:** Node.js 22, Express, SQLite, Stripe Billing, React 19, Vite, Tailwind CSS, GitHub Apps, Docker

## How it flows

```mermaid
flowchart LR
    N0["<b>GitHub</b><br/>a pull request opens"]
    N1["<b>Webhook</b><br/>signature checked, clock starts"]
    N2["<b>reviews.js</b><br/>pause, resume, submit"]
    N3["<b>sla.js</b><br/>on time or late?"]
    N4["<b>Stripe Meter</b><br/>one usage event per review"]
    N5["<b>Invoice</b><br/>monthly, automatic"]
    N6["<b>Credit note</b><br/>late reviews refunded"]
    N0 --> N1 --> N2 --> N3 --> N4 --> N5 --> N6
```

## The parts and how they connect

| Part | What it is |
|---|---|
| Frontend | React dashboards for clients, seniors and juniors, plus the Academy. |
| Backend | Express: webhooks, JSON API, role checks and a background retry job. |
| Data | SQLite through node:sqlite. Reviews and pending billing events are saved in one transaction. |
| Connection | GitHub and Stripe call the server with signed webhooks. React calls /api. |

## Read the code in this order

1. `server/src/sla.js`: the turnaround rules
2. `server/src/billing.js`: outbox, meter events and credit notes
3. `server/src/github.js`: checking a webhook signature
4. `docs/ARCHITECTURE.md`: the full picture

## Basics to know

| Term | Meaning |
|---|---|
| **Webhook** | Another service calls your server when something happens. |
| **HMAC signature** | Proof that a webhook really came from GitHub or Stripe. |
| **Idempotency** | Doing the same request twice has the effect of doing it once. |
| **Outbox pattern** | Save the message in the same transaction as the data, then send it with retries. |
| **SLA** | A promised service level, here the review time. |
| **Credit note** | A document that lowers an invoice after it is issued. |

## Interview questions

**What if Stripe is down when a review finishes?**

The event is saved first and sent later by a retry job. Its fixed identifier means a retry cannot bill twice.

**What if GitHub sends the same webhook twice?**

Delivery IDs are stored, so the second one is ignored.

**What was hardest?**

Crediting late work correctly: the credit must match the invoice period and never exceed what was billed.

## Where this is used

Usage-based billing is common in cloud and AI products, and the hard part is always correctness.

## What to improve next

- **PostgreSQL:** Needed before running more than one server.
- **Payouts:** Pay reviewers through a provider that supports India.
- **Monitoring:** Alert when billing events stay unsent.

## What to learn

- [ ] Stripe Billing
- [ ] Webhooks
- [ ] Idempotency
- [ ] SQL transactions
- [ ] React Router
