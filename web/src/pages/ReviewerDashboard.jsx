import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AppNav, Button, Card, ErrorBanner, Loading, PageHeader, StatCard, StatusPill } from '../components/ui.jsx';
import { api, money, usePolling, useNow } from '../lib.js';

/**
 * The assigned senior adds a junior helper to one of their pending PRs and picks
 * the junior's share of the payout. Opening it again on a PR that already has a
 * junior changes the junior or the share.
 */
function JuniorPicker({ review, seniorId, juniors, minShare, payoutCents, currency, onDone }) {
  const [open, setOpen] = useState(false);
  const [juniorId, setJuniorId] = useState(review.junior?.id ?? juniors[0]?.id ?? '');
  const [share, setShare] = useState(review.junior?.share_pct ?? Math.max(minShare, 30));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  if (!juniors.length) return null;
  if (!open) {
    return (
      <Button variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={() => setOpen(true)}>
        {review.junior ? 'Edit junior' : '+ Add junior'}
      </Button>
    );
  }
  const shareNum = Number(share) || 0;
  const juniorCents = Math.round((payoutCents * shareNum) / 100);
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api(`/reviews/${review.id}/junior`, { method: 'POST', body: { seniorId, juniorId: Number(juniorId), sharePct: shareNum } });
      setOpen(false);
      onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="mt-3 w-full rounded-xl border border-ink/[0.08] bg-paper p-3 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          <span className="text-ink/55">Junior</span>
          <select value={juniorId} onChange={(e) => setJuniorId(e.target.value)} className="rounded-lg border border-ink/15 bg-white px-2 py-1.5">
            {juniors.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
          </select>
        </label>
        <label className="flex flex-1 items-center gap-2">
          <span className="text-ink/55">Their share</span>
          <input type="range" min={minShare} max={50} step={5} value={shareNum} onChange={(e) => setShare(e.target.value)}
            className="min-w-24 flex-1 accent-brand" aria-label="Junior share of the payout" />
          <span className="w-10 text-right font-semibold tabular">{shareNum}%</span>
        </label>
      </div>
      <div className="mt-2 text-ink/55">
        If on time: junior gets <span className="font-semibold text-ink">{money(juniorCents, currency)}</span>, you keep{' '}
        <span className="font-semibold text-ink">{money(payoutCents - juniorCents, currency)}</span>. You still submit the final review.
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="accent" className="!px-3 !py-1.5 text-xs" disabled={saving} onClick={save}>{review.junior ? 'Save' : 'Add junior'}</Button>
        <Button variant="subtle" className="!px-3 !py-1.5 text-xs" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      {error && <div className="mt-2 text-coral-dark">{error}</div>}
    </div>
  );
}

