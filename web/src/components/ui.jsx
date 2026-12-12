import { Link, NavLink } from 'react-router-dom';
import { motion } from 'framer-motion';
import { duration } from '../lib.js';

export function Logo({ dark = false }) {
  return (
    <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight" aria-label="CodeGuild home">
      <span className={`grid h-8 w-8 place-items-center rounded-lg ${dark ? 'bg-lime' : 'bg-ink'}`}>
        <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
          <path d="M8 17l5 5 11-12" stroke={dark ? '#0a0f1c' : '#b8f55a'} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className={`${dark ? 'text-white' : 'text-ink'} ${dark ? '' : 'hidden sm:inline'}`}>CodeGuild</span>
    </Link>
  );
}

export function AppNav() {
  const link = ({ isActive }) =>
    `whitespace-nowrap rounded-full px-2.5 py-1.5 text-sm font-medium transition sm:px-3.5 ${isActive ? 'bg-ink text-white' : 'text-ink/70 hover:bg-ink/5 hover:text-ink'}`;
  return (
    <header className="sticky top-0 z-20 border-b border-ink/10 bg-paper/85 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Logo />
        <nav className="flex items-center gap-1" aria-label="Main">
          <NavLink to="/app" end className={link}>Client</NavLink>
          <NavLink to="/app/reviewers" className={link}>Reviewers</NavLink>
          <NavLink to="/roadmap" className={link}>Add-ons</NavLink>
        </nav>
      </div>
    </header>
  );
}

export function StatCard({ label, value, hint, tone = 'default', delay = 0 }) {
  const tones = {
    default: 'bg-white',
    good: 'bg-lime/25',
    bad: 'bg-coral/15',
    dark: 'bg-ink text-white',
  };
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay }}
      className={`rounded-2xl border border-ink/10 p-4 ${tones[tone]}`}
    >
      <div className={`text-xs font-medium uppercase tracking-wide ${tone === 'dark' ? 'text-white/60' : 'text-ink/55'}`}>{label}</div>
      <div className="tabular mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{value}</div>
      {hint && <div className={`mt-1 text-xs ${tone === 'dark' ? 'text-white/60' : 'text-ink/55'}`}>{hint}</div>}
    </motion.div>
  );
}

/** Status pill; for pending reviews shows a live countdown. */
export function StatusPill({ review, now }) {
  const base = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold tabular';
  if (review.status === 'on_time') {
    return <span className={`${base} bg-lime/40 text-lime-dark`}><Dot className="bg-lime-dark" />On time</span>;
  }
  if (review.status === 'late') {
    return <span className={`${base} bg-coral/15 text-coral-dark`}><Dot className="bg-coral-dark" />Late by {duration(review.late_by_ms)}</span>;
  }
  if (review.status === 'cancelled') {
    return <span className={`${base} bg-ink/5 text-ink/50`}>Closed · not billed</span>;
  }
  if (review.paused) {
    return <span className={`${base} bg-sky/25 text-sky-900`}><Dot className="bg-sky-700" />Paused</span>;
  }
  const remaining = review.deadline_at - now;
  if (remaining < 0) {
    return <span className={`${base} bg-coral text-white`}><Dot className="animate-pulse bg-white" />Overdue {duration(remaining)}</span>;
  }
  const urgent = remaining < review.turnaround_ms * 0.25;
  return (
    <span className={`${base} ${urgent ? 'bg-amber-100 text-amber-800' : 'bg-ink/5 text-ink/80'}`}>
      <Dot className={`animate-pulse ${urgent ? 'bg-amber-500' : 'bg-ink/60'}`} />
      {duration(remaining)} left
    </span>
  );
}

function Dot({ className }) {
  return <span className={`h-1.5 w-1.5 rounded-full ${className}`} aria-hidden="true" />;
}

export function Button({ children, variant = 'primary', className = '', ...props }) {
  const variants = {
    primary: 'bg-ink text-white hover:bg-ink-2',
    lime: 'bg-lime text-ink hover:brightness-95',
    ghost: 'border border-ink/15 bg-white text-ink hover:bg-ink/5',
    subtle: 'text-ink/70 hover:bg-ink/5 hover:text-ink',
  };
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Card({ title, action, children, className = '' }) {
  return (
    <section className={`rounded-2xl border border-ink/10 bg-white ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-ink/10 px-4 py-3 sm:px-5">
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
    <div role="alert" className="rounded-xl border border-coral/40 bg-coral/10 px-4 py-3 text-sm text-coral-dark">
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
