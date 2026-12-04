import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { storage } from './persist';

type State = {
  /** The look of the app (`theme/themes.ts`): 'contour' (the default) is the expressive one, 'survey' the original. Separate from light, dark and inverted. */
  style: string;
  setStyle: (style: string) => void;
  /** Every colour is swapped for its opposite: the ride screen turns light and the other screens turn dark. */
  inverted: boolean;
  setInverted: (inverted: boolean) => void;
  /** Taps and vibration for checks, finished tasks and milestones. On unless the rider turns it off. */
  haptics: boolean;
  setHaptics: (on: boolean) => void;
  /** A soft tick each time the live speed passes a multiple of 10 on the ride screen, and as numbers roll. Needs `haptics`. */
  speedTicks: boolean;
  setSpeedTicks: (on: boolean) => void;
  /** Anonymous crash reports (no position, no contacts: see `scrubCrashEvent`). On unless the rider turns it off. */
  crashReports: boolean;
  setCrashReports: (on: boolean) => void;
  /** Anonymous usage statistics (see `lib/analytics`). On unless the rider turns it off; change it through `setUsageStats` there. */
  usageStats: boolean;
  setUsageStats: (on: boolean) => void;
  /** The map leans back (a 2.5D view) while navigating. On unless the rider picks the flat map. */
  mapTilt: boolean;
  setMapTilt: (on: boolean) => void;
};

/** The appearance choices: the style, inverted colours and haptics. */
export const useAppearance = create<State>()(
  persist(
    (set) => ({
      style: 'contour', setStyle: (style) => set({ style }),
      inverted: false, setInverted: (inverted) => set({ inverted }),
      haptics: true, setHaptics: (haptics) => set({ haptics }),
      speedTicks: true, setSpeedTicks: (speedTicks) => set({ speedTicks }),
      crashReports: true, setCrashReports: (crashReports) => set({ crashReports }),
      usageStats: true, setUsageStats: (usageStats) => set({ usageStats }),
      mapTilt: true, setMapTilt: (mapTilt) => set({ mapTilt }),
    }),
    { name: 'myto-appearance', storage, partialize: (s) => ({ style: s.style, inverted: s.inverted, haptics: s.haptics, speedTicks: s.speedTicks, crashReports: s.crashReports, usageStats: s.usageStats, mapTilt: s.mapTilt }) },
  ),
);
