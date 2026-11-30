// One slow thing at a time on a sync screen: busy, how far the key derivation is, and the words when it fails.

import { useEffect, useRef, useState } from 'react';
import type { Progress } from '@/lib/syncCrypto';
import { syncErrorText } from '@/lib/sync/syncNow';

export function useSyncTask() {
  const [busy, setBusy] = useState(false);
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState<string>();
  const here = useRef(true);
  const running = useRef(false);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  /** Runs `work`; `then` only if it succeeded and the screen is still there (a rider who left must not be moved to another screen). */
  const run = async (work: (onProgress: Progress) => Promise<unknown>, then?: () => void) => {
    // A second tap before the button has redrawn as disabled.
    if (running.current) return;
    running.current = true;
    setBusy(true); setPercent(0); setError(undefined);
    try {
      await work((done) => setPercent(Math.floor(done * 100)));
      if (here.current) then?.();
    } catch (e) {
      setError(syncErrorText(e).text);
    } finally { running.current = false; setBusy(false); }
  };
  return { busy, percent, error, setError, run };
}
