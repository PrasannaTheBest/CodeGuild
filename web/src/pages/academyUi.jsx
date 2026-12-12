import { NavLink } from 'react-router-dom';

/** Shared bits for the academy pages. */

export function AcademyTabs() {
  const link = ({ isActive }) =>
    `whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-medium transition ${isActive ? 'bg-white text-ink shadow-sm ring-1 ring-ink/[0.06]' : 'text-ink/55 hover:text-ink'}`;
  return (
    <nav className="flex w-fit flex-wrap gap-0.5 rounded-full bg-ink/[0.05] p-1" aria-label="Academy">
      <NavLink to="/academy" end className={link}>Overview</NavLink>
      <NavLink to="/academy/students" className={link}>Students</NavLink>
      <NavLink to="/academy/mentor" className={link}>Mentor desk</NavLink>
    </nav>
  );
}

const STUDENT_STATUS = {
  pending_payment: ['Awaiting payment', 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15'],
  enrolled: ['Learning', 'bg-brand-soft text-brand-dark ring-1 ring-brand/10'],
  certified: ['Certified junior', 'bg-green-50 text-lime-dark ring-1 ring-green-600/10'],
};

const PR_STATUS = {
  submitted: ['Waiting for mentor', 'bg-ink/[0.04] text-ink/75 ring-1 ring-ink/[0.06]'],
  changes_requested: ['Changes requested', 'bg-red-50 text-coral-dark ring-1 ring-red-600/10'],
  approved: ['Approved · waiting for merge', 'bg-brand-soft text-brand-dark ring-1 ring-brand/10'],
  merged: ['Merged', 'bg-green-50 text-lime-dark ring-1 ring-green-600/10'],
};

const pill = 'inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold';

export function StudentStatus({ status }) {
  const [label, tone] = STUDENT_STATUS[status] ?? [status, 'bg-ink/5'];
  return <span className={`${pill} ${tone}`}>{label}</span>;
}

export function PrStatus({ status }) {
  const [label, tone] = PR_STATUS[status] ?? [status, 'bg-ink/5'];
  return <span className={`${pill} ${tone}`}>{label}</span>;
}

export function Bar({ value, max, tone = 'bg-brand', label }) {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="h-2 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label}>
      <div className={`h-full rounded-full ${tone} transition-all duration-500`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function MiniProgress({ progress }) {
  return (
    <div className="grid min-w-[150px] gap-1.5 text-[11px] text-ink/55">
      <div className="flex items-center gap-2"><span className="w-14">Lessons</span><div className="flex-1"><Bar value={progress.lessons_done} max={progress.lessons_total} label="Lessons" /></div><span className="tabular w-8 text-right">{progress.lessons_done}/{progress.lessons_total}</span></div>
      <div className="flex items-center gap-2"><span className="w-14">Merged</span><div className="flex-1"><Bar value={progress.merged} max={progress.merges_required} tone="bg-lime-dark" label="Merged pull requests" /></div><span className="tabular w-8 text-right">{progress.merged}/{progress.merges_required}</span></div>
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      {hint && <span className="ml-1 text-ink/45">{hint}</span>}
      <div className="mt-1">{children}</div>
    </label>
  );
}

export const inputClass = 'w-full rounded-xl border border-ink/10 bg-white px-3 py-2 text-sm shadow-sm shadow-ink/[0.02] placeholder:text-ink/35 focus:border-brand/50 focus:outline-none focus:ring-2 focus:ring-brand/15';
