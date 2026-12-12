# Connect a real GitHub repository


1. GitHub → Settings → Developer settings → **GitHub Apps → New GitHub App**.
2. Webhook URL: `https://<your-public-url>/webhooks/github` (use a tunnel such as `smee.io` or `ngrok` locally).
3. Webhook secret: same value as `GITHUB_WEBHOOK_SECRET`.
4. Repository permissions: **Pull requests: Read-only** (Metadata: Read-only is automatic).
5. Subscribe to events: **Pull request**, **Pull request review**.
6. Install the app on your repo, set `GITHUB_REPOS=owner/repo` and `REVIEWERS` to real GitHub logins, and restart.

---

