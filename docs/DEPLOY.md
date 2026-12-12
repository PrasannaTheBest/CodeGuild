# Deploy CodeGuild (live URL)


Allow about 20 minutes. Stripe stays in **test mode**, so nobody can be charged real money.

## Step 1. Put the code on GitHub

Create a new GitHub repository (it can be private), for example `codeguild`. Then either:

- **Without git:** on the repo page, click **Add file → Upload files** and drag in everything from the `codeguild` folder **except** `node_modules`, `data` and `.env`. Then commit.
- **With git:** in the `codeguild` folder:
  ```bash
  git init && git add . && git commit -m "CodeGuild"
  ```
  ```bash
  git branch -M main && git remote add origin https://github.com/<you>/codeguild.git && git push -u origin main
  ```

`.env` is in `.gitignore`, so your Stripe key is never uploaded.

## Step 2. Deploy on Render

1. Sign up at https://render.com with your GitHub account. The free plan needs no card.
2. Click **New → Blueprint**, pick your `codeguild` repo, then **Apply**. Render reads `render.yaml`.
3. When it asks for the `STRIPE_*` values, leave them empty for now (if Render insists on a value, type `placeholder`) and continue.
4. Wait for the deploy to finish (about 2–4 minutes). Copy your URL, for example `https://codeguild-xxxx.onrender.com`.
5. Open it. The site works, and the dashboard badge says "Stripe not configured" until step 4.

## Step 3. Set up Stripe for the live URL (run once on your laptop)

You need Node.js 22.13+ on your laptop. In the project folder:

```bash
npm install
```
```bash
cp .env.example .env
```

Put your **test** secret key in `.env` (`STRIPE_SECRET_KEY=sk_test_...`, from Stripe Dashboard → Test mode → Developers → API keys). Then run setup with your Render URL:

```bash
npm run stripe:setup -- --webhook-url https://codeguild-xxxx.onrender.com
```

This creates the Billing Meter, the $40-per-PR metered Price, a Test Clock, the customer and Subscription, **and the Stripe webhook pointing at your live site**. At the end it prints a block of `STRIPE_...=` lines.

## Step 4. Give the live site its Stripe settings

On Render, open your service → **Environment** → add each printed line as a variable:

| Key | Value |
| --- | --- |
| `STRIPE_SECRET_KEY` | your `sk_test_...` key |
| `STRIPE_WEBHOOK_SECRET` | the `whsec_...` that setup printed |
| `STRIPE_PRICE_ID`, `STRIPE_CUSTOMER_ID`, `STRIPE_SUBSCRIPTION_ID`, `STRIPE_TEST_CLOCK_ID` | as printed |

Click **Save, rebuild, and deploy**. Once it's live, the dashboard badge says **Stripe connected (test mode)**, and an **⏩ End billing month** button appears.

## Step 5. Test the full flow on the live site

1. Open `https://<your-app>.onrender.com/app`.
2. Click **+ Simulate new PR** twice.
3. Click **Submit review** on the first one at once: **On time**.
4. Wait 2 minutes until the second turns **Overdue**, then click **Submit review**: **Late by …**.
5. Click **⏩ End billing month**. Stripe's test clock jumps to the end of the month, Stripe creates and finalizes the invoice (2 × $40), and sends `invoice.finalized` to your live site.
6. Within about a minute, the dashboard shows **Invoice $80.00**, **Credit notes −$40.00**, **You pay $40.00**.
7. In the Stripe Dashboard (test mode), open **Customers → Acme Labs**: the $80 invoice, the −$40 credit note ("Late review: …"), and $40 credit on the customer balance. **Developers → Webhooks** shows the successful deliveries.

To run it again, simulate more PRs and click **End billing month** again (each click closes the next month).

## Step 6. Test the Academy on the live site

1. Open `https://<your-app>.onrender.com/academy`, fill in a name and GitHub username, and click **Pay $49.00 and enrol**.
2. Stripe Checkout opens. Pay with card `4242 4242 4242 4242`, any future date, any CVC, and any billing address.
3. You return to the student workspace, now unlocked. Stripe also sends `checkout.session.completed` to the site.
   (The webhook endpoint must include the Checkout events: `npm run stripe:setup -- --webhook-url …` adds them.
   If you created the endpoint before the Academy existed, run it again and update `STRIPE_WEBHOOK_SECRET`.)
4. Complete the lessons, submit PR links, then use **Mentor desk** to review, verify merges and certify.
5. In Stripe (test mode), **Payments** shows the $49 course payment.

## Reset the live demo

To clear old PRs, invoices and credit notes from the dashboard (Stripe objects are kept):

```bash
curl -X POST https://<your-app>.onrender.com/api/demo/reset
```

To clear academy students (the task board is kept):

```bash
curl -X POST https://<your-app>.onrender.com/api/academy/demo/reset
```

For a completely fresh Stripe customer, run `npm run stripe:setup -- --new-customer --webhook-url https://<your-app>.onrender.com` and update the printed values on Render.

## Things to know about Render's free plan

- The app **sleeps after 15 minutes** without visits. The first visit after that takes about 30–60 seconds to wake it, so open the site a minute before judging.
- On the free plan, **dashboard data resets** when the app restarts or sleeps. Stripe's records are kept.
- For a stable demo, switch the service to **Starter** and enable the disk in `render.yaml` (set `DATABASE_FILE=/var/data/codeguild.db`).

## Other hosts

The included `Dockerfile` works on Railway, Fly.io or Google Cloud Run. Set the same environment variables, mount a volume at `/data` to keep the database, and point the Stripe webhook at `https://<host>/webhooks/stripe` (the `--webhook-url` flag does this).

**Before sharing publicly:** the demo dashboards have no login, and anyone with the link can press the demo buttons. That's fine for judging, but don't use real customer data.

