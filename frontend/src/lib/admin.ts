// Admin role: stored server-side in the account's app metadata (users can't change it),
// checked by the is_admin() database function.
import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useSession } from './hooks';

const cache = new Map<string, Promise<boolean>>();

export function useIsAdmin(): boolean {
  const { session } = useSession();
  const uid = session?.user.id;
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    if (!uid) { setAdmin(false); return; }
    if (!cache.has(uid)) {
      cache.set(uid, Promise.resolve(supabase.rpc('is_admin')).then(({ data }) => data === true, () => false));
    }
    let live = true;
    void cache.get(uid)!.then((v) => { if (live) setAdmin(v); });
    return () => { live = false; };
  }, [uid]);
  return admin;
}
