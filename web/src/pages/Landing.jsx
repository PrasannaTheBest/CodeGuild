import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Logo } from '../components/ui.jsx';

const fadeUp = {
  hidden: { opacity: 0, y: 16 },
  show: (i = 0) => ({ opacity: 1, y: 0, transition: { duration: 0.5, delay: i * 0.08, ease: [0.22, 1, 0.36, 1] } }),
};

function Section({ id, eyebrow, title, children, dark = false }) {
  return (
    <section id={id} className={dark ? 'bg-ink text-white' : ''}>
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-28">
        <motion.div variants={fadeUp} initial="hidden" whileInView="show" viewport={{ once: true, margin: '-80px' }}>
          <div className={`text-xs font-semibold uppercase tracking-[0.18em] ${dark ? 'text-lime' : 'text-lime-dark'}`}>{eyebrow}</div>
          <h2 className="mt-3 max-w-3xl text-[clamp(1.9rem,4vw,3rem)] font-semibold leading-[1.08] tracking-tight">{title}</h2>
        </motion.div>
        <div className="mt-12">{children}</div>
      </div>
    </section>
  );
}

/** Animated story: two PRs, one on time and billed, one late and credited back. */
function HeroTimeline() {
  const rows = [
    { pr: 'acme/api #412', title: 'Fix race condition in checkout', steps: ['Opened', 'Review approved · 6h 12m', 'Billed $40'], late: false },
    { pr: 'acme/web #431', title: 'Upgrade React to v19', steps: ['Opened', 'Review sent · 9h 05m (late)', 'Credit note −$40'], late: true },
  ];
  return (
    <div className="relative rounded-3xl border border-white/10 bg-white/[0.04] p-4 shadow-2xl shadow-black/40 sm:p-6">
      <div className="mb-4 flex items-center justify-between text-xs text-white/50">
        <span>Agreed turnaround: <span className="font-semibold text-white">8 hours</span></span>
        <span className="font-mono">live</span>
      </div>
      <div className="space-y-4">
        {rows.map((row, r) => (
          <div key={row.pr} className="rounded-2xl border border-white/10 bg-ink-2 p-4">
            <div className="flex items-baseline justify-between gap-3">
              <div>
                <div className="font-mono text-xs text-white/50">{row.pr}</div>
                <div className="mt-0.5 text-sm font-medium text-white">{row.title}</div>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {row.steps.map((step, i) => {
                const last = i === row.steps.length - 1;
                const color = last ? (row.late ? 'bg-coral text-ink' : 'bg-lime text-ink') : i === 1 && row.late ? 'bg-coral/20 text-coral' : 'bg-white/10 text-white/80';
                return (
                  <motion.div
                    key={step}
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: 0.6 + r * 1.2 + i * 0.45, duration: 0.35 }}
                    className={`rounded-lg px-2 py-2 text-center text-[11px] font-semibold leading-tight sm:text-xs ${color}`}
                  >
                    {step}
                  </motion.div>
                );
              })}
            </div>
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/10">
              <motion.div
                className={`h-full ${row.late ? 'bg-coral' : 'bg-lime'}`}
                initial={{ width: '0%' }}
                animate={{ width: row.late ? '100%' : '77%' }}
                transition={{ delay: 0.6 + r * 1.2, duration: 1.2, ease: 'easeOut' }}
              />
            </div>
          </div>
        ))}
      </div>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 3.6, duration: 0.4 }}
        className="mt-4 flex items-center justify-between rounded-2xl bg-white px-4 py-3 text-ink"
      >
        <span className="text-sm font-medium">This month you pay</span>
        <span className="font-mono text-lg font-semibold">$40.00</span>
      </motion.div>
    </div>
  );
}

const steps = [
  { n: '01', title: 'Connect your repo', body: 'Install the GitHub App on your private repos. Pick a plan: a price per pull request and a turnaround, e.g. 8 hours.' },
  { n: '02', title: 'Open a pull request', body: 'A vetted senior engineer is assigned and the turnaround clock starts. Blocked on your team? Label the PR and the clock pauses.' },
  { n: '03', title: 'Get a real review', body: 'Line-by-line feedback inside GitHub. The review stops the clock and the PR is counted for billing.' },
  { n: '04', title: 'Late? It’s on us', body: 'When the monthly invoice is finalized, every late review is credited back automatically with a Stripe credit note.' },
];

