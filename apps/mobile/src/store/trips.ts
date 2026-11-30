import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { todayISO } from '@/lib/dates';
import { uid } from '@/lib/id';
import { newItems, STARTER_ITEMS, type ChecklistItem } from '@/lib/tripChecklist';
import { readLegacyRoutes } from '@/lib/legacyRoutes';
import { normalizeTrip } from '@/lib/tripMigrate';
import { DEFAULT_START_TIME, resizeDays, tripStatus, type TripDay } from '@/lib/tripPlan';
import { copyDays, type TripStop } from '@/lib/tripStops';
import { storage } from './persist';
import { noteRemoved } from './syncLocal';
import { useTodos } from './todos';

/**
 * A trip: a name, a start date and some days, each with places to go. The rides recorded on it, and its pack list (which are to-dos
 * due on the start date), belong to it. A trip with no start date is an older one that only gathers rides.
 */
export type Trip = {
  id: string; name: string; rideIds: string[]; createdAt: number;
  startDate?: string; days?: TripDay[];
  /** Minutes after midnight that each day starts: the rider is reminded 10 minutes before. */
  startTime?: number;
  /** Set when the rider pressed Start trip. A trip only runs once they do. */
  startedAt?: number; endedAt?: number;
  /** An older pack list, from before pack items became to-dos. Nothing reads it. */
  items?: ChecklistItem[];
};

/** What is needed to create a trip. */
export type NewTrip = { name: string; startDate?: string; startTime?: number; dayCount?: number; /** The first day's first place. */ stop?: TripStop };

type State = {
  trips: Trip[];
  create: (t: NewTrip) => string;
  /** Rename, move the start date (its pack to-dos move with it) or change how many days it has. */
  update: (id: string, patch: { name?: string; startDate?: string; startTime?: number; dayCount?: number }) => void;
  setDay: (id: string, dayId: string, patch: Partial<Pick<TripDay, 'note' | 'stops'>>) => void;
  /** A new trip with the same days (places, notes) and pack list, on a new start date. Rides and progress are not copied. Returns its id. */
  duplicate: (id: string, startDate: string) => string | undefined;
  addTodos: (id: string, titles: string[]) => void;
  addStarterTodos: (id: string) => void;
  start: (id: string) => void;
  end: (id: string) => void;
  remove: (id: string) => void;
  addRide: (tripId: string, rideId: string) => void;
  removeRide: (tripId: string, rideId: string) => void;
  /** A ride that just finished joins the trip that is under way, if there is one. */
  attachToActive: (rideId: string) => void;
  /** A deleted ride leaves every trip it was in. */
  forgetRide: (rideId: string) => void;
  wipe: () => void;
};

const mapTrip = (id: string, f: (t: Trip) => Trip) => (s: State) => ({ trips: s.trips.map((t) => (t.id === id ? f(t) : t)) });

/** The rider's trips. */
export const useTrips = create<State>()(
  persist(
    (set, get) => ({
      trips: [],
      create: ({ name, startDate, startTime, dayCount = 1, stop }) => {
        const id = uid();
        const days = resizeDays(undefined, dayCount, uid);
        if (stop) days[0] = { ...days[0]!, stops: [stop] };
        set((s) => ({ trips: [{ id, name: name.trim() || 'My trip', rideIds: [], createdAt: Date.now(), ...(startDate ? { startDate, startTime: startTime ?? DEFAULT_START_TIME, days } : {}) }, ...s.trips] }));
        return id;
      },
      update: (id, patch) => {
        set(mapTrip(id, (t) => ({
          ...t,
          ...(patch.name?.trim() ? { name: patch.name.trim() } : {}),
          ...(patch.startDate ? { startDate: patch.startDate } : {}),
          ...(patch.startTime !== undefined ? { startTime: patch.startTime } : {}),
          ...(patch.dayCount ? { days: resizeDays(t.days, patch.dayCount, uid) } : {}),
        })));
        // The pack to-dos are due on the start date wherever it moves to.
        if (patch.startDate) useTodos.setState((s) => ({ todos: s.todos.map((x) => (x.tripId === id ? { ...x, due: patch.startDate, updatedAt: Date.now() } : x)) }));
      },
      setDay: (id, dayId, patch) => set(mapTrip(id, (t) => ({ ...t, days: t.days?.map((d) => (d.id === dayId ? { ...d, ...patch } : d)) }))),
      duplicate: (id, startDate) => {
        const t = get().trips.find((x) => x.id === id);
        if (!t) return undefined;
        const copy = uid();
        set((s) => ({ trips: [{ id: copy, name: `${t.name} (copy)`.slice(0, 80), rideIds: [], createdAt: Date.now(), startDate, startTime: t.startTime ?? DEFAULT_START_TIME, days: copyDays(t.days ?? resizeDays(undefined, 1, uid), uid) }, ...s.trips] }));
        get().addTodos(copy, useTodos.getState().todos.filter((x) => x.tripId === id).map((x) => x.title));
        return copy;
      },
      addTodos: (id, titles) => {
        const trip = get().trips.find((t) => t.id === id);
        if (!trip) return;
        const mine = useTodos.getState().todos.filter((t) => t.tripId === id).map((t) => t.title);
        for (const title of newItems(mine, titles)) useTodos.getState().add({ title, category: 'pack', kind: 'date', ...(trip.startDate ? { due: trip.startDate } : {}), source: `trip:${id}`, tripId: id });
      },
      addStarterTodos: (id) => get().addTodos(id, STARTER_ITEMS),
      start: (id) => set(mapTrip(id, (t) => (t.startedAt ? t : { ...t, startedAt: Date.now() }))),
      end: (id) => set(mapTrip(id, (t) => (t.endedAt ? t : { ...t, endedAt: Date.now() }))),
      remove: (id) => {
        noteRemoved('todo', useTodos.getState().todos.filter((t) => t.tripId === id).map((t) => t.id));
        useTodos.setState((s) => ({ todos: s.todos.filter((t) => t.tripId !== id) }));
        noteRemoved('trip', [id]);
        set((s) => ({ trips: s.trips.filter((t) => t.id !== id) }));
      },
      addRide: (tripId, rideId) => set(mapTrip(tripId, (t) => (t.rideIds.includes(rideId) ? t : { ...t, rideIds: [...t.rideIds, rideId] }))),
      removeRide: (tripId, rideId) => set(mapTrip(tripId, (t) => ({ ...t, rideIds: t.rideIds.filter((r) => r !== rideId) }))),
      attachToActive: (rideId) => { const t = get().trips.find((x) => tripStatus(x, todayISO()) === 'active'); if (t) get().addRide(t.id, rideId); },
      forgetRide: (rideId) => set((s) => ({ trips: s.trips.map((t) => ({ ...t, rideIds: t.rideIds.filter((r) => r !== rideId) })) })),
      wipe: () => set({ trips: [] }),
    }),
    {
      name: 'myto-trips', storage, version: 1,
      // 0 to 1: a day's route became places. This must never throw: zustand would leave the store empty and unhydrated, and the next
      // write would save that over the rider's trips. Whatever cannot be converted yet stays as it was (`lib/tripMigrate.run` retries).
      migrate: async (saved) => {
        const s = saved as State;
        if (!Array.isArray(s?.trips)) return s;
        const routes = await readLegacyRoutes();
        return { ...s, trips: s.trips.map((t) => normalizeTrip(t, routes)) };
      },
    },
  ),
);
