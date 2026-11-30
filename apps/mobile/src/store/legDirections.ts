import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Directions } from '@/lib/turnByTurn';
import { bigStorage } from './persist';

/** Roads kept, newest first: enough for several days' legs without the store growing for ever. */
export const MAX_LEGS = 30;

type State = {
  legs: { key: string; directions: Directions }[];
  add: (key: string, directions: Directions) => void;
  wipe: () => void;
};

/** The roads of trip legs, kept for riding without a signal. This phone only: not synced or backed up, as they can be fetched again. */
export const useLegDirections = create<State>()(
  persist(
    (set) => ({
      legs: [],
      add: (key, directions) => set((s) => ({ legs: [{ key, directions }, ...s.legs.filter((l) => l.key !== key)].slice(0, MAX_LEGS) })),
      wipe: () => set({ legs: [] }),
    }),
    { name: 'myto-leg-directions', storage: bigStorage },
  ),
);
