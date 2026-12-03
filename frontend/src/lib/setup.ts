// Setup checklist shown pinned at the top of the sidebar and on the /setup page.
// Steps are ticked automatically from what the website can observe (the runtime on this
// PC, or the PC's heartbeat in Supabase). Steps it can't observe can be ticked by hand.
// Once a step has been seen done it stays done on this device (localStorage), so the
// list doesn't go back to "not done" just because the PC is switched off.
import { useEffect, useMemo, useState } from 'react';
import { useRuntime } from './hooks';

export type StepId = 'account' | 'install' | 'pair' | 'claude' | 'remote' | 'phone';

export interface SetupStep {
  id: StepId;
  title: string;
  summary: string;
  done: boolean;
  /** true when the site can't detect this step and the user ticks it themselves */
  manual: boolean;
}

const KEY = 'aero.setup';
const listeners = new Set<() => void>();

function readStore(): Partial<Record<StepId, boolean>> {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}
function writeStore(v: Partial<Record<StepId, boolean>>) {
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ }
  listeners.forEach((l) => l());
}

export function setStepDone(id: StepId, done: boolean) {
  writeStore({ ...readStore(), [id]: done });
}

export function useSetupSteps() {
  const runtime = useRuntime();
  const [store, setStore] = useState(readStore);
  useEffect(() => {
    const l = () => setStore(readStore());
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);

  const d = runtime.details;
  const pcSeen = Boolean(runtime.pc?.seenAt) || Boolean(runtime.pc?.remote);
  const detected: Partial<Record<StepId, boolean>> = {
    account: true,
    install: runtime.online || pcSeen,
    pair: Boolean(d?.paired_email) || pcSeen,
    claude: Boolean(d?.anthropic_configured),
    remote: Boolean(d?.remote_control) || Boolean(runtime.pc?.remote),
    phone: runtime.mode === 'remote',
  };

  // Remember what has been detected so it stays ticked.
  const newly = (Object.keys(detected) as StepId[]).filter((k) => detected[k] && !store[k]);
  useEffect(() => {
    if (newly.length) writeStore({ ...readStore(), ...Object.fromEntries(newly.map((k) => [k, true])) });
  }, [newly.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const steps: SetupStep[] = useMemo(() => {
    const done = (id: StepId) => Boolean(detected[id] || store[id]);
    return [
      { id: 'account', title: 'Create your account', summary: 'Sign in to this site', done: true, manual: false },
      { id: 'install', title: 'Install Aero on your PC', summary: 'Node.js, download, start the runtime', done: done('install'), manual: false },
      { id: 'pair', title: 'Pair your PC', summary: 'Link the runtime to this account', done: done('pair'), manual: false },
      { id: 'claude', title: 'Connect Claude', summary: 'Sign in to Claude Code on your PC', done: done('claude'), manual: true },
      { id: 'remote', title: 'Turn on phone remote', summary: 'Let other devices send work to your PC', done: done('remote'), manual: false },
      { id: 'phone', title: 'Open Aero on your phone', summary: 'Sign in and add it to your home screen', done: done('phone'), manual: true },
    ];
  }, [store, detected.install, detected.pair, detected.claude, detected.remote, detected.phone]); // eslint-disable-line react-hooks/exhaustive-deps

  const completed = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  return { steps, completed, total: steps.length, next, runtime };
}
