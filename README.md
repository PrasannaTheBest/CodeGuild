![CodeGuild: Code review billed per pull request, with automatic credits](docs/banner.svg)

[Study guide](docs/GUIDE.md) · [Study guide as PDF](docs/GUIDE.pdf)

<!-- end header -->

<div align="center">

**Code review, billed per pull request. Late reviews are credited back automatically.**

Senior engineers in India review startups' pull requests with an agreed turnaround.
Built on **Stripe Subscriptions, Billing Meters and Credit Notes**.

![Node 22](https://img.shields.io/badge/node-22.13%2B-339933?logo=node.js&logoColor=white)
![Stripe](https://img.shields.io/badge/Stripe-Billing-635BFF?logo=stripe&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Tests](https://img.shields.io/badge/tests-40%20passing-brightgreen)
![License](https://img.shields.io/badge/license-MIT-blue)

<img src="docs/screenshots/landing.png" alt="CodeGuild landing page" width="900" />

</div>

---

## The problem

Startups abroad hire senior engineers in India for code review, but pay **hourly** with **no promise on turnaround**.
Costs are unpredictable, PRs wait for days, and late work is billed the same as on-time work.

## The solution

| Hourly today | CodeGuild |
| --- | --- |
| Unknown cost until the work is done | A **fixed price per pull request** |
| No turnaround promise | An **agreed turnaround** on every review (e.g. 8 hours) |
| Late work billed in full | Late reviews **credited back automatically** |
| Timesheets to check | One monthly invoice, every PR itemized |

<img src="docs/screenshots/dashboard.png" alt="Client dashboard: billed $80, credited $40" width="900" />

*Real Stripe test-mode run: 2 reviews billed through a Billing Meter ($80). The late one was credited back with a Stripe Credit Note (−$40).*

---

## How Stripe is used

| Stripe product | What CodeGuild does with it |
| --- | --- |
| **Subscriptions** | Each client has a subscription to a metered price ($40 per PR), billed monthly with automatic payment and retries |
| **Billing Meters** | Each delivered review sends one meter event (`pr_reviewed`, value 1) with an idempotent identifier `repo#pr@<clock start>` |
| **Credit Notes** | On `invoice.finalized`, one credit note with a line per late review ("Late review: acme/api#412 (1h 05m over)") |
| Checkout | **Academy:** students pay the one-time course fee on a hosted Checkout page; `checkout.session.completed` unlocks the course |
| Test Clocks | The **⏩ End billing month** button jumps to the end of the period, so the full cycle can be shown live in a minute |
| Webhooks | `invoice.finalized`, `invoice.paid`, `checkout.session.completed`, … are signature-verified and de-duplicated |

## Features

- **GitHub App integration:** the PR opened → clock starts; the first review from a registered senior → clock stops.
- **Fair turnaround clock:** the `sla-paused` label pauses it while blocked on the author; draft PRs wait; closed PRs are never billed.
- **Automatic credits:** late reviews are billed, then credited on the same invoice period, capped so a credit never exceeds what was billed.
- **Reliable billing:** a meter-event outbox with retries, Stripe idempotency keys, de-duplication of webhook deliveries.
- **Sign-in with four entry points:** register as **super admin** (sees the combined client + senior + junior dashboards), or sign in as **client**, **senior dev** or **junior dev**. Passwords are hashed with scrypt; sessions are signed HttpOnly cookies. Every API route checks the role on the server.
- **Clients set the terms per project:** each project has its own price and its own submission deadline (minutes, hours or days).
- **First come, first served:** posted projects wait on an open board. The first senior to click **Accept** gets the project, and the deadline clock starts only then.
- **Billing at the client's price:** each review reports its price in cents to the Stripe Billing Meter (metered Price: $0.01 per unit), and a late review is credited at exactly the price it was billed.
- **Client dashboard:** read-only view of each PR's live countdown, billing and credits. The client opens and closes PRs but can't submit or staff reviews.
- **Reviewer dashboard:** the assigned senior submits the review, pauses the clock when blocked on the author, and sees earnings (late reviews earn nothing).
- **Learn & earn add-on:** the assigned senior adds a certified junior helper and chooses their share (minimum 20%, maximum 50%); clients can't.
- **CodeGuild Academy:** students pay once (Stripe Checkout), take six lessons, open real open-source pull requests reviewed by a senior mentor, have merges verified on GitHub, and pass a final assessment. Certification creates their junior reviewer account. Mentors are paid per review.
- **Demo mode:** buttons that send exactly the events GitHub would, so you can demo without a real repo.

---

## Quick start

### Live demo (recommended for judging)

Deploy to Render in about 20 minutes: **[docs/DEPLOY.md](docs/DEPLOY.md)**

1. Push this repo to GitHub, then on Render choose **New → Blueprint**. `render.yaml` configures everything.
2. Run `npm run stripe:setup -- --webhook-url https://<your-app>.onrender.com` once on your laptop.
3. Paste the printed `STRIPE_*` values into Render → Environment, then redeploy.
4. Open `/app`: **Simulate new PR**, then **Submit review**, then **⏩ End billing month**, and watch the credit note appear.

### Run locally

Full guide: **[docs/LOCAL-SETUP.md](docs/LOCAL-SETUP.md)**

```bash
npm install
```
```bash
cp .env.example .env
```
Add `STRIPE_SECRET_KEY=sk_test_...` to `.env`, then:
```bash
npm run stripe:setup
```
```bash
npm run build && npm start
```

Open http://localhost:3000. Locally, Stripe webhooks need `stripe listen --forward-to localhost:3000/webhooks/stripe`.

---

## Demo flow (3 minutes)

1. **Simulate new PR** twice on the client dashboard. A senior is assigned to each and a live countdown starts (`TURNAROUND_MINUTES=2` for demos).
2. Open **Reviewers**, sign in as the first PR's senior, and click **Submit review**: it's **on time**, and a meter event goes to Stripe.
3. Let the second go **overdue**, then submit it from its senior's dashboard: it's **late**.
4. Click **⏩ End billing month**. Stripe invoices 2 × $40 = $80 and charges the test card.
5. CodeGuild receives `invoice.finalized` and issues a **−$40 credit note** for the late PR, credited to the customer's balance.
6. **Reviewers** page: the on-time reviewer earned $34 (after the 15% platform fee), the late reviewer $0.

### Academy flow (2 minutes)

1. Open **Academy** and enrol with a name and GitHub username. With Stripe configured you pay $49 on Stripe Checkout
   (test card `4242 4242 4242 4242`); without it, demo mode enrols you for free.
2. In the student workspace, open each lesson and mark it complete.
3. On the task board, paste a pull request link for a task (for example `https://github.com/PrasannaTheBest/CodeGuild/pull/41`).
4. Open **Mentor desk**: request changes on one PR (the student sees the feedback and resubmits), approve the others,
   then **Check merge on GitHub** (or **Mark merged (demo)**).
5. After 3 merged PRs the student appears under **Ready for final assessment**. Click **Pass and certify**.
6. The student is now a junior reviewer: their senior can add them to a paid client review from the Reviewers page.

<p align="center">
<img src="docs/screenshots/academy.png" alt="CodeGuild Academy overview" width="900" />
</p>

---

## Tech stack

| Layer | Choice |
| --- | --- |
| Backend | Node.js 22, Express, `node:sqlite` (no native build step) |
| Payments | Stripe Node SDK: Billing Meters, Subscriptions, Credit Notes, Checkout, Test Clocks |
| Frontend | React 19, Vite, Tailwind CSS 4, Framer Motion |
| Integrations | GitHub App webhooks (HMAC-verified), GitHub REST API (academy merge checks) |
| Deploy | Render Blueprint (`render.yaml`) or Docker |
| CI | GitHub Actions: tests and build on every push |

## Project structure

```
codeguild/
├── server/
│   ├── src/
│   │   ├── index.js          # entry: server + background retry job
│   │   ├── app.js            # Express app: webhooks, API, static frontend
│   │   ├── config.js         # environment config
│   │   ├── db.js             # SQLite schema, seeding, demo reset
│   │   ├── sla.js            # turnaround rules
│   │   ├── reviews.js        # review lifecycle + payout split
│   │   ├── billing.js        # meter events + automatic credit notes
│   │   ├── github.js         # GitHub webhook verification + mapping
│   │   ├── academy.js        # academy: enrolment, lessons, mentored PRs, certification
│   │   ├── testClock.js      # Stripe test clock helpers
│   │   ├── stripeClient.js   # Stripe SDK factory
│   │   └── routes/           # api.js (dashboards + demo controls), academy.js
│   ├── scripts/
│   │   ├── setup-stripe.js   # creates meter, price, clock, customer, subscription, webhook
│   │   ├── advance-clock.js  # CLI version of "End billing month"
│   │   ├── e2e.js            # end-to-end check against a local Stripe mock
│   │   └── dev.js            # API + Vite dev servers together
│   └── test/                 # node:test suites (39 tests)
├── web/                      # React frontend (Vite)
│   └── src/pages/            # Landing, dashboards, Academy (overview, students, mentor desk), Roadmap
├── docs/                     # deploy, local setup, architecture, GitHub App, screenshots
├── .github/workflows/ci.yml  # CI
├── render.yaml               # Render Blueprint
├── Dockerfile                # for Railway / Fly.io / Cloud Run
└── .env.example              # every setting, documented
```

More detail: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**

## Testing

```bash
npm test
```

39 tests: turnaround rules and pauses, cancellations, duplicate webhooks, signature checks, meter-event retries,
credit-note rules (period matching, caps, open vs paid invoices, status races, idempotency), junior payout splits,
the demo and test-clock endpoints, and the academy (Checkout enrolment and webhook, lessons, PR review and
resubmission, GitHub merge verification, assessment, certified juniors joining client reviews).

End-to-end check (real server and real Stripe SDK against a local mock of the Stripe API; about 70 seconds):

```bash
node server/scripts/e2e.js
```

The full flow has also been verified against a real Stripe test account: meter usage, test-clock invoice
(paid), automatic credit note, and the customer balance credit.

## Configuration

All settings live in [`.env.example`](.env.example). The main ones:

| Variable | Default | Meaning |
| --- | --- | --- |
| `TURNAROUND_MINUTES` | `480` | Agreed turnaround (use `2` for demos) |
| `PRICE_PER_PR_CENTS` | `4000` | Price per reviewed PR |
| `CREDIT_SETTLEMENT` | `balance` | Paid invoices: credit the customer balance, or `refund` the card |
| `PLATFORM_FEE_PCT` | `15` | Platform share of each on-time review |
| `DEMO_MODE` | `true` | Show demo controls (refuses to start with a live key) |
| `ACADEMY_FEE_CENTS` | `4900` | Academy course fee (paid once via Stripe Checkout) |
| `ACADEMY_REQUIRED_MERGES` | `3` | Merged open-source PRs needed before the final assessment |
| `ACADEMY_MENTOR_REVIEW_CENTS` / `_ASSESSMENT_CENTS` | `500` / `1000` | Mentor pay per PR review / final assessment |
| `PUBLIC_URL` | Render's URL | Site address for Checkout return links |
| `STRIPE_*` | | Filled in by `npm run stripe:setup` |

## Roadmap: platform add-ons

| # | Add-on | Status |
| --- | --- | --- |
| 1 | Senior + junior review teams with a payout split | ✅ In the demo |
| 2 | Bug-fix tasks with a 30–40% held deposit | 🎨 Designed |
| 3 | Disputes, neutral moderators and fault flags | 🎨 Designed |
| 4 | Open-source academy: pay, learn, contribute, get certified, then earn | ✅ In the demo (`/academy`) |

See them in the app at `/roadmap`, or in [docs/screenshots/add-ons.png](docs/screenshots/add-ons.png).

## Production notes

- Use PostgreSQL for multiple instances. The schema is plain SQL.
- Add authentication for the dashboards.
- Set `DEMO_MODE=false` and use live keys only after review.
- Paying reviewers in India needs a payout provider. Check Stripe Connect availability for India.

## License

[MIT](LICENSE)
