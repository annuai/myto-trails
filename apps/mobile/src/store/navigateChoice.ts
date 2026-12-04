import { create } from 'zustand';
import type { LatLng } from '@/lib/geo';

/** The place a rider tapped Navigate for, while the sheet asks how to get there. `name` is set when the place has one (a place shared from Google Maps), which the sheet then shows as its title. */
export const useNavigateChoice = create<{ to?: LatLng; name?: string; ask: (to: LatLng, name?: string) => void; close: () => void }>((set) => ({
  ask: (to, name) => set({ to, name }),
  close: () => set({ to: undefined, name: undefined }),
}));
