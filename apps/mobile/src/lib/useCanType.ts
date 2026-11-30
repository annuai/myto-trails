import { useState } from 'react';
import { useMotion } from '@/store/motion';
import { useRecorder } from '@/store/recorder';
import { canTypeNow, nextUnlocked } from './typingGate';
import { useOnChange } from './useOnChange';

/** Whether the rider may type now: the stores read for lib/typingGate, in one place so no screen has its own rule. */
export function useCanType(): boolean {
  const riding = useRecorder((s) => s.status === 'running');
  const unfinished = useRecorder((s) => s.recoverable !== null);
  const paused = useRecorder((s) => s.paused);
  const stopped = useMotion((s) => s.stopped);
  const moving = useMotion((s) => s.activity === 'riding' || s.activity === 'crawling');
  return canTypeNow({ riding, unfinished, stopped, paused, moving });
}

/** `useCanType` for a sheet with a field: once it has been `open` with typing allowed, it stays allowed until it closes. */
export function useTypingUnlock(open: boolean): boolean {
  const canType = useCanType();
  const [unlocked, setUnlocked] = useState(() => nextUnlocked(false, { open, canType }));
  useOnChange(`${open}|${canType}`, () => setUnlocked((u) => nextUnlocked(u, { open, canType })));
  return unlocked || canType;
}
