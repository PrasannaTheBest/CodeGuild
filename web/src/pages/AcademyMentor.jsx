import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AppNav, Button, Card, ErrorBanner, Loading, StatCard } from '../components/ui.jsx';
import { api, money, timeAgo, usePolling, useNow } from '../lib.js';
import { AcademyTabs, Field, MiniProgress, PrStatus, inputClass } from './academyUi.jsx';

function QueueItem({ c, mentorId, demoMode, now, reload }) {
  const [feedback, setFeedback] = useState('');
  const [note, setNote] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const run = async (path, body) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const r = await api(path, { method: 'POST', body });
      if (r.verified === false) setNote(`Not verified: ${r.reason}.`);
      setFeedback('');
      await reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="border-t border-ink/5 px-4 py-4 first:border-t-0 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-sm font-semibold">{c.student_name} <span className="font-mono text-xs font-normal text-ink/50">@{c.student_login}</span></div>
          <div className="text-sm text-ink/70">{c.task_title}</div>
          <a href={c.pr_url} target="_blank" rel="noreferrer" className="font-mono text-xs font-semibold hover:underline">{c.pr_url.replace('https://github.com/', '')} ↗</a>
          <span className="text-xs text-ink/45"> · {timeAgo(c.submitted_at, now)}</span>
        </div>
        <PrStatus status={c.status} />
      </div>

      {c.status === 'submitted' && (
        <div className="mt-3 space-y-2">
          <label className="sr-only" htmlFor={`fb-${c.id}`}>Feedback for {c.student_name}</label>
          <textarea id={`fb-${c.id}`} rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} className={inputClass}
            placeholder="Feedback for the student (required when requesting changes)" />
          <div className="flex flex-wrap gap-2">
            <Button variant="accent" disabled={busy} onClick={() => run(`/academy/contributions/${c.id}/review`, { mentorId, decision: 'approve', feedback })}>Approve</Button>
            <Button variant="ghost" disabled={busy} onClick={() => run(`/academy/contributions/${c.id}/review`, { mentorId, decision: 'changes', feedback })}>Request changes</Button>
          </div>
        </div>
      )}

      {c.status === 'approved' && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="primary" disabled={busy} onClick={() => run(`/academy/contributions/${c.id}/verify`)}>Check merge on GitHub</Button>
          {demoMode && <Button variant="subtle" disabled={busy} onClick={() => run(`/academy/contributions/${c.id}/mark-merged`, { mentorId })}>Mark merged (demo)</Button>}
          <span className="text-xs text-ink/50">Counts once the maintainers merge it.</span>
        </div>
      )}
      {note && <p className="mt-2 text-xs text-amber-800" role="status">{note}</p>}
      {error && <p className="mt-2 text-xs text-coral-dark" role="alert">{error}</p>}
    </li>
  );
}

function Candidate({ s, mentorId, reload }) {
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState(null);
  const grade = async (passed) => {
    setError(null);
    try {
      await api(`/academy/students/${s.id}/assess`, { method: 'POST', body: { mentorId, passed, feedback } });
      await reload();
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <li className="border-t border-ink/5 px-4 py-4 first:border-t-0 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to={`/academy/students/${s.id}`} className="font-semibold hover:underline">{s.name}</Link>
          <div className="font-mono text-xs text-ink/50">@{s.github_login}</div>
        </div>
        <MiniProgress progress={s.progress} />
      </div>
      <p className="mt-2 text-xs text-ink/60">Final task: review a real pull request with planted issues. Grade it, then pass or fail.</p>
      <label className="sr-only" htmlFor={`as-${s.id}`}>Assessment notes for {s.name}</label>
      <textarea id={`as-${s.id}`} rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} className={`${inputClass} mt-2`} placeholder="Notes for the student" />
      <div className="mt-2 flex gap-2">
        <Button variant="accent" onClick={() => grade(true)}>Pass and certify</Button>
        <Button variant="ghost" onClick={() => grade(false)}>Not yet</Button>
      </div>
      {error && <p className="mt-2 text-xs text-coral-dark" role="alert">{error}</p>}
    </li>
  );
}

