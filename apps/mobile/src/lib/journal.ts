import type { LatLng } from './geo';
import type { LegMark } from './legs';

/** `rideId` is given when recording starts so everything made on the ride can point at it. A journal from before it has none. */
export type JournalMeta = { startedAt: number; source: 'gps' | 'sim'; rideId?: string };
/** A stop noted on a ride: fuel, water, food or a hazard. With a `stopId`, what happened to a trip day's place (lib/legs). */
export type JournalWaypoint = { name: string; lat: number; lng: number; kind?: 'fuel' | 'water' | 'food' | 'hazard'; stopId?: string; leg?: LegMark };
/** A pause the rider chose (a tea break). `to` is missing while the ride is still paused. */
export type Pause = { from: number; to?: number };
/** A recorded ride as it is kept: its details, points, stops and pauses. */
export type JournalRide = { meta: JournalMeta; points: LatLng[]; waypoints: JournalWaypoint[]; pauses: Pause[] };

/**
 * The on-disk record of the ride being recorded. Every fix is appended the moment it arrives, so a crash,
 * a kill or a locked screen loses nothing. `read` returns null when there is no unfinished ride.
 */
export interface Journal {
  /** Starts a new ride, replacing any previous one. */
  begin(meta: JournalMeta): Promise<void>;
  append(fix: LatLng): Promise<void>;
  appendWaypoint(w: JournalWaypoint): Promise<void>;
  /** Gives the nth waypoint (0 is the first) a kind and a name, after the rider tapped what it was. */
  retypeWaypoint(index: number, kind: NonNullable<JournalWaypoint['kind']>, name: string): Promise<void>;
  /** A second pause while paused, or a resume while running, is ignored. */
  pause(t: number): Promise<void>;
  resume(t: number): Promise<void>;
  read(): Promise<JournalRide | null>;
  clear(): Promise<void>;
}

/** Keeps the ride in memory only. Used by tests and on the web, where there is no background recording to protect. */
export function createMemoryJournal(): Journal {
  let ride: JournalRide | null = null;
  const open = () => ride?.pauses[ride.pauses.length - 1]?.to === undefined && !!ride?.pauses.length;
  return {
    begin: async (meta) => { ride = { meta: { ...meta }, points: [], waypoints: [], pauses: [] }; },
    append: async (fix) => { ride?.points.push({ ...fix }); },
    appendWaypoint: async (w) => { ride?.waypoints.push({ ...w }); },
    retypeWaypoint: async (index, kind, name) => { const w = ride?.waypoints[index]; if (w) { w.kind = kind; w.name = name; } },
    pause: async (t) => { if (ride && !open()) ride.pauses.push({ from: t }); },
    resume: async (t) => { if (ride && open()) ride.pauses[ride.pauses.length - 1].to = t; },
    read: async () => (ride ? { meta: { ...ride.meta }, points: ride.points.map((p) => ({ ...p })), waypoints: ride.waypoints.map((w) => ({ ...w })), pauses: ride.pauses.map((x) => ({ ...x })) } : null),
    clear: async () => { ride = null; },
  };
}
