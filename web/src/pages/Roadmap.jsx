import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { AppNav } from '../components/ui.jsx';

function Badge({ children, tone = 'soon' }) {
  const tones = { live: 'bg-green-50 text-lime-dark ring-1 ring-green-600/10', soon: 'bg-ink/[0.04] text-ink/55 ring-1 ring-ink/[0.06]' };
  return <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${tones[tone]}`}>{children}</span>;
}

function AddOn({ index, title, status, tone, body, children }) {
  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.4, delay: index * 0.05 }}
      className="flex flex-col rounded-3xl border border-ink/[0.07] bg-white p-6 shadow-sm shadow-ink/[0.03]"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="font-mono text-xs text-ink/45">Add-on {index}</div>
        <Badge tone={tone}>{status}</Badge>
      </div>
      <h2 className="mt-3 text-xl font-semibold tracking-tight">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink/70">{body}</p>
      <div className="mt-5 flex-1 rounded-2xl bg-paper p-4">{children}</div>
    </motion.article>
  );
}

export default function Roadmap() {
  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <div className="max-w-3xl">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink/45"><span className="h-1.5 w-1.5 rounded-full bg-brand" />Platform add-ons</div>
          <h1 className="mt-3 text-[clamp(2rem,4.5vw,3.2rem)] font-semibold leading-[1.05] tracking-tight">
            Juniors learn and earn. Seniors teach and earn.
          </h1>
          <p className="mt-4 text-lg text-ink/70">
            The core product bills code review per pull request and credits late reviews automatically. These add-ons
            build on it. Add-ons 1 and 4 work in the demo today; the others are designs.
          </p>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-2">
          <AddOn index={1} title="Senior + junior teams" status="Live in demo" tone="live"
            body="The assigned senior brings a certified junior onto a review and chooses their share. The junior does the first pass; the senior signs off and stays accountable. The junior's share is guaranteed to be at least 20%.">
            <div className="text-xs font-semibold text-ink/55">Example: $40 PR, 15% platform fee</div>
            <div className="mt-3 flex h-9 overflow-hidden rounded-xl text-xs font-semibold">
              <div className="grid w-[15%] place-items-center bg-ink/15">$6</div>
              <div className="grid w-[59.5%] place-items-center bg-ink text-white">Senior $23.80</div>
              <div className="grid w-[25.5%] place-items-center bg-brand text-white">Junior $10.20</div>
            </div>
            <Link to="/app/reviewers" className="mt-4 inline-block text-sm font-semibold text-brand underline-offset-4 hover:underline">As a senior, add a junior from your reviewer dashboard →</Link>
          </AddOn>

          <AddOn index={2} title="Bug-fix tasks with a deposit" status="Designed" tone="soon"
            body="Clients post a bug; the senior quotes a price and deadline. A 30–40% deposit is held. On time: full payment. Slightly late: the team keeps only the deposit. Very late: the deposit is refunded.">
            <ol className="space-y-2 text-sm">
              {[['Quote accepted', 'Deposit $35 held', 'bg-ink text-white'], ['Fixed on time', 'Remaining $65 charged', 'bg-green-100 text-lime-dark'], ['Slightly late', 'Team keeps $35 only', 'bg-amber-100'], ['Very late', '$35 refunded', 'bg-coral/20']].map(([a, b, c]) => (
                <li key={a} className="flex items-center justify-between rounded-xl bg-white px-3 py-2">
                  <span className="font-medium">{a}</span><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${c}`}>{b}</span>
                </li>
              ))}
            </ol>
          </AddOn>

          <AddOn index={3} title="Disputes & fault flags" status="Designed" tone="soon"
            body="Conflicts after delivery go to a neutral senior moderator. The party at fault is flagged; repeated flags bring consequences. Flags expire after 6 months and can be appealed once.">
            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              {[['1 pt', 'Warning'], ['2–3', 'Higher deposit / lower rank'], ['4–5', '100% upfront / demotion'], ['6+', 'Suspension']].map(([p, l], i) => (
                <div key={p} className={`rounded-xl p-2 ${['bg-white', 'bg-amber-100', 'bg-coral/20', 'bg-coral text-white'][i]}`}>
                  <div className="font-mono font-semibold">{p}</div>
                  <div className="mt-1 leading-tight">{l}</div>
                </div>
              ))}
            </div>
          </AddOn>

          <AddOn index={4} title="Open-source academy" status="Live in demo" tone="live"
            body="Newcomers pay once through Stripe Checkout, learn Git, PRs and code review, and open real open-source pull requests reviewed by a senior mentor. Merges are verified on GitHub. After a final assessment, they become junior reviewers.">
            {[['Lessons completed', 6, 6], ['Open-source PRs merged', 2, 3], ['Final assessment', 0, 1]].map(([l, v, max]) => (
              <div key={l} className="mb-3 last:mb-0">
                <div className="flex justify-between text-xs"><span className="font-medium">{l}</span><span className="tabular text-ink/55">{v}/{max}</span></div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-white">
                  <div className="h-full rounded-full bg-lime-dark" style={{ width: `${(v / max) * 100}%` }} />
                </div>
              </div>
            ))}
            <Link to="/academy" className="mt-4 inline-block text-sm font-semibold text-brand underline-offset-4 hover:underline">Open the Academy →</Link>
          </AddOn>
        </div>
      </main>
    </>
  );
}