function AddTask({ mentorId, onAdded }) {
  const [form, setForm] = useState({ repo: '', title: '', url: '', difficulty: 'beginner' });
  const [error, setError] = useState(null);
  const [ok, setOk] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setOk(false);
    try {
      await api('/academy/tasks', { method: 'POST', body: { ...form, mentorId } });
      setForm({ repo: '', title: '', url: '', difficulty: 'beginner' });
      setOk(true);
      onAdded();
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3 p-4 sm:p-5">
      <Field label="Repository"><input required value={form.repo} onChange={set('repo')} className={`${inputClass} font-mono`} placeholder="owner/name" /></Field>
      <Field label="Task"><input required value={form.title} onChange={set('title')} className={inputClass} placeholder="Fix the broken link in the docs" /></Field>
      <Field label="Issue link"><input required type="url" value={form.url} onChange={set('url')} className={`${inputClass} font-mono text-xs`} placeholder="https://github.com/owner/name/issues/1" /></Field>
      <Field label="Difficulty">
        <select value={form.difficulty} onChange={set('difficulty')} className={inputClass}>
          <option value="beginner">Beginner</option>
          <option value="intermediate">Intermediate</option>
        </select>
      </Field>
      <Button type="submit" variant="primary">Add to the task board</Button>
      {ok && <p className="text-xs text-lime-dark" role="status">Added.</p>}
      {error && <p className="text-xs text-coral-dark" role="alert">{error}</p>}
    </form>
  );
}

export default function AcademyMentor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const overview = usePolling('/academy/overview', 10000);
  const mentors = overview.data?.mentors ?? [];
  const mentorId = Number(id ?? mentors[0]?.id) || null;
  const { data, error, offset, reload } = usePolling(mentorId ? `/academy/mentors/${mentorId}` : null, 3000);
  const now = useNow(offset);
  const cur = overview.data?.course.currency ?? 'usd';

  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/45"><span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />CodeGuild Academy</div>
          <AcademyTabs />
        </div>
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <div className="text-sm text-ink/55">Mentor desk</div>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">{data?.mentor.name ?? 'Mentors'}</h1>
            <p className="mt-1 text-sm text-ink/60">Review students’ open-source pull requests, confirm merges and grade final assessments.</p>
          </div>
          {mentors.length > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-ink/60">Mentor</span>
              <select value={mentorId ?? ''} onChange={(e) => navigate(`/academy/mentor/${e.target.value}`)} className="rounded-full border border-ink/10 bg-white px-3 py-2 font-medium shadow-sm">
                {mentors.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
          )}
        </div>

        <ErrorBanner error={error || overview.error} />
        {!data ? <Loading /> : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Earned mentoring" value={money(data.stats.earned_cents, cur)} tone="dark" hint="paid from course fees" />
              <StatCard label="PR reviews" value={data.stats.reviews} hint={`${money(overview.data.course.mentor_review_fee_cents, cur)} each`} />
              <StatCard label="Assessments" value={data.stats.assessments} hint={`${money(overview.data.course.mentor_assessment_fee_cents, cur)} each`} />
              <StatCard label="Mentees" value={data.stats.mentees} tone="good" hint="assigned students" />
            </div>

            <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
              <div className="space-y-5">
                <Card title={`Review queue · ${data.queue.length}`}>
                  {data.queue.length === 0 ? (
                    <p className="px-5 py-10 text-center text-sm text-ink/55">No pull requests waiting. Students submit them from their workspace.</p>
                  ) : (
                    <ul>{data.queue.map((c) => <QueueItem key={c.id} c={c} mentorId={mentorId} demoMode={overview.data.demoMode} now={now} reload={reload} />)}</ul>
                  )}
                </Card>
                <Card title="Recently finished">
                  {data.recent.length === 0 ? <p className="px-5 py-6 text-center text-sm text-ink/55">Nothing yet.</p> : (
                    <ul>
                      {data.recent.map((c) => (
                        <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/5 px-4 py-3 text-sm first:border-t-0 sm:px-5">
                          <span><span className="font-medium">{c.student_name}</span> · <span className="font-mono text-xs">{c.pr_url.replace('https://github.com/', '')}</span></span>
                          <PrStatus status={c.status} />
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
              <div className="space-y-5">
                <Card title={`Ready for final assessment · ${data.candidates.length}`}>
                  {data.candidates.length === 0 ? (
                    <p className="px-5 py-8 text-center text-sm text-ink/55">Students appear here after all lessons and {overview.data.course.merges_required} merged PRs.</p>
                  ) : (
                    <ul>{data.candidates.map((s) => <Candidate key={s.id} s={s} mentorId={mentorId} reload={reload} />)}</ul>
                  )}
                </Card>
                <Card title="Add a task to the board"><AddTask mentorId={mentorId} onAdded={overview.reload} /></Card>
              </div>
            </div>
          </>
        )}
      </main>
    </>
  );
}
