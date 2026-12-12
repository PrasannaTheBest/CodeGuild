import { useNavigate, useParams } from 'react-router-dom';
import { AppNav, Card, ErrorBanner, Loading, StatCard, StatusPill } from '../components/ui.jsx';
import { money, usePolling, useNow } from '../lib.js';

export default function ReviewerDashboard() {
  const { id } = useParams();
  const navigate = useNavigate();
  const overview = usePolling('/overview', 5000);
  const reviewers = overview.data?.reviewers ?? [];
  const selectedId = id ?? reviewers[0]?.id;
  const { data, error, offset } = usePolling(selectedId ? `/reviewers/${selectedId}` : null, 2000);
  const now = useNow(offset);
  const cur = overview.data?.client?.currency ?? 'usd';

  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <div className="text-sm text-ink/55">Reviewer dashboard</div>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">{data?.reviewer?.name ?? 'Reviewers'}</h1>
            {data && (
              <div className="mt-2 text-sm text-ink/60">
                <span className="font-mono">@{data.reviewer.github_login}</span> ·{' '}
                <span className="capitalize">{data.reviewer.level}</span> · platform fee {data.platform_fee_pct}%
              </div>
            )}
          </div>
          {reviewers.length > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-ink/60">Viewing</span>
              <select
                value={selectedId ?? ''}
                onChange={(e) => navigate(`/app/reviewers/${e.target.value}`)}
                className="rounded-full border border-ink/15 bg-white px-3 py-2 font-medium"
              >
                {reviewers.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.level})</option>)}
              </select>
            </label>
          )}
        </div>

        <ErrorBanner error={error || overview.error} />
        {!data ? <Loading /> : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Earned" value={money(data.stats.earned_cents, cur)} hint="on-time reviews only" tone="dark" />
              <StatCard label="In queue" value={data.stats.queue} hint="pending reviews" />
              <StatCard label="On time" value={`${data.stats.on_time}/${data.stats.delivered}`} tone="good" hint="delivered reviews" />
              <StatCard label="Lost to late reviews" value={money(data.stats.lost_to_late_cents, cur)} tone="bad" hint="credited back to the client" />
            </div>

            <Card title="Reviews">
              {data.reviews.length === 0 ? (
                <p className="px-5 py-10 text-center text-sm text-ink/55">No reviews yet. Simulate a PR from the Client dashboard.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="text-xs uppercase tracking-wide text-ink/50">
                      <tr>
                        <th className="px-5 py-2 font-medium">Pull request</th>
                        <th className="px-4 py-2 font-medium">Role</th>
                        <th className="px-4 py-2 font-medium">Status</th>
                        <th className="px-5 py-2 text-right font-medium">Your payout</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.reviews.map((r) => {
                        const isJunior = r.junior?.id === data.reviewer.id;
                        const payout = isJunior ? r.payout.juniorCents : r.payout.seniorCents;
                        return (
                          <tr key={r.id} className="border-t border-ink/5">
                            <td className="px-5 py-3">
                              <div className="font-medium">{r.pr_title}</div>
                              <div className="font-mono text-xs text-ink/50">{r.repo}#{r.pr_number}</div>
                            </td>
                            <td className="px-4 py-3 text-xs">
                              {isJunior ? `Junior helper (${r.junior.share_pct}%)` : r.junior ? `Lead · with ${r.junior.name}` : 'Lead reviewer'}
                            </td>
                            <td className="px-4 py-3"><StatusPill review={r} now={now} /></td>
                            <td className="px-5 py-3 text-right font-semibold tabular">
                              {r.status === 'pending' ? <span className="font-normal text-ink/40">pending</span> : r.status === 'cancelled' ? <span className="font-normal text-ink/40">not billed</span> : money(payout, cur)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </>
        )}
      </main>
    </>
  );
}
