// What the sync screen needs to know: the server's cloud copy, the key this phone holds and any setup still waiting.

import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getSyncKeyring } from '@/api/syncV2';
import { finishPending } from '@/lib/sync/setup';
import { syncErrorText } from '@/lib/sync/syncNow';
import { syncView, type CloudState } from '@/lib/sync/syncView';
import { useAuth } from '@/store/auth';
import { useSync } from '@/store/sync';
import { readKey, readPending, type PendingSetup } from '@/store/syncKey';

export function useSyncStatus() {
  const token = useAuth((s) => s.token);
  const sync = useSync();
  // Each answer is kept with the sign-in it was asked under, so another account never sees the last one's.
  const [asked, setCloud] = useState<{ token: string; cloud: CloudState }>();
  const [held, setHeld] = useState<{ token: string; keyId: string | null }>();
  const cloud: CloudState = asked && asked.token === token ? asked.cloud : { status: 'loading' };
  const localKeyId = held && held.token === token ? held.keyId : null;
  const [pending, setPending] = useState<PendingSetup | null>(null);
  const [error, setError] = useState<string>();
  const latest = useRef(0);
  // Read again when a round gets somewhere: that is when a waiting setup or a reset elsewhere shows.
  const { lastSyncedAt, enabled } = sync;
  const step = sync.migration?.step, problem = sync.v2?.problem;

  const reload = useCallback(async () => {
    if (!token) return;
    const mine = ++latest.current;
    const current = () => latest.current === mine;
    let failed: string | undefined;
    try { await finishPending(token); } catch (e) { failed = syncErrorText(e).text; }
    const [key, waiting] = await Promise.all([readKey(), readPending()]);
    if (!current()) return;
    setHeld({ token, keyId: key?.keyId ?? null });
    setPending(waiting);
    try {
      const ring = await getSyncKeyring(token);
      if (!current()) return;
      setCloud({ token, cloud: ring ? { status: 'some', keyId: ring.keyId } : { status: 'none' } });
      setError(failed);
    } catch (e) {
      if (!current()) return;
      setCloud({ token, cloud: { status: 'error' } });
      setError(failed ?? syncErrorText(e).text);
    }
  }, [token]);

  useFocusEffect(useCallback(() => {
    void reload();
  }, [reload, lastSyncedAt, enabled, step, problem])); // eslint-disable-line react-hooks/exhaustive-deps -- these say when to read again

  const view = syncView({ signedIn: !!token, pending, cloud, localKeyId, sync });
  return { token, sync, view, pending, error, setError, reload };
}
