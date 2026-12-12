import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { AppNav, Button, Card, ErrorBanner, Loading, StatCard } from '../components/ui.jsx';
import { api, money, usePolling } from '../lib.js';
import { AcademyTabs, Field, MiniProgress, StudentStatus, inputClass } from './academyUi.jsx';

const STEPS = [
  ['Enrol', 'Pay the course fee once through Stripe Checkout. A senior engineer becomes your mentor.'],
  ['Learn', 'Short lessons on Git, pull requests, reading code, code review, tests and CI.'],
  ['Contribute', 'Open real pull requests on open-source projects. Your mentor reviews each one before maintainers do.'],
  ['Certify and earn', 'Once your PRs are merged, pass a final review graded by a senior. You become a junior reviewer on paid client reviews.'],
];

export function EnrolForm({ course, stripeConfigured, initial = {}, compact = false }) {
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: initial.name ?? '', githubLogin: initial.githubLogin ?? '', email: initial.email ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api('/academy/enroll', { method: 'POST', body: form });
      if (r.checkoutUrl) window.location.assign(r.checkoutUrl);
      else navigate(`/academy/students/${r.student.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      {!compact && (
        <>
          <Field label="Your name"><input required value={form.name} onChange={set('name')} className={inputClass} placeholder="Neha Gupta" autoComplete="name" /></Field>
          <Field label="GitHub username" hint="your pull requests are checked against it">
            <input required value={form.githubLogin} onChange={set('githubLogin')} className={`${inputClass} font-mono`} placeholder="neha-learns" autoComplete="username" spellCheck={false} />
          </Field>
          <Field label="Email" hint="optional, for the receipt"><input type="email" value={form.email} onChange={set('email')} className={inputClass} placeholder="you@example.com" autoComplete="email" /></Field>
        </>
      )}
      <Button type="submit" variant="accent" disabled={busy} className="w-full !py-2.5">
        {busy ? 'Starting…' : stripeConfigured ? `Pay ${money(course.fee_cents, course.currency)} and enrol` : 'Enrol (free in demo mode)'}
      </Button>
      <p className="text-xs leading-relaxed text-ink/55">
        {stripeConfigured
          ? <>You’ll pay on Stripe Checkout. In test mode, use card <span className="font-mono">4242 4242 4242 4242</span>, any future expiry date, any CVC.</>
          : 'Stripe is not configured on this server, so enrolment skips payment.'}
      </p>
      <ErrorBanner error={error} />
    </form>
  );
}

export default function Academy() {
  const { data, error } = usePolling('/academy/overview', 5000);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [returnNote, setReturnNote] = useState(null);

  // Coming back from Stripe Checkout.
  useEffect(() => {
    const student = params.get('student');
    if (!student) return;
    if (params.get('cancelled')) {
      setReturnNote('Payment was cancelled. You can try again whenever you’re ready.');
      setParams({}, { replace: true });
      return;
    }
    const sessionId = params.get('session_id');
    setReturnNote('Confirming your payment with Stripe…');
    api(`/academy/students/${student}/confirm-payment`, { method: 'POST', body: { sessionId } })
      .then(() => navigate(`/academy/students/${student}`, { replace: true }))
      .catch((e) => setReturnNote(e.message));
  }, [params, setParams, navigate]);

  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/45"><span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />CodeGuild Academy</div>
          <AcademyTabs />
        </div>
        {returnNote && <div role="status" className="rounded-xl border border-ink/10 bg-white px-4 py-3 text-sm">{returnNote}</div>}
        <ErrorBanner error={error} />
        {!data ? <Loading /> : (
          <>
            <section className="grid gap-8 lg:grid-cols-[1.4fr_1fr] lg:items-start">
              <div>
                <h1 className="text-[clamp(2rem,4.5vw,3.3rem)] font-semibold leading-[1.04] tracking-tight">
                  Learn on real open source. Get certified. Earn on paid reviews.
                </h1>
                <p className="mt-4 max-w-2xl text-lg text-ink/70">
                  A guided track for students and new developers. Practise on real open-source projects with a senior
                  mentor reviewing every pull request. Once certified, join paid client reviews as a junior helper and
                  get a guaranteed share of the payout.
                </p>
                <div className="mt-5 flex flex-wrap gap-2 text-xs">
                  <span className="rounded-full bg-brand px-3 py-1 font-semibold text-white">{money(data.course.fee_cents, data.course.currency)} one-time</span>
                  <span className="rounded-full bg-white px-3 py-1 font-semibold ring-1 ring-ink/[0.08]">{data.course.lessons.length} lessons</span>
                  <span className="rounded-full bg-white px-3 py-1 font-semibold ring-1 ring-ink/[0.08]">{data.course.merges_required} merged open-source PRs</span>
                  <span className="rounded-full bg-white px-3 py-1 font-semibold ring-1 ring-ink/[0.08]">Final review graded by a senior</span>
                </div>
              </div>
              <Card title="Enrol now">
                <div className="p-4 sm:p-5">
                  <EnrolForm course={data.course} stripeConfigured={data.stripeConfigured} />
                </div>
              </Card>
            </section>

            <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map(([title, body], i) => (
                <motion.div key={title} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}
                  className={`rounded-2xl p-5 ${i === 3 ? 'bg-ink text-white shadow-lg shadow-ink/10' : 'border border-ink/[0.07] bg-white shadow-sm shadow-ink/[0.03]'}`}>
                  <div className={`text-xs font-semibold ${i === 3 ? 'text-sky' : 'text-brand'}`}>Step {i + 1}</div>
                  <h2 className="mt-1 text-lg font-semibold">{title}</h2>
                  <p className={`mt-1 text-sm leading-relaxed ${i === 3 ? 'text-white/70' : 'text-ink/65'}`}>{body}</p>
                </motion.div>
              ))}
            </section>

            <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <StatCard label="Students" value={data.stats.students} hint="paid enrolments" />
              <StatCard label="Certified" value={data.stats.certified} tone="good" hint="now junior reviewers" />
              <StatCard label="PRs merged" value={data.stats.merged} hint="into open-source projects" />
              <StatCard label="Course revenue" value={money(data.stats.revenue_cents, data.course.currency)} tone="dark" hint="via Stripe Checkout" />
              <StatCard label="Paid to mentors" value={money(data.stats.mentor_payouts_cents, data.course.currency)} hint={`${money(data.course.mentor_review_fee_cents, data.course.currency)} per PR review`} />
            </section>

            <section className="grid gap-5 lg:grid-cols-2">
              <Card title="Who wins" className="p-0">
                <ul className="divide-y divide-ink/5 text-sm">
                  {[
                    ['Students', 'Real experience, a public portfolio of merged PRs, a certificate, and a path to paid work.'],
                    ['Senior mentors', `Paid to teach: ${money(data.course.mentor_review_fee_cents, data.course.currency)} per PR review and ${money(data.course.mentor_assessment_fee_cents, data.course.currency)} per final assessment. Later, trusted helpers on their own reviews.`],
                    ['Clients', 'More reviewers available. Every review is still signed off by a senior, under the same turnaround guarantee.'],
                    ['Open source', 'A steady stream of well-reviewed contributions from newcomers.'],
                  ].map(([t, b]) => (
                    <li key={t} className="px-4 py-3 sm:px-5"><span className="font-semibold">{t}.</span> <span className="text-ink/65">{b}</span></li>
                  ))}
                </ul>
              </Card>
              <Card title="Safeguards" className="p-0">
                <ul className="divide-y divide-ink/5 text-sm">
                  {[
                    'Merges are checked on GitHub: the pull request must be merged and opened by the student’s own account.',
                    'Only certified juniors join client reviews, and only when the client opts in.',
                    'A junior’s review never stops the turnaround clock. Only the senior’s review counts.',
                    'Late reviews pay nothing to the senior or the junior, so seniors pick reliable helpers.',
                    'No job guarantee: certification makes you eligible for paid work.',
                  ].map((t) => <li key={t} className="px-4 py-3 text-ink/70 sm:px-5">{t}</li>)}
                </ul>
              </Card>
            </section>

            {data.students.length > 0 && (
              <Card title="Recent students" action={<Link to="/academy/students" className="text-sm font-semibold hover:underline">All students →</Link>}>
                <StudentTable students={data.students.slice(0, 5)} />
              </Card>
            )}
          </>
        )}
      </main>
    </>
  );
}

export function StudentTable({ students }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-ink/50">
          <tr>
            <th className="px-5 py-2 font-medium">Student</th>
            <th className="px-4 py-2 font-medium">Mentor</th>
            <th className="px-4 py-2 font-medium">Progress</th>
            <th className="px-4 py-2 font-medium">Status</th>
            <th className="px-5 py-2" />
          </tr>
        </thead>
        <tbody>
          {students.map((s) => (
            <tr key={s.id} className="border-t border-ink/5">
              <td className="px-5 py-3">
                <div className="font-medium">{s.name}</div>
                <div className="font-mono text-xs text-ink/50">@{s.github_login}</div>
              </td>
              <td className="px-4 py-3 text-ink/70">{s.mentor?.name ?? 'n/a'}</td>
              <td className="px-4 py-3"><MiniProgress progress={s.progress} /></td>
              <td className="px-4 py-3"><StudentStatus status={s.status} /></td>
              <td className="px-5 py-3 text-right"><Link to={`/academy/students/${s.id}`} className="font-semibold hover:underline">Open →</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
