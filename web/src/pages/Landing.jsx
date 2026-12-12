import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Logo } from '../components/ui.jsx';

const fadeUp = {
  hidden: { opacity: 0, y: 16 },
  show: (i = 0) => ({ opacity: 1, y: 0, transition: { duration: 0.5, delay: i * 0.08, ease: [0.22, 1, 0.36, 1] } }),
};

function Section({ id, eyebrow, title, children, dark = false }) {
  return (
    <section id={id} className={dark ? 'bg-ink text-white' : 'bg-white even:bg-paper'}>
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-28">
        <motion.div variants={fadeUp} initial="hidden" whileInView="show" viewport={{ once: true, margin: '-80px' }}>
          <div className={`flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] ${dark ? 'text-white/55' : 'text-ink/45'}`}>
            <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />{eyebrow}
          </div>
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
    { pr: 'acme/api #412', title: 'Fix race condition in checkout', who: 'PS', steps: ['Opened', 'Approved · 6h 12m', 'Billed $40'], late: false },
    { pr: 'acme/web #431', title: 'Upgrade React to v19', who: 'AM', steps: ['Opened', 'Sent · 9h 05m', 'Credit −$40'], late: true },
  ];
  return (
    <div className="glow-frame rounded-[28px] p-3 sm:p-5">
      <div className="rounded-2xl border border-ink/[0.07] bg-white p-4 shadow-xl shadow-indigo-900/[0.06] sm:p-5">
        <div className="mb-4 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 font-medium">
            <span className="grid h-6 w-6 place-items-center rounded-md bg-ink text-[10px] font-bold text-white">A</span>
            Acme Labs
          </div>
          <span className="text-ink/45">Turnaround <span className="font-semibold text-ink">8 hours</span></span>
        </div>
        <div className="space-y-3">
          {rows.map((row, r) => (
            <div key={row.pr} className="rounded-xl border border-ink/[0.07] p-3.5">
              <div className="flex items-center gap-3">
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[11px] font-bold text-white ${row.late ? 'bg-violet-500' : 'bg-emerald-600'}`}>{row.who}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{row.title}</div>
                  <div className="font-mono text-[11px] text-ink/45">{row.pr}</div>
                </div>
                <motion.span
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.6 + r * 1.2 }}
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${row.late ? 'bg-red-50 text-coral-dark ring-red-600/10' : 'bg-green-50 text-lime-dark ring-green-600/10'}`}
                >
                  {row.late ? 'Late' : 'On time'}
                </motion.span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-1.5">
                {row.steps.map((step, i) => {
                  const last = i === row.steps.length - 1;
                  const color = last ? (row.late ? 'bg-red-50 text-coral-dark' : 'bg-brand-soft text-brand-dark') : 'bg-ink/[0.04] text-ink/60';
                  return (
                    <motion.div
                      key={step}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.6 + r * 1.2 + i * 0.4, duration: 0.35 }}
                      className={`rounded-lg px-2 py-1.5 text-center text-[11px] font-medium leading-tight ${color}`}
                    >
                      {step}
                    </motion.div>
                  );
                })}
              </div>
              <div className="mt-3 h-1 overflow-hidden rounded-full bg-ink/[0.05]">
                <motion.div
                  className={`h-full rounded-full ${row.late ? 'bg-coral' : 'bg-brand'}`}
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
          className="mt-3 flex items-center justify-between rounded-xl bg-ink px-4 py-3 text-white"
        >
          <span className="text-sm text-white/70">This month you pay</span>
          <span className="tabular text-lg font-semibold">$40.00</span>
        </motion.div>
      </div>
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
    <div className="min-h-screen bg-white">
      {/* Hero */}
      <div className="relative overflow-hidden bg-paper">
        <header className="relative mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
          <Logo />
          <nav className="flex items-center gap-1 text-sm" aria-label="Main">
            <a href="#how" className="hidden rounded-full px-3 py-1.5 text-ink/60 hover:text-ink sm:inline">How it works</a>
            <Link to="/academy" className="hidden rounded-full px-3 py-1.5 text-ink/60 hover:text-ink sm:inline">Academy</Link>
            <Link to="/login" className="ml-1 rounded-full bg-ink px-4 py-2 font-medium text-white shadow-sm hover:bg-ink-2">Sign in</Link>
          </nav>
        </header>

        <div className="relative mx-auto max-w-6xl px-4 pb-20 pt-12 text-center sm:px-6 lg:pt-20">
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={0}
            className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs text-ink/60 shadow-sm ring-1 ring-ink/[0.06]">
            <span className="h-1.5 w-1.5 rounded-full bg-brand" /> Senior engineers in India · built on Stripe Billing
          </motion.div>
          <motion.h1 variants={fadeUp} initial="hidden" animate="show" custom={1}
            className="mx-auto mt-6 max-w-4xl text-[clamp(2.6rem,6.5vw,4.6rem)] font-semibold leading-[1.02] tracking-tight">
            Code review, billed
            <span className="block text-ink/35">per pull request.</span>
          </motion.h1>
          <motion.p variants={fadeUp} initial="hidden" animate="show" custom={2}
            className="mx-auto mt-6 max-w-xl text-lg leading-relaxed text-ink/55">
            Stop paying by the hour with no promise on speed. Every PR gets an agreed turnaround. If a review is late,
            it’s credited back on your invoice, automatically.
          </motion.p>
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={3} className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/login" className="rounded-full bg-brand px-6 py-3 font-medium text-white shadow-md shadow-brand/25 transition hover:bg-brand-dark">
              Try the live demo →
            </Link>
            <a href="#how" className="rounded-full bg-white px-6 py-3 font-medium text-ink shadow-sm ring-1 ring-ink/[0.08] transition hover:bg-ink/[0.03]">
              How it works
            </a>
          </motion.div>
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={4}
            className="mx-auto mt-8 inline-flex rounded-full bg-ink/[0.05] p-1 text-[13px]">
            {[['Per PR', 'pricing'], ['8h', 'turnaround'], ['100%', 'credited if late']].map(([v, l], i) => (
              <div key={l} className={`rounded-full px-4 py-1.5 ${i === 0 ? 'bg-white shadow-sm ring-1 ring-ink/[0.06]' : 'text-ink/55'}`}>
                <span className="font-semibold text-ink">{v}</span> {l}
              </div>
            ))}
          </motion.div>
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={5} className="mx-auto mt-12 max-w-2xl text-left">
            <HeroTimeline />
          </motion.div>
        </div>
      </div>

      {/* Problem vs solution */}
      <Section id="why" eyebrow="The problem" title="Hourly review is unpredictable on cost and on speed.">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-3xl border border-ink/[0.07] bg-white p-7 shadow-sm shadow-ink/[0.03]">
            <div className="text-sm font-semibold text-ink/50">Today: hourly contracts</div>
            <ul className="mt-5 space-y-3 text-ink/80">
              {['You don’t know what a review will cost until it’s done', 'No promise on turnaround: PRs wait for days', 'Late work is billed the same as on-time work', 'Timesheets to check every month'].map((t) => (
                <li key={t} className="flex gap-3"><span className="mt-1 text-coral-dark">✕</span>{t}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-3xl bg-ink p-7 text-white">
            <div className="text-sm font-semibold text-sky">CodeGuild: per pull request</div>
            <ul className="mt-5 space-y-3 text-white/85">
              {['A fixed price per PR, agreed up front', 'A contractual turnaround on every review', 'Late reviews are credited back automatically', 'One clear monthly invoice, every PR itemized'].map((t) => (
                <li key={t} className="flex gap-3"><span className="mt-1 text-green-400">✓</span>{t}</li>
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
              className="rounded-3xl border border-ink/[0.07] bg-white p-6 shadow-sm shadow-ink/[0.03]">
              <div className="grid h-8 w-8 place-items-center rounded-lg bg-brand-soft font-mono text-xs font-semibold text-brand">{s.n}</div>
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
              <div className="font-mono text-xs text-sky">stripe.{['subscriptions', 'billing.meterEvents', 'creditNotes'][i]}</div>
              <h3 className="mt-3 text-xl font-semibold">{c.name}</h3>
              <p className="mt-2 text-sm leading-relaxed text-white/70">{c.body}</p>
            </motion.div>
          ))}
        </div>
        <div className="mt-8 overflow-x-auto rounded-3xl border border-white/10 bg-black/30 p-6 font-mono text-xs leading-6 text-white/80 sm:text-sm">
          <div><span className="text-white/40">GitHub</span> pull_request_review.submitted <span className="text-white/40">→</span> clock stops <span className="text-green-400">(on time)</span></div>
          <div><span className="text-white/40">Stripe</span> billing.meterEvents.create(<span className="text-sky">{'{ event_name: "pr_reviewed", identifier: "acme/api#412" }'}</span>)</div>
          <div><span className="text-white/40">Stripe</span> invoice.finalized <span className="text-white/40">→</span> 2 late reviews found</div>
          <div><span className="text-white/40">Stripe</span> creditNotes.create(<span className="text-sky">{'{ lines: [ "Late review: acme/web#431 (1h 05m over)", … ] }'}</span>) <span className="text-red-400">−$80.00</span></div>
        </div>
      </Section>

      {/* Learn & earn */}
      <Section id="learn" eyebrow="Learn & earn" title="Seniors teach and earn. Juniors learn and earn.">
        <div className="grid gap-4 md:grid-cols-3">
          {[
            ['Senior engineers', 'Bring a certified junior onto the first pass of your PRs and choose their share. You stay accountable and submit the final review.'],
            ['Certified juniors', 'Practice on real open-source projects with a mentor, get certified, then earn a guaranteed share of client reviews.'],
            ['Startups', 'Opt in to senior-led teams for faster turnaround. Every review is still signed off by a senior engineer.'],
          ].map(([t, b], i) => (
            <motion.div key={t} variants={fadeUp} initial="hidden" whileInView="show" viewport={{ once: true }} custom={i}
              className="rounded-3xl border border-ink/[0.07] bg-white p-6 shadow-sm shadow-ink/[0.03]">
              <h3 className="text-lg font-semibold">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink/70">{b}</p>
            </motion.div>
          ))}
        </div>
        <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2">
          <Link to="/academy" className="font-semibold text-brand underline-offset-4 hover:underline">Open CodeGuild Academy →</Link>
          <Link to="/roadmap" className="font-semibold text-ink/60 underline-offset-4 hover:underline">See all add-ons →</Link>
        </div>
      </Section>

      {/* CTA */}
      <section className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
        <div className="glow-frame flex flex-col items-start justify-between gap-6 rounded-[2rem] p-8 ring-1 ring-ink/[0.05] sm:flex-row sm:items-center sm:p-12">
          <div>
            <h2 className="text-[clamp(1.6rem,3.5vw,2.4rem)] font-semibold leading-tight tracking-tight">See a late review get credited.</h2>
            <p className="mt-2 text-ink/55">Open a PR in the demo, let the clock run out, and watch the credit appear.</p>
          </div>
          <Link to="/login" className="rounded-full bg-brand px-6 py-3 font-medium text-white shadow-md shadow-brand/25 hover:bg-brand-dark">Open the dashboard →</Link>
        </div>
      </section>

      <footer className="border-t border-ink/[0.06] bg-white">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-2 px-4 py-8 text-sm text-ink/50 sm:flex-row sm:px-6">
          <span>CodeGuild: per-PR code review with a turnaround guarantee.</span>
          <span>Payments in test mode via Stripe.</span>
        </div>
      </footer>
    </div>
  );
}
