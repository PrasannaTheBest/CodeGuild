import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AppNav, Button, Card, ErrorBanner, Loading, PageHeader, StatCard, StatusPill } from '../components/ui.jsx';
import { api, money, timeAgo, turnaroundLabel, usePolling, useNow } from '../lib.js';

const fieldCls = 'w-full rounded-xl border border-ink/10 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/15';

/** The client posts a project with its own price and submission deadline. */
function ProjectForm({ client, busy, onPost, onCancel }) {
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState(String(client.price_per_pr_cents / 100));
  const [amount, setAmount] = useState(String(client.turnaround_minutes % 60 === 0 && client.turnaround_minutes >= 60 ? client.turnaround_minutes / 60 : client.turnaround_minutes));
  const [unit, setUnit] = useState(client.turnaround_minutes % 60 === 0 && client.turnaround_minutes >= 60 ? 'hours' : 'minutes');
  const minutes = Number(amount) * (unit === 'hours' ? 60 : unit === 'days' ? 1440 : 1);
  const submit = (e) => {
    e.preventDefault();
    onPost({ title: title.trim(), priceCents: Math.round(Number(price) * 100), turnaroundMinutes: minutes });
  };
  return (
    <form onSubmit={submit} className="rounded-2xl border border-ink/[0.07] bg-white p-4 shadow-sm shadow-ink/[0.03] sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Post a project</h2>
        <span className="text-xs text-ink/45">Seniors pick it first come, first served. The deadline starts when one accepts.</span>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-[2fr_1fr_1.3fr_auto] md:items-end">
        <label className="block text-xs font-medium text-ink/60">
          What should be reviewed?
          <input className={`${fieldCls} mt-1`} placeholder="e.g. Add rate limiting to auth API" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} />
        </label>
        <label className="block text-xs font-medium text-ink/60">
          Your price ({client.currency.toUpperCase()})
          <div className="relative mt-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink/40">$</span>
            <input className={`${fieldCls} pl-6 tabular`} type="number" min="1" max="10000" step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} aria-label="Price" />
          </div>
        </label>
        <label className="block text-xs font-medium text-ink/60">
          Submit review within
          <div className="mt-1 flex gap-2">
            <input className={`${fieldCls} tabular`} type="number" min="1" step="1" required value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Deadline amount" />
            <select className={`${fieldCls} w-auto`} value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Deadline unit">
              <option value="minutes">minutes</option>
              <option value="hours">hours</option>
              <option value="days">days</option>
            </select>
          </div>
        </label>
        <div className="flex gap-2">
          <Button type="submit" variant="accent" disabled={busy}>Post project</Button>
          <Button variant="subtle" onClick={onCancel}>Cancel</Button>
        </div>
      </div>
    </form>
  );
}