const stripeCards = [
  { name: 'Subscriptions', body: 'Each startup has a plan with its price per PR and a monthly billing cycle, with payment retries handled by Stripe.' },
  { name: 'Billing Meters', body: 'Every delivered review sends one meter event with a unique id, so a PR is never counted twice, even on webhook retries.' },
  { name: 'Credit Notes', body: 'On invoice finalization, late reviews are credited line by line, with the PR and how late it was. Accountant-friendly.' },
];

export default function Landing() {
  return (
    <div className="min-h-screen">
      {/* Hero */}
      <div className="relative overflow-hidden bg-ink text-white">
        <div className="pointer-events-none absolute -top-40 right-[-10%] h-[520px] w-[520px] rounded-full bg-lime/10 blur-3xl" aria-hidden="true" />
        <header className="relative mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
          <Logo dark />
          <nav className="flex items-center gap-2 text-sm" aria-label="Main">
            <a href="#how" className="hidden rounded-full px-3 py-1.5 text-white/70 hover:text-white sm:inline">How it works</a>
            <Link to="/roadmap" className="hidden rounded-full px-3 py-1.5 text-white/70 hover:text-white sm:inline">Learn &amp; earn</Link>
            <Link to="/app" className="rounded-full bg-white px-4 py-2 font-semibold text-ink hover:bg-lime">Open demo</Link>
          </nav>
        </header>

        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pb-24 pt-10 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:pt-16">
          <div>
            <motion.div variants={fadeUp} initial="hidden" animate="show" custom={0}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 px-3 py-1 text-xs text-white/70">
              <span className="h-1.5 w-1.5 rounded-full bg-lime" /> Senior engineers in India · built on Stripe Billing
            </motion.div>
            <motion.h1 variants={fadeUp} initial="hidden" animate="show" custom={1}
              className="mt-6 text-[clamp(2.6rem,6.5vw,4.6rem)] font-semibold leading-[1.02] tracking-tight">
              Code review, billed per <span className="text-lime">pull request</span>.
            </motion.h1>
            <motion.p variants={fadeUp} initial="hidden" animate="show" custom={2}
              className="mt-6 max-w-xl text-lg leading-relaxed text-white/70">
              Stop paying by the hour with no promise on speed. Every PR gets an agreed turnaround. If a review is late,
              it’s credited back on your invoice, automatically.
            </motion.p>
            <motion.div variants={fadeUp} initial="hidden" animate="show" custom={3} className="mt-8 flex flex-wrap gap-3">
              <Link to="/app" className="rounded-full bg-lime px-6 py-3 font-semibold text-ink transition hover:brightness-95">
                Try the live demo →
              </Link>
              <a href="#how" className="rounded-full border border-white/20 px-6 py-3 font-semibold text-white transition hover:bg-white/10">
                How it works
              </a>
            </motion.div>
            <motion.dl variants={fadeUp} initial="hidden" animate="show" custom={4} className="mt-12 grid max-w-md grid-cols-3 gap-6">
              {[['Per PR', 'pricing'], ['8h', 'turnaround'], ['100%', 'auto-credit if late']].map(([v, l]) => (
                <div key={l}>
                  <dt className="text-xs text-white/50">{l}</dt>
                  <dd className="mt-1 font-mono text-xl font-semibold">{v}</dd>
                </div>
              ))}
            </motion.dl>
          </div>
          <HeroTimeline />
        </div>
      </div>

      {/* Problem vs solution */}
      <Section id="why" eyebrow="The problem" title="Hourly review is unpredictable on cost and on speed.">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-3xl border border-ink/10 bg-white p-7">
            <div className="text-sm font-semibold text-ink/50">Today: hourly contracts</div>
            <ul className="mt-5 space-y-3 text-ink/80">
              {['You don’t know what a review will cost until it’s done', 'No promise on turnaround: PRs wait for days', 'Late work is billed the same as on-time work', 'Timesheets to check every month'].map((t) => (
                <li key={t} className="flex gap-3"><span className="mt-1 text-coral-dark">✕</span>{t}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-3xl bg-ink p-7 text-white">
            <div className="text-sm font-semibold text-lime">CodeGuild: per pull request</div>
            <ul className="mt-5 space-y-3 text-white/85">
              {['A fixed price per PR, agreed up front', 'A contractual turnaround on every review', 'Late reviews are credited back automatically', 'One clear monthly invoice, every PR itemized'].map((t) => (
                <li key={t} className="flex gap-3"><span className="mt-1 text-lime">✓</span>{t}</li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      {/* How it works */}
      <Section id="how" eyebrow="How it works" title="From pull request to invoice, with the turnaround guarantee built in.">
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <motion.li key={s.n} variants={fadeUp} initial="hidden" whileInView="show" viewport={{ once: true }} custom={i}
              className="rounded-3xl border border-ink/10 bg-white p-6">
              <div className="font-mono text-sm text-lime-dark">{s.n}</div>
              <h3 className="mt-4 text-lg font-semibold">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink/70">{s.body}</p>
            </motion.li>
          ))}
        </ol>
      </Section>

      {/* Stripe */}
      <Section id="stripe" dark eyebrow="Powered by Stripe" title="Three Stripe products, one guarantee.">
        <div className="grid gap-4 md:grid-cols-3">
          {stripeCards.map((c, i) => (
            <motion.div key={c.name} variants={fadeUp} initial="hidden" whileInView="show" viewport={{ once: true }} custom={i}
              className="rounded-3xl border border-white/10 bg-white/[0.04] p-6">
              <div className="font-mono text-xs text-lime">stripe.{['subscriptions', 'billing.meterEvents', 'creditNotes'][i]}</div>
              <h3 className="mt-3 text-xl font-semibold">{c.name}</h3>
              <p className="mt-2 text-sm leading-relaxed text-white/70">{c.body}</p>
            </motion.div>
          ))}
        </div>
        <div className="mt-8 overflow-x-auto rounded-3xl border border-white/10 bg-black/30 p-6 font-mono text-xs leading-6 text-white/80 sm:text-sm">
          <div><span className="text-white/40">GitHub</span> pull_request_review.submitted <span className="text-white/40">→</span> clock stops <span className="text-lime">(on time)</span></div>
          <div><span className="text-white/40">Stripe</span> billing.meterEvents.create(<span className="text-sky">{'{ event_name: "pr_reviewed", identifier: "acme/api#412" }'}</span>)</div>
          <div><span className="text-white/40">Stripe</span> invoice.finalized <span className="text-white/40">→</span> 2 late reviews found</div>
          <div><span className="text-white/40">Stripe</span> creditNotes.create(<span className="text-sky">{'{ lines: [ "Late review: acme/web#431 (1h 05m over)", … ] }'}</span>) <span className="text-coral">−$80.00</span></div>
        </div>
      </Section>

      {/* Learn & earn */}
      <Section id="learn" eyebrow="Learn & earn" title="Seniors teach and earn. Juniors learn and earn.">
        <div className="grid gap-4 md:grid-cols-3">
          {[
            ['Senior engineers', 'Review more PRs by bringing a certified junior onto the first pass. You stay accountable and keep the larger share.'],
            ['Certified juniors', 'Practice on real open-source projects with a mentor, get certified, then earn a guaranteed share of client reviews.'],
            ['Startups', 'Opt in to senior-led teams for faster turnaround. Every review is still signed off by a senior engineer.'],
          ].map(([t, b], i) => (
            <motion.div key={t} variants={fadeUp} initial="hidden" whileInView="show" viewport={{ once: true }} custom={i}
              className="rounded-3xl border border-ink/10 bg-white p-6">
              <h3 className="text-lg font-semibold">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink/70">{b}</p>
            </motion.div>
          ))}
        </div>
        <Link to="/roadmap" className="mt-8 inline-block font-semibold text-lime-dark underline-offset-4 hover:underline">
          See the platform add-ons →
        </Link>
      </Section>

      {/* CTA */}
      <section className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-6 rounded-[2rem] bg-lime p-8 sm:flex-row sm:items-center sm:p-12">
          <div>
            <h2 className="text-[clamp(1.6rem,3.5vw,2.4rem)] font-semibold leading-tight tracking-tight">See a late review get credited.</h2>
            <p className="mt-2 text-ink/70">Open a PR in the demo, let the clock run out, and watch the credit appear.</p>
          </div>
          <Link to="/app" className="rounded-full bg-ink px-6 py-3 font-semibold text-white hover:bg-ink-2">Open the dashboard →</Link>
        </div>
      </section>

      <footer className="border-t border-ink/10">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-2 px-4 py-8 text-sm text-ink/50 sm:flex-row sm:px-6">
          <span>CodeGuild: per-PR code review with a turnaround guarantee.</span>
          <span>Payments in test mode via Stripe.</span>
        </div>
      </footer>
    </div>
  );
}
