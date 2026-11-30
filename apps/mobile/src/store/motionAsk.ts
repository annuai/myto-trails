import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { storage } from './persist';

/** Whether the rider has seen the explainer for the motion permission. It is shown once, before a ride. */
export const useMotionAsk = create<{ askedMotion: boolean; markAsked: () => void }>()(
  persist((set) => ({ askedMotion: false, markAsked: () => set({ askedMotion: true }) }), { name: 'myto-motion-ask', storage }),
);
