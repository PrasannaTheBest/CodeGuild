import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AppNav, Button, Card, ErrorBanner, Loading, StatCard, StatusPill } from '../components/ui.jsx';
import { api, money, timeAgo, turnaroundLabel, usePolling, useNow } from '../lib.js';

function JuniorPicker({ review, juniors, onDone }) {
  const [open, setOpen] = useState(false);
  const [juniorId, setJuniorId] = useState(juniors[0]?.id ?? '');
  const [share, setShare] = useState(30);
  const [error, setError] = useState(null);
  if (!juniors.length) return null;
  if (!open) return <Button variant="subtle" onClick={() => setOpen(true)}>+ Junior</Button>;
  const save = async () => {
    try {
      await api(`/reviews/${review.id}/junior`, { method: 'POST', body: { juniorId: Number(juniorId), sharePct: Number(share) } });
      setOpen(false);
      onDone();
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-paper p-2 text-xs">
      <label className="sr-only" htmlFor={`jr-${review.id}`}>Junior</label>
      <select id={`jr-${review.id}`} value={juniorId} onChange={(e) => setJuniorId(e.target.value)} className="rounded-lg border border-ink/15 bg-white px-2 py-1">
        {juniors.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
      </select>
      <label className="flex items-center gap-1">
        share
        <input type="number" min={20} max={50} value={share} onChange={(e) => setShare(e.target.value)}
          className="w-14 rounded-lg border border-ink/15 bg-white px-2 py-1 tabular" />%
      </label>
      <Button variant="primary" className="!px-2.5 !py-1 text-xs" onClick={save}>Add</Button>
      <Button variant="subtle" className="!px-2 !py-1 text-xs" onClick={() => setOpen(false)}>Cancel</Button>
      {error && <span className="w-full text-coral-dark">{error}</span>}
    </div>
  );
}

function ReviewRow({ review, now, demo, juniors, allowJuniors, currency, act, reload }) {
  const delivered = review.status === 'on_time' || review.status === 'late';
  return (
    <motion.tr layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="border-t border-ink/5 align-top">
      <td className="px-4 py-3 sm:px-5">
        <div className="font-medium">{review.pr_title || `PR #${review.pr_number}`}</div>
        <div className="mt-0.5 font-mono text-xs text-ink/50">
          {review.pr_url ? <a href={review.pr_url} target="_blank" rel="noreferrer" className="hover:underline">{review.repo}#{review.pr_number}</a> : `${review.repo}#${review.pr_number}`}
          <span className="font-sans"> · opened {timeAgo(review.opened_at, now)}</span>
        </div>
      </td>
      <td className="px-4 py-3">
        <div className="text-sm">{review.reviewer?.name ?? <span className="text-ink/40">Unassigned</span>}</div>
        {review.junior && <div className="mt-0.5 text-xs text-ink/55">+ {review.junior.name} ({review.junior.share_pct}%)</div>}
      </td>
      <td className="px-4 py-3"><StatusPill review={review} now={now} /></td>
      <td className="px-4 py-3 text-right tabular">
        {review.status === 'cancelled' || review.status === 'pending' ? (
          <span className="text-ink/40">{review.status === 'pending' ? money(review.price_cents, currency) : 'n/a'}</span>
        ) : review.status === 'late' ? (
          <div>
            <span className="text-ink/40 line-through">{money(review.price_cents, currency)}</span>
            <div className="text-xs font-semibold text-coral-dark">{review.credit_note_id ? 'credited' : 'credit on invoice'}</div>
          </div>
        ) : (
          <span className="font-semibold">{money(review.price_cents, currency)}</span>
        )}
        {delivered && review.meter_status !== 'sent' && (
          <div className="text-[11px] text-amber-700" title={review.meter_error || ''}>usage {review.meter_status}</div>
        )}
      </td>
      {demo && (
        <td className="px-4 py-3">
          {review.status === 'pending' && (
            <div className="flex flex-wrap justify-end gap-1">
              <Button variant="lime" className="!px-3 !py-1.5 text-xs" onClick={() => act('/demo/submit-review', { reviewId: review.id })}>Submit review</Button>
              <Button variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={() => act('/demo/toggle-pause', { reviewId: review.id })}>{review.paused ? 'Resume' : 'Pause'}</Button>
              <Button variant="subtle" className="!px-2 !py-1.5 text-xs" onClick={() => act('/demo/close-pr', { reviewId: review.id })}>Close PR</Button>
              {allowJuniors && !review.junior && <JuniorPicker review={review} juniors={juniors} onDone={reload} />}
            </div>
          )}
        </td>
      )}
    </motion.tr>
  );
}

export default function ClientDashboard() {
  const { data, error, offset, reload } = usePolling('/overview', 2000);
  const now = useNow(offset);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [clockNote, setClockNote] = useState(null);

  const endMonth = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const r = await api('/demo/advance-clock', { method: 'POST' });
      setClockNote(r.status === 'advancing'
        ? `Stripe is closing the billing month (test clock → ${new Date(r.to * 1000).toLocaleDateString()}). The invoice and any credit note appear here in about 30–60 seconds.`
        : `The test clock is still ${r.status}. Try again in a few seconds.`);
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const act = async (path, body = {}) => {
    setBusy(true);
    setActionError(null);
    try {
      await api(path, { method: 'POST', body });
      await reload();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!data) return (<><AppNav /><div className="mx-auto max-w-7xl px-4 py-8 sm:px-6"><ErrorBanner error={error} />{!error && <Loading />}</div></>);

  const { client, stats, reviews, creditNotes, invoices, reviewers, demoMode, stripeConfigured, testClock } = data;
  const cur = client.currency;
  const juniors = reviewers.filter((r) => r.level === 'junior');

  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <div className="text-sm text-ink/55">Client dashboard</div>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">{client.name}</h1>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-ink px-3 py-1 font-semibold text-white">{money(client.price_per_pr_cents, cur)} / PR</span>
              <span className="rounded-full border border-ink/15 bg-white px-3 py-1 font-semibold">{turnaroundLabel(client.turnaround_minutes)} turnaround</span>
              {client.repos.map((r) => <span key={r} className="rounded-full border border-ink/15 bg-white px-3 py-1 font-mono">{r}</span>)}
              <span className={`rounded-full px-3 py-1 font-semibold ${stripeConfigured ? 'bg-lime/40 text-lime-dark' : 'bg-amber-100 text-amber-800'}`}>
                {stripeConfigured ? 'Stripe connected (test mode)' : 'Stripe not configured: usage is queued'}
              </span>
            </div>
          </div>
          {demoMode && (
            <div className="flex flex-wrap items-center gap-2">
              {testClock && (
                <Button variant="ghost" disabled={busy} onClick={endMonth} title="Advance the Stripe test clock to the end of the billing period">
                  ⏩ End billing month
                </Button>
              )}
              <Button variant="primary" disabled={busy} onClick={() => act('/demo/open-pr')}>+ Simulate new PR</Button>
            </div>
          )}
        </div>

        <ErrorBanner error={actionError || error} />
        {clockNote && (
          <div role="status" className="flex items-start justify-between gap-3 rounded-xl border border-lime-dark/30 bg-lime/20 px-4 py-3 text-sm">
            <span>{clockNote}</span>
            <button type="button" className="text-ink/50 hover:text-ink" onClick={() => setClockNote(null)} aria-label="Dismiss">✕</button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <StatCard label="Reviews delivered" value={stats.delivered} hint={`${stats.pending} in progress${stats.overdue ? ` · ${stats.overdue} overdue` : ''}`} delay={0} />
          <StatCard label="On-time rate" value={stats.on_time_rate == null ? '–' : `${Math.round(stats.on_time_rate * 100)}%`} hint={`${stats.on_time} on time · ${stats.late} late`} tone="good" delay={0.05} />
          <StatCard label="Billed" value={money(stats.billed_cents, cur)} hint="via Billing Meter" delay={0.1} />
          <StatCard label="Credited back" value={money(stats.credited_cents + stats.pending_credit_cents, cur)} hint={stats.pending_credit_cents ? `${money(stats.pending_credit_cents, cur)} on next invoice` : 'via Credit Notes'} tone="bad" delay={0.15} />
          <StatCard label="You pay" value={money(stats.net_cents, cur)} hint="late reviews are free" tone="dark" delay={0.2} />
        </div>

        <Card
          title="Pull requests"
          action={demoMode && <span className="hidden text-xs text-ink/50 sm:inline">Demo controls send the same events GitHub would</span>}
        >
          {reviews.length === 0 ? (
            <div className="px-5 py-14 text-center">
              <div className="text-lg font-semibold">No pull requests yet</div>
              <p className="mx-auto mt-2 max-w-md text-sm text-ink/60">
                {demoMode ? 'Click “Simulate new PR” to start the turnaround clock, or open a PR in a connected GitHub repo.' : 'Open a PR in a connected GitHub repo to start the turnaround clock.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-ink/50">
                  <tr>
                    <th className="px-4 py-2 font-medium sm:px-5">Pull request</th>
                    <th className="px-4 py-2 font-medium">Reviewer</th>
                    <th className="px-4 py-2 font-medium">Turnaround</th>
                    <th className="px-4 py-2 text-right font-medium">Charge</th>
                    {demoMode && <th className="px-4 py-2 text-right font-medium"><span className="sr-only">Actions</span></th>}
                  </tr>
                </thead>
                <tbody>
                  <AnimatePresence initial={false}>
                    {reviews.map((r) => (
                      <ReviewRow key={r.id} review={r} now={now} demo={demoMode} juniors={juniors}
                        allowJuniors={client.allow_juniors} currency={cur} act={act} reload={reload} />
                    ))}
                  </AnimatePresence>
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Credit notes">
            {creditNotes.length === 0 ? (
              <p className="px-5 py-6 text-sm text-ink/55">
                Issued automatically when the monthly invoice is finalized and it includes late reviews.
              </p>
            ) : (
              <ul className="divide-y divide-ink/5">
                {creditNotes.map((c) => (
                  <li key={c.id} className="flex items-center justify-between px-5 py-3 text-sm">
                    <div>
                      <div className="font-mono text-xs text-ink/55">{c.id}</div>
                      <div>{c.review_count} late review{c.review_count === 1 ? '' : 's'} · invoice <span className="font-mono text-xs">{c.invoice_id}</span></div>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold text-coral-dark tabular">−{money(c.amount_cents, cur)}</div>
                      {c.pdf_url && <a className="text-xs underline" href={c.pdf_url} target="_blank" rel="noreferrer">PDF</a>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Invoices">
            {invoices.length === 0 ? (
              <p className="px-5 py-6 text-sm text-ink/55">Invoices appear here when Stripe sends invoice webhooks.</p>
            ) : (
              <ul className="divide-y divide-ink/5">
                {invoices.map((i) => (
                  <li key={i.id} className="flex items-center justify-between px-5 py-3 text-sm">
                    <div>
                      <div className="font-medium">{i.number || i.id}</div>
                      <div className="text-xs text-ink/55">{i.status}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold tabular">{money(i.total_cents, i.currency || cur)}</div>
                      {i.hosted_invoice_url && <a className="text-xs underline" href={i.hosted_invoice_url} target="_blank" rel="noreferrer">View</a>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <p className="text-center text-xs text-ink/45">
          Reviewer earnings are on the <Link to="/app/reviewers" className="underline">Reviewers</Link> page. Late reviews earn nothing, so incentives match the guarantee.
        </p>
      </main>
    </>
  );
}