function ReviewRow({ review, now, demo, currency, act }) {
  const delivered = review.status === 'on_time' || review.status === 'late';
  return (
    <motion.tr layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="border-t border-ink/[0.05] align-top">
      <td className="px-4 py-3 sm:px-5">
        <div className="font-medium">{review.pr_title || `PR #${review.pr_number}`}</div>
        <div className="mt-0.5 font-mono text-xs text-ink/50">
          {review.pr_url ? <a href={review.pr_url} target="_blank" rel="noreferrer" className="hover:underline">{review.repo}#{review.pr_number}</a> : `${review.repo}#${review.pr_number}`}
          <span className="font-sans"> · posted {timeAgo(review.posted_at ?? review.opened_at, now)} · due {turnaroundLabel(Math.round(review.turnaround_ms / 60000))} after accept</span>
        </div>
      </td>
      <td className="px-4 py-3">
        <div className="text-sm">{review.reviewer?.name ?? <span className="text-ink/40">{review.status === 'open' ? 'Not picked yet' : 'Unassigned'}</span>}</div>
        {review.junior && <div className="mt-0.5 text-xs text-ink/55">+ {review.junior.name} ({review.junior.share_pct}%)</div>}
      </td>
      <td className="px-4 py-3"><StatusPill review={review} now={now} /></td>
      <td className="px-4 py-3 text-right tabular">
        {review.status === 'cancelled' || review.status === 'pending' || review.status === 'open' ? (
          <span className="text-ink/40">{review.status === 'cancelled' ? 'n/a' : money(review.price_cents, currency)}</span>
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
          {(review.status === 'pending' || review.status === 'open') && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="text-xs text-ink/45">{review.status === 'open' ? 'On the board' : review.paused ? 'Paused by reviewer' : 'In review'}</span>
              {/* The client owns the PR, so it can close it. Reviewing happens on the reviewer's dashboard. */}
              <Button variant="subtle" className="!px-2.5 !py-1.5 text-xs" onClick={() => act('/demo/close-pr', { reviewId: review.id })}>{review.status === 'open' ? 'Withdraw' : 'Close PR'}</Button>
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
  const [posting, setPosting] = useState(false);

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
      return true;
    } catch (e) {
      setActionError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!data) return (<><AppNav /><div className="mx-auto max-w-7xl px-4 py-8 sm:px-6"><ErrorBanner error={error} />{!error && <Loading />}</div></>);

  const { client, stats, reviews, creditNotes, invoices, demoMode, stripeConfigured, testClock } = data;
  const cur = client.currency;

  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        <PageHeader
          eyebrow="Client dashboard"
          title={client.name}
          actions={demoMode && (
            <div className="flex flex-wrap items-center gap-2">
              {testClock && (
                <Button variant="ghost" disabled={busy} onClick={endMonth} title="Advance the Stripe test clock to the end of the billing period">
                  ⏩ End billing month
                </Button>
              )}
              <Button variant="primary" disabled={busy} onClick={() => setPosting(true)}>+ Post a project</Button>
            </div>
          )}
        >
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-ink px-3 py-1 font-medium text-white">You set price &amp; deadline per project</span>
            {client.repos.map((r) => <span key={r} className="rounded-full bg-white px-3 py-1 font-mono shadow-sm ring-1 ring-ink/[0.07]">{r}</span>)}
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium ${stripeConfigured ? 'bg-green-50 text-lime-dark ring-1 ring-green-600/10' : 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${stripeConfigured ? 'bg-green-500' : 'bg-amber-500'}`} />
              {stripeConfigured ? 'Stripe connected (test mode)' : 'Stripe not configured: usage is queued'}
            </span>
          </div>
        </PageHeader>

        <ErrorBanner error={actionError || error} />
        {posting && demoMode && (
          <ProjectForm client={client} busy={busy}
            onPost={async (body) => { if (await act('/demo/open-pr', body)) setPosting(false); }}
            onCancel={() => setPosting(false)} />
        )}
        {clockNote && (
          <div role="status" className="flex items-start justify-between gap-3 rounded-xl border border-brand/15 bg-brand-soft px-4 py-3 text-sm text-brand-dark">
            <span>{clockNote}</span>
            <button type="button" className="text-ink/50 hover:text-ink" onClick={() => setClockNote(null)} aria-label="Dismiss">✕</button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <StatCard label="Reviews delivered" value={stats.delivered} hint={`${stats.open ? `${stats.open} waiting · ` : ''}${stats.pending} in progress${stats.overdue ? ` · ${stats.overdue} overdue` : ''}`} delay={0} />
          <StatCard label="On-time rate" value={stats.on_time_rate == null ? '–' : `${Math.round(stats.on_time_rate * 100)}%`} hint={`${stats.on_time} on time · ${stats.late} late`} tone="good" delay={0.05} />
          <StatCard label="Billed" value={money(stats.billed_cents, cur)} hint="via Billing Meter" delay={0.1} />
          <StatCard label="Credited back" value={money(stats.credited_cents + stats.pending_credit_cents, cur)} hint={stats.pending_credit_cents ? `${money(stats.pending_credit_cents, cur)} on next invoice` : 'via Credit Notes'} tone="bad" delay={0.15} />
          <StatCard label="You pay" value={money(stats.net_cents, cur)} hint="late reviews are free" tone="dark" delay={0.2} />
        </div>

        <Card
          title="Pull requests"
          action={<span className="hidden text-xs text-ink/50 sm:inline">Your assigned reviewer submits each review from their own dashboard</span>}
        >
          {reviews.length === 0 ? (
            <div className="px-5 py-14 text-center">
              <div className="text-lg font-semibold">No pull requests yet</div>
              <p className="mx-auto mt-2 max-w-md text-sm text-ink/60">
                {demoMode ? 'Click “Post a project”, set your price and how fast the review must be submitted. A senior picks it up and the clock starts.' : 'Open a PR in a connected GitHub repo to post it.'}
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
                      <ReviewRow key={r.id} review={r} now={now} demo={demoMode} currency={cur} act={act} />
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
          Reviews are submitted, paused and staffed with junior helpers by the senior reviewer on the <Link to="/app/reviewers" className="underline">Reviewers</Link> page. Late reviews earn nothing, so incentives match the guarantee.
        </p>
      </main>
    </>
  );
}
