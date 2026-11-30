import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { LegacyLink } from '@/lib/tripMigrate';
import { storage } from './persist';

type State = {
  links: LegacyLink[];
  /** Adds the links not already listed. */
  add: (links: LegacyLink[]) => void;
  remove: (id: string) => void;
  wipe: () => void;
};

/** Route links the rider shared before sharing links ended, kept so they can still be stopped. This phone only: not synced or backed up. */
export const useLegacyLinks = create<State>()(
  persist(
    (set) => ({
      links: [],
      add: (links) => set((s) => ({ links: [...s.links, ...links.filter((l) => !s.links.some((x) => x.id === l.id))] })),
      remove: (id) => set((s) => ({ links: s.links.filter((l) => l.id !== id) })),
      wipe: () => set({ links: [] }),
    }),
    { name: 'myto-shared-links', storage },
  ),
);
