import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AppNav, Button, Card, ErrorBanner, Loading } from '../components/ui.jsx';
import { api, money, timeAgo, usePolling, useNow } from '../lib.js';
import { EnrolForm, StudentTable } from './Academy.jsx';
import { AcademyTabs, Bar, PrStatus, StudentStatus, inputClass } from './academyUi.jsx';

function Requirement({ done, label, value, max, children }) {
  return (
    <div className="rounded-2xl border border-ink/[0.07] bg-white p-4 shadow-sm shadow-ink/[0.03]">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-semibold">{label}</span>
        <span className={`tabular text-xs font-semibold ${done ? 'text-lime-dark' : 'text-ink/55'}`}>{done ? 'Done' : max != null ? `${value}/${max}` : ''}</span>
      </div>
      {max != null && <div className="mt-3"><Bar value={value} max={max} label={label} /></div>}
      {children}
    </div>
  );
}

function Lesson({ lesson, done, onComplete, disabled }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="border-t border-ink/5 first:border-t-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-ink/[0.02] sm:px-5">
        <span className={`grid h-6 w-6 flex-none place-items-center rounded-full text-xs font-bold ${done ? 'bg-brand text-white' : 'border border-ink/20 text-ink/40'}`} aria-hidden="true">{done ? '✓' : ''}</span>
        <span className="flex-1">
          <span className="block font-medium">{lesson.title}</span>
          <span className="block text-xs text-ink/55">{lesson.minutes} min · {lesson.summary}</span>
        </span>
        <span className="text-ink/40" aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="space-y-3 px-4 pb-4 pl-[3.25rem] text-sm sm:px-5 sm:pl-[3.5rem]">
              <ul className="list-disc space-y-1 pl-4 text-ink/75">{lesson.points.map((p) => <li key={p}>{p}</li>)}</ul>
              <div className="rounded-xl bg-paper px-3 py-2"><span className="font-semibold">Checkpoint:</span> <span className="text-ink/70">{lesson.checkpoint}</span></div>
              {!done && <Button variant="accent" onClick={onComplete} disabled={disabled}>Mark lesson complete</Button>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

function TaskRow({ task, studentId, disabled, onSubmitted }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/academy/students/${studentId}/contributions`, { method: 'POST', body: { taskId: task.id, prUrl: url } });
      setUrl('');
      onSubmitted();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="border-t border-ink/5 px-4 py-3 first:border-t-0 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-medium">{task.title}</div>
          <div className="mt-0.5 text-xs text-ink/55">
            <span className="font-mono">{task.repo}</span> · <span className="capitalize">{task.difficulty}</span> ·{' '}
            <a href={task.url} target="_blank" rel="noreferrer" className="font-semibold text-ink hover:underline">Find the issue ↗</a>
          </div>
        </div>
      </div>
      <form onSubmit={submit} className="mt-2 flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor={`pr-${task.id}`}>Pull request link for {task.title}</label>
        <input id={`pr-${task.id}`} value={url} onChange={(e) => setUrl(e.target.value)} disabled={disabled} required
          placeholder={`https://github.com/${task.repo}/pull/123`} className={`${inputClass} font-mono text-xs`} spellCheck={false} />
        <Button type="submit" variant="primary" disabled={disabled || busy} className="flex-none">Submit PR</Button>
      </form>
      {error && <p className="mt-1 text-xs text-coral-dark" role="alert">{error}</p>}
    </li>
  );
}

function StudentWorkspace({ id }) {
  const { data, error, offset, reload } = usePolling(`/academy/students/${id}`, 3000);
  const overview = usePolling('/academy/overview', 15000);
  const now = useNow(offset);
  const [actionError, setActionError] = useState(null);

  if (!data || !overview.data) return <><ErrorBanner error={error || overview.error} />{!(error || overview.error) && <Loading />}</>;
  const { student, contributions } = data;
  const { course, tasks, stripeConfigured } = overview.data;
  const p = student.progress;
  const locked = student.status === 'pending_payment';
  const done = new Set(data.lessons.filter((l) => l.completed_at).map((l) => l.id));

  const act = async (path, body) => {
    setActionError(null);
    try {
      await api(path, { method: 'POST', body });
      await reload();
    } catch (e) {
      setActionError(e.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
        <div>
          <div className="text-sm text-ink/55">Student workspace</div>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">{student.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink/60">
            <a href={`https://github.com/${student.github_login}`} target="_blank" rel="noreferrer" className="font-mono hover:underline">@{student.github_login}</a>
            <span>· mentor {student.mentor?.name ?? 'n/a'}</span>
            <StudentStatus status={student.status} />
            {student.paid_at && <span className="text-xs">· paid {money(student.fee_cents, student.currency)} {student.paid_with === 'stripe' ? 'via Stripe' : '(demo)'}</span>}
          </div>
        </div>
      </div>

      <ErrorBanner error={actionError || error} />

      {locked && (
        <Card title="Finish enrolment">
          <div className="grid gap-4 p-4 sm:p-5 md:grid-cols-[1fr_320px] md:items-center">
            <p className="text-sm text-ink/70">Your place is saved. Pay the course fee to unlock the lessons and the task board. If you just paid, this page updates by itself within a few seconds.</p>
            <EnrolForm compact course={course} stripeConfigured={stripeConfigured} initial={{ name: student.name, githubLogin: student.github_login, email: student.email ?? '' }} />
          </div>
        </Card>
      )}

      {student.status === 'certified' && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col justify-between gap-4 rounded-3xl bg-ink p-6 text-white shadow-lg shadow-ink/10 sm:flex-row sm:items-center">
          <div>
            <div className="text-sm font-semibold text-sky">Certified by {student.certified_by?.name}</div>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight">You’re a CodeGuild junior reviewer.</h2>
            <p className="mt-1 text-sm text-white/70">Seniors can now add you to paid client reviews, with a guaranteed share of the payout.{student.final_feedback ? ` Mentor’s note: “${student.final_feedback}”` : ''}</p>
          </div>
          {student.reviewer_id && <Link to={`/app/reviewers/${student.reviewer_id}`} className="flex-none rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-ink hover:bg-white/90">Open my reviewer page →</Link>}
        </motion.div>
      )}

      <section aria-label="Certification progress" className="grid gap-3 md:grid-cols-3">
        <Requirement label="Lessons" value={p.lessons_done} max={p.lessons_total} done={p.lessons_done >= p.lessons_total} />
        <Requirement label="Merged open-source PRs" value={p.merged} max={p.merges_required} done={p.merged >= p.merges_required} />
        <Requirement label="Final assessment" done={p.certified}>
          <p className="mt-2 text-sm text-ink/60">
            {p.certified ? 'Passed.' : p.eligible_for_assessment ? 'Ready: your mentor will grade a final review task.' : 'Unlocks after the lessons and merged PRs.'}
          </p>
          {!p.certified && student.final_feedback && <p className="mt-2 rounded-xl bg-coral/10 px-3 py-2 text-xs text-coral-dark">Not yet: “{student.final_feedback}”</p>}
        </Requirement>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={`Lessons · ${p.lessons_done}/${p.lessons_total}`} className={locked ? 'opacity-60' : ''}>
          <ul>
            {course.lessons.map((l) => (
              <Lesson key={l.id} lesson={l} done={done.has(l.id)} disabled={locked}
                onComplete={() => act(`/academy/students/${student.id}/lessons/${l.id}/complete`)} />
            ))}
          </ul>
        </Card>

        <div className="space-y-5">
          {!p.certified && (
            <Card title="Task board: real open-source work" className={locked ? 'opacity-60' : ''}>
              <p className="border-b border-ink/5 px-4 py-2 text-xs text-ink/55 sm:px-5">Pick a task, open a pull request from your GitHub account, then paste its link here. Your mentor reviews it first.</p>
              <ul>{tasks.map((t) => <TaskRow key={t.id} task={t} studentId={student.id} disabled={locked} onSubmitted={reload} />)}</ul>
            </Card>
          )}

          <Card title={`My pull requests · ${contributions.length}`}>
            {contributions.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-ink/55">Nothing submitted yet.</p>
            ) : (
              <ul>
                {contributions.map((c) => (
                  <li key={c.id} className="border-t border-ink/5 px-4 py-3 first:border-t-0 sm:px-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <a href={c.pr_url} target="_blank" rel="noreferrer" className="font-mono text-xs font-semibold hover:underline">{c.pr_url.replace('https://github.com/', '')}</a>
                        <div className="text-sm">{c.task_title}</div>
                        <div className="text-xs text-ink/50">submitted {timeAgo(c.submitted_at, now)}{c.merge_source === 'github' ? ' · merge verified on GitHub' : ''}</div>
                      </div>
                      <PrStatus status={c.status} />
                    </div>
                    {c.feedback && <p className="mt-2 rounded-xl bg-paper px-3 py-2 text-sm"><span className="font-semibold">{c.mentor_name}:</span> {c.feedback}</p>}
                    {c.status === 'changes_requested' && (
                      <Button variant="ghost" className="mt-2 !py-1.5 text-xs" onClick={() => act(`/academy/contributions/${c.id}/resubmit`, { studentId: student.id })}>I pushed the changes: review again</Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function AcademyStudent() {
  const { id } = useParams();
  const list = usePolling(id ? null : '/academy/overview', 5000);
  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/45"><span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />CodeGuild Academy</div>
          <AcademyTabs />
        </div>
        {id ? <StudentWorkspace key={id} id={id} /> : (
          <>
            <h1 className="text-3xl font-semibold tracking-tight">Students</h1>
            <ErrorBanner error={list.error} />
            {!list.data ? <Loading /> : list.data.students.length === 0 ? (
              <Card><p className="px-5 py-10 text-center text-sm text-ink/55">No students yet. <Link to="/academy" className="font-semibold underline">Enrol the first one →</Link></p></Card>
            ) : (
              <Card><StudentTable students={list.data.students} /></Card>
            )}
          </>
        )}
      </main>
    </>
  );
}
