import { Link, NavLink, useNavigate } from 'react-router-dom';
import { ROLE_LABEL, useAuth } from '../auth.jsx';
import { motion } from 'framer-motion';
import { duration } from '../lib.js';

export function Logo({ dark = false }) {
  return (
    <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight" aria-label="CodeGuild home">
      <span className={`grid h-8 w-8 place-items-center rounded-[10px] ${dark ? 'bg-white' : 'bg-ink'}`}>
        <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
          <path d="M8 17l5 5 11-12" stroke={dark ? '#0b0d12' : '#ffffff'} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className={`${dark ? 'text-white' : 'text-ink'} ${dark ? '' : 'hidden sm:inline'}`}>CodeGuild</span>
    </Link>
  );
}

export function AppNav() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const link = ({ isActive }) =>
    `whitespace-nowrap rounded-full px-2 py-1.5 text-[13px] font-medium transition sm:px-4 ${isActive ? 'bg-white text-ink shadow-sm ring-1 ring-ink/[0.06]' : 'text-ink/55 hover:text-ink'}`;
  const role = user?.role;
  const reviewerHome = user?.reviewerId ? `/app/reviewers/${user.reviewerId}` : '/app/reviewers';
  return (
    <header className="sticky top-0 z-20 border-b border-ink/[0.06] bg-white/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Logo />
        <div className="flex items-center gap-2">
          <nav className="flex items-center gap-0.5 rounded-full bg-ink/[0.05] p-1" aria-label="Main">
            {(role === 'superadmin' || role === 'client') && <NavLink to="/app" end className={link}>Client</NavLink>}
            {role === 'superadmin' && <NavLink to="/app/reviewers" className={link}>Reviewers</NavLink>}
            {(role === 'senior' || role === 'junior') && <NavLink to={reviewerHome} className={link}>My dashboard</NavLink>}
            <NavLink to="/academy" className={link}>Academy</NavLink>
            <NavLink to="/roadmap" className={link}>Add-ons</NavLink>
          </nav>
          {user ? (
            <div className="flex items-center gap-2">
              <span className="hidden text-right text-xs leading-tight md:block">
                <span className="block font-medium">{user.name}</span>
                <span className="text-ink/45">{ROLE_LABEL[user.role]}</span>
              </span>
              <button type="button" onClick={async () => { await signOut(); navigate('/login'); }}
                className="rounded-full px-3 py-1.5 text-[13px] font-medium text-ink/60 ring-1 ring-ink/10 hover:bg-ink/[0.04] hover:text-ink">
                Sign out
              </button>
            </div>
          ) : (
            <Link to="/login" className="rounded-full bg-ink px-3.5 py-1.5 text-[13px] font-medium text-white">Sign in</Link>
          )}
        </div>
      </div>
    </header>
  );
}

export function StatCard({ label, value, hint, tone = 'default', delay = 0 }) {
  const dark = tone === 'dark';
  const dot = { good: 'bg-lime-dark', bad: 'bg-coral', default: 'bg-brand', dark: 'bg-white/60' }[tone];
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay }}
      className={`rounded-2xl p-4 sm:p-5 ${dark ? 'bg-ink text-white shadow-lg shadow-ink/10' : 'border border-ink/[0.07] bg-white shadow-sm shadow-ink/[0.03]'}`}
    >
      <div className={`flex items-center gap-1.5 text-xs font-medium ${dark ? 'text-white/60' : 'text-ink/55'}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />{label}
      </div>
      <div className="tabular mt-2 text-2xl font-semibold tracking-tight sm:text-[28px]">{value}</div>
      {hint && <div className={`mt-1 text-xs ${dark ? 'text-white/55' : 'text-ink/50'}`}>{hint}</div>}
    </motion.div>
  );
}

/** Page title block: small eyebrow with a blue dot, title, muted subtitle, and actions on the right. */
export function PageHeader({ eyebrow, title, subtitle, children, actions }) {
  return (
    <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
      <div>
        {eyebrow && (
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/45">
            <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />{eyebrow}
          </div>
        )}
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <div className="mt-1.5 text-sm text-ink/50">{subtitle}</div>}
        {children}
      </div>
      {actions}
    </div>
  );
}

/** Status pill; for pending reviews shows a live countdown. */
export function StatusPill({ review, now }) {
  const base = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold tabular';
  if (review.status === 'on_time') {
    return <span className={`${base} bg-green-50 text-lime-dark ring-1 ring-green-600/10`}><Dot className="bg-green-500" />On time</span>;
  }
  if (review.status === 'late') {
    return <span className={`${base} bg-red-50 text-coral-dark ring-1 ring-red-600/10`}><Dot className="bg-coral" />Late by {duration(review.late_by_ms)}</span>;
  }
  if (review.status === 'open') {
    return <span className={`${base} bg-violet-50 text-violet-700 ring-1 ring-violet-600/10`}><Dot className="animate-pulse bg-violet-500" />Waiting for a reviewer</span>;
  }
  if (review.status === 'cancelled') {
    return <span className={`${base} bg-ink/[0.04] text-ink/50 ring-1 ring-ink/[0.06]`}>Closed · not billed</span>;
  }
  if (review.paused) {
    return <span className={`${base} bg-brand-soft text-brand-dark ring-1 ring-brand/10`}><Dot className="bg-brand" />Paused</span>;
  }
  const remaining = review.deadline_at - now;
  if (remaining < 0) {
    return <span className={`${base} bg-coral text-white`}><Dot className="animate-pulse bg-white" />Overdue {duration(remaining)}</span>;
  }
  const urgent = remaining < review.turnaround_ms * 0.25;
  return (
    <span className={`${base} ${urgent ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15' : 'bg-ink/[0.04] text-ink/75 ring-1 ring-ink/[0.06]'}`}>
      <Dot className={`animate-pulse ${urgent ? 'bg-amber-500' : 'bg-brand'}`} />
      {duration(remaining)} left
    </span>
  );
}

function Dot({ className }) {
  return <span className={`h-1.5 w-1.5 rounded-full ${className}`} aria-hidden="true" />;
}

export function Button({ children, variant = 'primary', className = '', ...props }) {
  const variants = {
    primary: 'bg-ink text-white shadow-sm hover:bg-ink-2',
    accent: 'bg-brand text-white shadow-sm shadow-brand/20 hover:bg-brand-dark',
    ghost: 'border border-ink/10 bg-white text-ink shadow-sm hover:bg-ink/[0.03]',
    subtle: 'text-ink/60 hover:bg-ink/[0.05] hover:text-ink',
  };
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Card({ title, action, children, className = '' }) {
  return (
    <section className={`overflow-hidden rounded-2xl border border-ink/[0.07] bg-white shadow-sm shadow-ink/[0.03] ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-ink/[0.06] px-4 py-3.5 sm:px-5">
          <h2 className="text-sm font-semibold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function ErrorBanner({ error }) {
  if (!error) return null;
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-coral-dark">
      {error}
    </div>
  );
}

export function Loading() {
  return (
    <div className="grid min-h-[40vh] place-items-center text-sm text-ink/50" role="status">
      Loading…
    </div>
  );
}
