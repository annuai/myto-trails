import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { uid } from '@/lib/id';
import { storage } from './persist';
import { noteRemoved } from './syncLocal';

/** A place the rider saved under their own name, to go to again. Synced to their other phones (`saved_place`). */
export type SavedDestination = { id: string; name: string; detail?: string; lat: number; lng: number; updatedAt: number };

/** The most a rider keeps; matches the sync quota of `saved_place`. */
export const MAX_SAVED = 200;

const validCoord = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/**
 * Saved places, newest first. Separate from Home and Work (`store/places`), which also trim ride traces for privacy: a saved destination is
 * only somewhere to go. Removing one is noted for sync, so the other phones drop it instead of sending it back.
 */
export const useSavedDestinations = create<{
  places: SavedDestination[];
  /** Saves a new place, or renames `id` when given. Returns false when the name is empty, the spot is not real or the list is full. */
  save: (p: { id?: string; name: string; detail?: string; lat: number; lng: number }) => boolean;
  remove: (id: string) => void;
}>()(persist((set, get) => ({
  places: [],
  save: ({ id, name, detail, lat, lng }) => {
    const n = name.trim();
    if (!n || !validCoord(lat, lng)) return false;
    const now = Date.now();
    if (id && get().places.some((p) => p.id === id)) {
      set((s) => ({ places: s.places.map((p) => (p.id === id ? { ...p, name: n, updatedAt: now } : p)) }));
      return true;
    }
    if (get().places.length >= MAX_SAVED) return false;
    set((s) => ({ places: [{ id: uid(), name: n, detail: detail || undefined, lat, lng, updatedAt: now }, ...s.places] }));
    return true;
  },
  remove: (id) => { noteRemoved('saved_place', [id]); set((s) => ({ places: s.places.filter((p) => p.id !== id) })); },
}), { name: 'myto-saved-destinations', storage, partialize: (s) => ({ places: s.places }) }));

/** The "Save place" sheet's question: a spot to name (new), or a saved place to rename or remove (`id`). Answered by `SavePlaceHost`. */
export type SaveAsk = { id?: string; name: string; detail?: string; lat: number; lng: number };
export const useSavePlaceAsk = create<{ ask?: SaveAsk; open: (a: SaveAsk) => void; close: () => void }>((set) => ({
  open: (ask) => set({ ask }),
  close: () => set({ ask: undefined }),
}));
