import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Button, Input, Field, ErrorNote, Note } from '@/components/ui';

type Mode = 'signin' | 'signup' | 'reset' | 'update';

export default function AuthPage() {
  const [mode, setMode] = useState<Mode>(() => (window.location.hash.includes('type=recovery') ? 'update' : 'signin'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((e) => { if (e === 'PASSWORD_RECOVERY') setMode('update'); });
    return () => data.subscription.unsubscribe();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setInfo(null);
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + import.meta.env.BASE_URL } });
        if (error) throw error;
        if (!data.session) setInfo('Check your inbox to confirm your email, then sign in.');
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

  const titles: Record<Mode, string> = { signin: 'Sign in', signup: 'Create your account', reset: 'Reset password', update: 'Choose a new password' };
  return (
    <div className="grid h-full place-items-center bg-bg p-4">
      <div className="w-full max-w-[360px] animate-in">
        <div className="mb-8 flex items-center justify-center gap-2.5">
          <div className="grid size-9 place-items-center rounded-lg border border-border-strong bg-elev">
            <svg viewBox="0 0 32 32" className="size-5"><path d="M9 23 16 8l7 15m-11.5-5h9" stroke="var(--accent)" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </div>
          <div className="text-base font-semibold tracking-[0.16em]">AERO <span className="text-muted">AUTO</span></div>
        </div>
        <div className="rounded-xl border border-border bg-elev p-6">
          <h1 className="text-[15px] font-semibold">{titles[mode]}</h1>
          <p className="mt-1 text-xs text-muted">AI operating system for agents, workflows and MCP tools.</p>
          <form onSubmit={submit} className="mt-5 space-y-3">
            {mode !== 'update' && <Field label="Email"><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>}
            {mode !== 'reset' && <Field label="Password" hint={mode !== 'signin' ? 'at least 8 characters' : undefined}><Input type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} minLength={mode === 'signin' ? undefined : 8} required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>}
            {error && <ErrorNote>{error}</ErrorNote>}
            {info && <Note>{info}</Note>}
            <Button type="submit" className="w-full" size="lg" loading={busy}>{titles[mode]}</Button>
          </form>
          <div className="mt-4 flex justify-between text-xs text-muted">
            {mode === 'signin' ? (<>
              <button className="hover:text-fg" onClick={() => setMode('reset')}>Forgot password?</button>
              <button className="hover:text-fg" onClick={() => setMode('signup')}>Create account</button>
            </>) : <button className="hover:text-fg" onClick={() => setMode('signin')}>Back to sign in</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
