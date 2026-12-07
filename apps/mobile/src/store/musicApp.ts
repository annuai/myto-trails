import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { MusicAppId } from '@/lib/musicApps';
import { storage } from './persist';

type State = { app?: MusicAppId; set: (app?: MusicAppId) => void };

/** The music app the ride screen's play button starts when nothing is playing. Unset until the rider picks one. */
export const useMusicApp = create<State>()(
  persist((set) => ({ app: undefined, set: (app) => set({ app }) }), { name: 'myto-music-app', storage, partialize: ({ set: _s, ...rest }) => rest as State }),
);
