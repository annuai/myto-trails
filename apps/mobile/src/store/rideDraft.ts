// A ride being set up before it starts.

import { create } from 'zustand';
import type { Reach, TerrainId } from '@/lib/getLost/terrains';
import type { TripStop } from '@/lib/tripStops';

/** A place picked for the ride: position and name. */
export type DraftPlace = { lat: number; lng: number; name: string };

/** "Get lost": the terrain and reach asked for, and the places already offered (never offered again this session). */
export type LostDraft = { terrain: TerrainId; reach: Reach; seen: string[] };

/**
 * What the rider has set up on the ride start page and not yet used: the place they chose to ride to, and which answer to "Where are you
 * going?" is picked. Kept only in memory, so it lasts for this session and no longer: leaving the page and coming back finds it as it was,
 * a ride starting clears it (the place has become the ride's own), and closing the app clears it.
 */
export const useRideDraft = create<{
  dest?: DraftPlace; /** Set while the place was asked of Get lost, so Randomize knows what to ask again. */ lost?: LostDraft; picked?: string; /** An imported GPX track to follow on the next ride only. */ track?: TripStop;
  setTrack: (track: TripStop | undefined) => void;
  setLost: (lost: LostDraft | undefined) => void;
  setDest: (dest: DraftPlace | undefined) => void; setPicked: (key: string | undefined) => void; clear: () => void;
}>((set) => ({
  setDest: (dest) => set({ dest }),
  setLost: (lost) => set({ lost }),
  setPicked: (picked) => set({ picked }),
  setTrack: (track) => set({ track }),
  clear: () => set({ dest: undefined, lost: undefined, picked: undefined, track: undefined }),
}));
