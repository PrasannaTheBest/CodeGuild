# Run CodeGuild locally


Allow about 20 minutes the first time. Everything runs in Stripe **test mode**, so no real money moves.

## Part A: install the tools (one time)

**Step 1. Install Node.js 22.13 or newer.** Download the LTS version from https://nodejs.org and check it:

```bash
node -v
```

It must print `v22.13.0` or higher.

**Step 2. Install the Stripe CLI.** It forwards Stripe events to your laptop.

- macOS: `brew install stripe/stripe-cli/stripe`
- Windows: `scoop install stripe`, or download it from https://docs.stripe.com/stripe-cli
- Linux: see https://docs.stripe.com/stripe-cli

**Step 3. Log the CLI in to your Stripe account** (it opens a browser to confirm):

```bash
stripe login
```

## Part B: set up the project

**Step 4. Unzip the project, open a terminal in the `codeguild` folder, and install dependencies:**

```bash
npm install
```

**Step 5. Create your settings file:**

```bash
cp .env.example .env
```

On Windows PowerShell use `copy .env.example .env`.

**Step 6. Add your Stripe test key.** In the Stripe Dashboard, turn on **Test mode** (top right), go to **Developers → API keys**, and copy the **Secret key** (`sk_test_...`). Open `.env` in a text editor and set:

```
STRIPE_SECRET_KEY=sk_test_...your key...
```

Keep this key private: never commit it or paste it into a chat.

**Step 7. For a quick demo, shorten the turnaround** in `.env`, so you can make a review late in 2 minutes instead of 8 hours:

```
TURNAROUND_MINUTES=2
```

**Step 8. Run the automated tests** (optional, about 1 second):

```bash
npm test
```

You should see `pass 28`, `fail 0`.

## Part C: set up Stripe (one command)

**Step 9. Create everything in Stripe:**

```bash
npm run stripe:setup
```

This creates, in test mode:

- a **Billing Meter** named `pr_reviewed`
- a **Product** "Code review (per pull request)" with a **metered Price** of $40 per PR per month
- a **Test Clock** so you can fast-forward time
- a **Customer** "Acme Labs" with Stripe's test Visa card
- a **Subscription** for that customer

It writes all the ids into `.env`. Check them in the Stripe Dashboard: **Billing → Meters**, **Product catalog**, **Customers**, **Billing → Subscriptions**.

## Part D: start everything

You need **two terminals** open in the project folder.

**Step 10. Terminal 1: forward Stripe webhooks** (leave it running):

```bash
stripe listen --forward-to localhost:3000/webhooks/stripe
```

It prints `Your webhook signing secret is whsec_...`. Copy that value into `.env`:

```
STRIPE_WEBHOOK_SECRET=whsec_...
```

**Step 11. Terminal 2: build the website and start the server:**

```bash
npm run build
```

```bash
npm start
```

You should see `CodeGuild running on http://localhost:3000`.

**Step 12. Open http://localhost:3000.** Click **Open demo**. The badge should say **Stripe connected (test mode)**.

## Part E: test the whole flow on Stripe

**Step 13. Simulate two pull requests.** Click **+ Simulate new PR** twice. Each one gets a reviewer and a live 2-minute countdown.

**Step 14. Review the first PR on time.** Click **Submit review** on it straight away. It turns green, **On time**, and Stripe receives a meter event. Check it in the Stripe Dashboard: **Billing → Meters → pr_reviewed**, where usage appears after a short delay.

**Step 15. Let the second PR go late.** Wait until it turns red, **Overdue**, then click **Submit review**. It shows **Late by …** and the dashboard shows "credit on next invoice".

**Step 16. Optional: try the other controls** on a new PR: **Pause** (the clock stops), **Close PR** (never billed), **+ Junior** (adds a junior helper with a pay split; see the **Reviewers** page).

**Step 17. Fast-forward Stripe to the end of the month.** In a **third terminal**:

```bash
npm run stripe:advance
```

This moves the test clock past the billing period. Stripe creates the monthly invoice (2 reviews × $40 = $80) and finalizes it about an hour later in clock time, which the script already covers.

**Step 18. Watch the automatic credit note.** Terminal 2 prints `[billing] credit note cn_... for 1 late review(s)`. Refresh the dashboard:

- **Credit notes:** −$40.00 for the late PR
- **Invoices:** the $80.00 invoice
- **You pay:** $40.00

**Step 19. Confirm in Stripe.** In the Stripe Dashboard, go to **Customers → Acme Labs**:

- **Invoice:** $80.00 (2 reviews × $40), paid with the test card. Stripe charges right after finalizing.
- **Credit note:** −$40.00 with the line "Late review: …#… (… over)".
- **Customer balance:** a $40.00 credit, taken off the next invoice automatically.
  Prefer money back on the card? Set `CREDIT_SETTLEMENT=refund` in `.env`, and the credit note refunds $40 instead.

**Step 20. Check reviewer pay.** Open **Reviewers**. The on-time reviewer earned $34 ($40 minus the 15% platform fee). The late reviewer earned $0.

## Run the demo again

To start a fresh month with a new customer and a new test clock:

```bash
npm run stripe:setup -- --new-customer
```

Then stop the server (Ctrl+C), delete the `data` folder, and run `npm start` again.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Badge says "Stripe not configured" | `STRIPE_SECRET_KEY` or `STRIPE_CUSTOMER_ID` is missing in `.env`. Run step 9, delete the `data` folder, and restart. |
| No credit note after step 17 | Make sure terminal 1 (`stripe listen`) is running and `STRIPE_WEBHOOK_SECRET` matches what it printed, then restart the server. You can also check **Developers → Events** in Stripe for `invoice.finalized`. |
| `usage failed` under a charge | The server couldn't reach Stripe. It retries automatically every 15 seconds. |
| Changed `.env` but nothing changed | The client is created from `.env` on first start. Delete the `data` folder and restart. |
| `node:sqlite` error | Your Node.js is too old. Install 22.13 or newer (step 1). |
| Port 3000 busy | Set `PORT=3001` in `.env`, and use `--forward-to localhost:3001/webhooks/stripe` in step 10. |

## Frontend development

`npm run dev` runs the server and the Vite dev server together. Open http://localhost:5173 for live reload.

