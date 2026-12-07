import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, ShieldCheck, Smartphone, TerminalSquare } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { autoPairDesktop } from '@/lib/runtime';
import { inApp } from '@/lib/desktop';
import { Button, Input, Field, ErrorNote, Note } from '@/components/ui';

type Mode = 'signin' | 'signup' | 'reset' | 'update';

const POINTS = [
  { icon: TerminalSquare, text: 'Chat with Claude or run full Claude Code sessions' },
  { icon: Smartphone, text: 'Control your PC from your phone' },
  { icon: ShieldCheck, text: 'Risky actions always wait for your approval' },
];

export default function AuthPage() {
  const [params] = useSearchParams();
  const [mode, setMode] = useState<Mode>(() => (window.location.hash.includes('type=recovery') ? 'update' : params.has('signup') ? 'signup' : 'signin'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((e) => { if (e === 'PASSWORD_RECOVERY') setMode('update'); });
    return () => data.subscription.unsubscribe();
  }, []);

  const titles: Record<Mode, string> = { signin: 'Welcome back', signup: 'Create your account', reset: 'Reset your password', update: 'Choose a new password' };
  const subtitles: Record<Mode, string> = {
    signin: 'Sign in to your Aero Auto account.',
    signup: 'Free to use. Then connect your PC in a few minutes.',
    reset: 'We\'ll email you a link to set a new password.',
    update: 'Pick a new password for your account.',
  };
  const actions: Record<Mode, string> = { signin: 'Sign in', signup: 'Create account', reset: 'Send reset link', update: 'Save password' };
  useEffect(() => { document.title = `${actions[mode]} · Aero Auto`; });

  const switchMode = (m: Mode) => { setMode(m); setError(null); setInfo(null); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setInfo(null);
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        void autoPairDesktop(password).catch(() => { /* Settings shows how to connect if this fails */ });
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + import.meta.env.BASE_URL } });
        if (error) throw error;
        if (!data.session) setInfo('Check your inbox to confirm your email, then sign in.');
        else void autoPairDesktop(password).catch(() => {});
      } else if (mode === 'reset') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + import.meta.env.BASE_URL });
        if (error) throw error;
        setInfo('If that address has an account, a reset link is on its way.');
      } else {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setInfo('Password updated.');
        window.location.hash = '';
      }
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <div className="relative h-full overflow-y-auto bg-bg">
      {/* demo video behind everything, muted and dimmed */}
      <video className="pointer-events-none fixed inset-0 size-full object-cover opacity-70" autoPlay muted loop playsInline aria-hidden
        poster={`${import.meta.env.BASE_URL}intro-poster.jpg`} src={`${import.meta.env.BASE_URL}intro.mp4`} />
      <div className="pointer-events-none fixed inset-0 bg-gradient-to-br from-bg/60 via-bg/30 to-bg/70" />
      <div className="relative grid min-h-full lg:grid-cols-[1fr_1.1fr]">
      {/* brand panel (large screens) */}
      <aside className="relative hidden overflow-hidden border-r border-border/60 bg-elev/40 backdrop-blur-sm lg:flex lg:flex-col lg:justify-between lg:p-10">
        <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_30%_20%,var(--accent-soft),transparent)]" />
        <Link to={inApp ? '/login' : '/'} className="relative flex items-center gap-2.5">
          <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" className="size-9" />
          <span className="text-[13px] font-semibold tracking-[0.16em]">AERO <span className="text-muted">AUTO</span></span>
        </Link>
        <div className="relative max-w-md">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight">Your AI operations center, running on your own PC.</h2>
          <ul className="mt-8 space-y-4">
            {POINTS.map((p) => (
              <li key={p.text} className="flex items-center gap-3 text-[14px] text-muted">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-sunken"><p.icon className="size-4 text-accent" /></span>{p.text}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative flex gap-5 text-[12.5px] text-subtle">
          <span className="flex items-center gap-1.5"><Check className="size-3.5 text-success" />No API key needed</span>
          <span className="flex items-center gap-1.5"><Check className="size-3.5 text-success" />Free to self-host</span>
        </div>
      </aside>

      {/* form */}
      <main className="flex min-h-full flex-col p-5 sm:p-8">
        {!inApp && <Link to="/" className="flex w-fit items-center gap-1.5 text-[13px] text-muted hover:text-fg"><ArrowLeft className="size-4" />Home</Link>}
        <div className="m-auto w-full max-w-[400px] animate-in rounded-2xl border border-border/60 bg-elev/70 p-6 shadow-2xl backdrop-blur-md sm:p-8">
          <Link to={inApp ? '/login' : '/'} className="mb-8 flex items-center justify-center gap-2.5 lg:hidden">
            <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" className="size-11" />
            <span className="text-base font-semibold tracking-[0.16em]">AERO <span className="text-muted">AUTO</span></span>
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{titles[mode]}</h1>
          <p className="mt-1.5 text-[13.5px] text-muted">{subtitles[mode]}</p>

          {(mode === 'signin' || mode === 'signup') && (
            <div className="mt-6 grid grid-cols-2 rounded-lg border border-border bg-sunken p-1 text-[13px]">
              {(['signin', 'signup'] as const).map((m) => (
                <button key={m} type="button" onClick={() => switchMode(m)}
                  className={`rounded-md py-1.5 font-medium transition-colors ${mode === m ? 'bg-elev text-fg shadow-sm' : 'text-muted hover:text-fg'}`}>
                  {m === 'signin' ? 'Sign in' : 'Sign up'}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={submit} className="mt-6 space-y-3.5">
            {mode !== 'update' && <Field label="Email"><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></Field>}
            {mode !== 'reset' && <Field label="Password" hint={mode !== 'signin' ? 'at least 8 characters' : undefined}><Input type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} minLength={mode === 'signin' ? undefined : 8} required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>}
            {mode === 'signin' && <div className="flex justify-end"><button type="button" className="text-xs text-muted hover:text-fg" onClick={() => switchMode('reset')}>Forgot password?</button></div>}
            {error && <ErrorNote>{error}</ErrorNote>}
            {info && <Note>{info}</Note>}
            <Button type="submit" className="w-full" size="lg" loading={busy}>{actions[mode]}</Button>
          </form>

          {(mode === 'reset' || mode === 'update') && (
            <button className="mt-4 text-xs text-muted hover:text-fg" onClick={() => switchMode('signin')}>Back to sign in</button>
          )}
          {mode === 'signup' && <p className="mt-5 text-center text-[12px] text-subtle">Free plan. No card needed.{!inApp && <> <Link to="/pricing" className="underline underline-offset-2 hover:text-fg">See pricing</Link></>}</p>}
        </div>
      </main>
      </div>
    </div>
  );
}