export default function ReviewerDashboard() {
  const { id } = useParams();
  const navigate = useNavigate();
  const overview = usePolling('/overview', 5000);
  const reviewers = overview.data?.reviewers ?? [];
  const selectedId = id ?? reviewers.find((r) => r.level === 'senior')?.id ?? reviewers[0]?.id;
  const { data, error, offset, reload } = usePolling(selectedId ? `/reviewers/${selectedId}` : null, 2000);
  const now = useNow(offset);
  const cur = overview.data?.client?.currency ?? 'usd';
  const demoMode = overview.data?.demoMode;
  const allowJuniors = overview.data?.client?.allow_juniors;
  const juniors = reviewers.filter((r) => r.level === 'junior');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  const act = async (path, body) => {
    setBusy(true);
    setActionError(null);
    try {
      await api(path, { method: 'POST', body });
      await Promise.all([reload(), overview.reload()]);
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const me = data?.reviewer;
  const isSenior = me?.level === 'senior';

  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        <PageHeader
          eyebrow="Reviewer dashboard"
          title={me?.name ?? 'Reviewers'}
          subtitle={me ? `@${me.github_login} · ${me.level} · platform fee ${data.platform_fee_pct}%` : null}
          actions={reviewers.length > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-ink/55">Signed in as</span>
              <select
                value={selectedId ?? ''}
                onChange={(e) => navigate(`/app/reviewers/${e.target.value}`)}
                className="rounded-full border border-ink/10 bg-white px-3 py-2 font-medium shadow-sm"
              >
                {reviewers.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.level})</option>)}
              </select>
            </label>
          )}
        />

        <ErrorBanner error={actionError || error || overview.error} />
        {!data ? <Loading /> : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Earned" value={money(data.stats.earned_cents, cur)} hint="on-time reviews only" tone="dark" />
              <StatCard label="In queue" value={data.stats.queue} hint="pending reviews" />
              <StatCard label="On time" value={`${data.stats.on_time}/${data.stats.delivered}`} tone="good" hint="delivered reviews" />
              <StatCard label="Lost to late reviews" value={money(data.stats.lost_to_late_cents, cur)} tone="bad" hint="credited back to the client" />
            </div>

            <Card
              title={isSenior ? 'Your review queue' : 'Reviews you helped on'}
              action={<span className="hidden text-xs text-ink/50 sm:inline">
                {isSenior
                  ? (demoMode ? 'Demo: these buttons send the same events GitHub would' : 'Submit reviews on GitHub; they appear here')
                  : 'Your senior submits the final review'}
              </span>}
            >
              {data.reviews.length === 0 ? (
                <p className="px-5 py-10 text-center text-sm text-ink/55">
                  {isSenior ? 'No PRs assigned yet. New PRs from clients show up here.' : 'No reviews yet. A senior adds you to a PR when they want help.'}
                </p>
              ) : (
                <ul className="divide-y divide-ink/[0.06]">
                  {data.reviews.map((r) => {
                    const isJunior = r.junior?.id === me.id;
                    const isLead = r.reviewer?.id === me.id;
                    const payout = isJunior ? r.payout.juniorCents : r.payout.seniorCents;
                    const fullPayout = Math.round((r.price_cents * (100 - data.platform_fee_pct)) / 100);
                    const canAct = demoMode && isSenior && isLead && r.status === 'pending';
                    return (
                      <li key={r.id} className="px-4 py-4 sm:px-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-medium">{r.pr_title || `PR #${r.pr_number}`}</div>
                            <div className="mt-0.5 font-mono text-xs text-ink/50">{r.repo}#{r.pr_number}</div>
                            <div className="mt-1.5 text-xs text-ink/55">
                              {isJunior ? `Junior helper · ${r.junior.share_pct}% share · lead ${r.reviewer?.name}`
                                : r.junior ? `Lead · with ${r.junior.name} (${r.junior.share_pct}%)` : 'Lead reviewer'}
                            </div>
                          </div>
                          <div className="flex items-center gap-4">
                            <StatusPill review={r} now={now} />
                            <div className="w-20 text-right font-semibold tabular">
                              {r.status === 'pending' ? <span className="text-xs font-normal text-ink/40">pending</span>
                                : r.status === 'cancelled' ? <span className="text-xs font-normal text-ink/40">not billed</span>
                                : money(payout, cur)}
                            </div>
                          </div>
                        </div>
                        {canAct && (
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <Button variant="accent" className="!px-3 !py-1.5 text-xs" disabled={busy}
                              onClick={() => act('/demo/submit-review', { reviewId: r.id, reviewerId: me.id })}>Submit review</Button>
                            <Button variant="ghost" className="!px-3 !py-1.5 text-xs" disabled={busy}
                              title="Pause the turnaround clock while you're blocked on the author"
                              onClick={() => act('/demo/toggle-pause', { reviewId: r.id, reviewerId: me.id })}>{r.paused ? 'Resume clock' : 'Pause clock'}</Button>
                            {allowJuniors && (
                              <JuniorPicker key={`${r.id}-${r.junior?.id ?? 0}-${r.junior?.share_pct ?? 0}`} review={r} seniorId={me.id} juniors={juniors}
                                minShare={data.min_junior_share_pct ?? 20} payoutCents={fullPayout} currency={cur}
                                onDone={() => Promise.all([reload(), overview.reload()])} />
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </>
        )}
      </main>
    </>
  );
}
