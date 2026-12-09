import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { addRecent, type RecentPlace } from '@/lib/recentPlaces';
import { storage } from './persist';

/**
 * The last places the rider searched for or was sent towards (search picks, Google Maps shares, other-phone handoffs, Get lost), newest first,
 * offered in the place search before anything is typed. Kept on the phone only, never synced: where someone goes is private, so each can be removed.
 */
export const useRecentPlaces = create<{
  places: RecentPlace[];
  add: (p: Omit<RecentPlace, 'at'>) => void; remove: (at: number) => void; clear: () => void;
}>()(persist((set) => ({
  places: [],
  add: (p) => set((s) => ({ places: addRecent(s.places, p, Date.now()) })),
  remove: (at) => set((s) => ({ places: s.places.filter((r) => r.at !== at) })),
  clear: () => set({ places: [] }),
}), { name: 'myto-recent-places', storage, partialize: (s) => ({ places: s.places }) }));
