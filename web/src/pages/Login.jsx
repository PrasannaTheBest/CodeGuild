import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Logo } from '../components/ui.jsx';
import { api } from '../lib.js';
import { homeFor, useAuth } from '../auth.jsx';

const SLOTS = [
  { role: 'superadmin', title: 'Super admin', blurb: 'Register to see everything: the client dashboard plus every senior and junior dashboard.', icon: '★' },
  { role: 'client', title: 'Client', blurb: 'Post projects with your own price and submission deadline, and see billing and credits.', icon: 'C' },
  { role: 'senior', title: 'Senior dev', blurb: 'Pick projects first come, first served. Your clock starts when you accept.', icon: 'S' },
  { role: 'junior', title: 'Junior dev', blurb: 'See the reviews you help on and what you earned.', icon: 'J' },
];

const input = 'w-full rounded-xl border border-ink/10 bg-white px-3 py-2.5 text-sm shadow-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/15';

function Slot({ slot, demo, onSignedIn, index }) {
  const isAdmin = slot.role === 'superadmin';
  const [mode, setMode] = useState(isAdmin ? 'register' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const accounts = (demo?.accounts ?? []).filter((a) => a.role === slot.role);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { user } = mode === 'register'
        ? await api('/auth/register', { method: 'POST', body: { name, email, password } })
        : await api('/auth/login', { method: 'POST', body: { email, password, role: slot.role } });
      await onSignedIn(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.form
      onSubmit={submit}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: index * 0.05 }}
      className={`flex flex-col rounded-2xl p-5 ${isAdmin ? 'bg-ink text-white shadow-xl shadow-ink/15' : 'border border-ink/[0.07] bg-white shadow-sm shadow-ink/[0.03]'}`}
      aria-labelledby={`slot-${slot.role}`}
    >
      <div className="flex items-center gap-3">
        <span className={`grid h-9 w-9 place-items-center rounded-xl text-sm font-bold ${isAdmin ? 'bg-white text-ink' : 'bg-brand-soft text-brand'}`}>{slot.icon}</span>
        <div>
          <h2 id={`slot-${slot.role}`} className="font-semibold">{isAdmin && mode === 'register' ? 'Register as super admin' : `Sign in as ${slot.title.toLowerCase()}`}</h2>
          <div className={`text-xs ${isAdmin ? 'text-white/55' : 'text-ink/45'}`}>{slot.title}</div>
        </div>
      </div>
      <p className={`mt-3 text-sm leading-relaxed ${isAdmin ? 'text-white/70' : 'text-ink/60'}`}>{slot.blurb}</p>

      <div className="mt-4 space-y-2.5">
        {mode === 'register' && (
          <input className={`${input} text-ink`} placeholder="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" required />
        )}
        <input className={`${input} text-ink`} type="email" placeholder="Email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" required />
        <input className={`${input} text-ink`} type="password" placeholder={mode === 'register' ? 'Password (8+ characters)' : 'Password'}
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Password" required />
      </div>

      {accounts.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-ink/45">Demo:</span>
          {accounts.map((a) => (
            <button key={a.email} type="button" onClick={() => { setEmail(a.email); setPassword(demo.password); }}
              className="rounded-full bg-paper px-2.5 py-1 font-medium text-ink/70 ring-1 ring-ink/[0.07] hover:text-ink">
              {a.name}
            </button>
          ))}
        </div>
      )}

      {error && <div role="alert" className={`mt-3 rounded-lg px-3 py-2 text-xs ${isAdmin ? 'bg-red-500/15 text-red-200' : 'bg-red-50 text-coral-dark'}`}>{error}</div>}

      <div className="mt-auto pt-4">
        <button type="submit" disabled={busy}
          className={`w-full rounded-full px-4 py-2.5 text-sm font-medium transition disabled:opacity-50 ${isAdmin ? 'bg-white text-ink hover:bg-white/90' : 'bg-brand text-white shadow-sm shadow-brand/20 hover:bg-brand-dark'}`}>
          {busy ? 'Please wait…' : mode === 'register' ? 'Create super admin account' : 'Sign in'}
        </button>
        {isAdmin && (
          <button type="button" onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); setError(null); }}
            className="mt-2 w-full text-xs text-white/60 underline-offset-4 hover:text-white hover:underline">
            {mode === 'register' ? 'Already registered? Sign in' : 'New here? Register'}
          </button>
        )}
      </div>
    </motion.form>
  );
}

export default function Login() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [demo, setDemo] = useState(null);
  useEffect(() => { api('/auth/demo-accounts').then(setDemo).catch(() => {}); }, []);

  const onSignedIn = async (u) => {
    await refresh();
    const next = params.get('next');
    navigate(next && u.role === 'superadmin' ? next : homeFor(u), { replace: true });
  };

  return (
    <div className="min-h-screen bg-paper">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Logo />
        {user && (
          <button type="button" onClick={() => navigate(homeFor(user))} className="rounded-full bg-ink px-4 py-2 text-sm font-medium text-white">
            Continue as {user.name} →
          </button>
        )}
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-20 pt-6 sm:px-6">
        <div className="text-center">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink/45">
            <span className="h-1.5 w-1.5 rounded-full bg-brand" />Welcome to CodeGuild
          </div>
          <h1 className="mt-3 text-[clamp(2rem,4.5vw,3rem)] font-semibold leading-[1.05] tracking-tight">
            Sign in to your
            <span className="block text-ink/35">dashboard.</span>
          </h1>
        </div>
        <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {SLOTS.map((slot, i) => <Slot key={slot.role} slot={slot} demo={demo} onSignedIn={onSignedIn} index={i} />)}
        </div>
        {demo?.password && (
          <p className="mt-6 text-center text-xs text-ink/45">
            Test mode: demo accounts use the password <span className="font-mono text-ink/70">{demo.password}</span>. Click a name to fill it in.
          </p>
        )}
      </main>
    </div>
  );
}
