// The rides recorded on the phone.

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { uid } from '@/lib/id';
import type { LatLng } from '@/lib/geo';
import type { LegMark } from '@/lib/legs';
import { withCorrectTopSpeeds } from '@/lib/fixTopSpeeds';
import { newestFirst } from '@/lib/ridesOrder';
import { withoutSampleRide } from '@/lib/sim';
import type { WaypointKind } from '@/lib/waypointKinds';
import { bigStorage } from './persist';
import { noteRemoved } from './syncLocal';

/**
 * A named stop on a ride. One with a `stopId` records what happened to a trip day's place (`leg`): a day's progress is derived from these
 * (lib/legs `dayProgress`), so they must travel with the ride.
 */
export type Waypoint = { name: string; lat: number; lng: number; kind?: WaypointKind; stopId?: string; leg?: LegMark };
export type SubmissionState = { /** `queued`: waiting for a signal. `failed`: the site refused it, see `error`. */ status: 'submitted' | 'queued' | 'failed'; error?: string; at: number; trailName: string; slug: string; clientId: string; /** What the moderators did with it, as last fetched. */ outcome?: { status: string; feedback?: string; checkedAt: number } };

/** A recorded ride: its details, route, stops and where it stands for review. */
export type Ride = {
  id: string; name: string; startedAt: number; durationSec: number; /** Time the rider spent paused, already left out of durationSec. */ pausedSec?: number; distanceKm: number; maxKmh: number; points: LatLng[]; /** Indices into `points` where a new GPS segment starts. Absent on rides saved before gaps were tracked. */ breaks?: number[];
  waypoints: Waypoint[]; sample?: boolean; updatedAt?: number; submission?: SubmissionState; /** Stays the same across upload attempts so a retry continues the same draft. */ clientId?: string;
  /** The group ride and check-in that were live when this ride finished. */ groupId?: string; checkinId?: string;
  /** The published trail the rider had chosen to ride when this ride finished. Absent for a ride of their own: only a trail has conditions to report. */ trailSlug?: string;
  /** Set once the rider has been asked how the trail was, so the question comes once. */ conditionAsked?: boolean;
  /** Recorded from the simulator, not the GPS: shown like any ride, but no habit, offer or nudge counts it. Absent on real and older rides. */ simulated?: true;
};

type State = {
  rides: Ride[];
  addRide: (r: Omit<Ride, 'id'>, id?: string) => string;
  removeRide: (id: string) => void;
  /** Gives a ride a new name. A blank name is ignored. */
  renameRide: (id: string, name: string) => void;
  setSubmission: (id: string, s: SubmissionState) => void;
  /** Notes the group ride and check-in a ride was recorded under. */
  linkRide: (id: string, links: { groupId?: string; checkinId?: string; trailSlug?: string }) => void;
  /** Notes that the rider has been asked how the trail was. */
  markConditionAsked: (id: string) => void;
  /** Stores the moderators' answer on a ride that was sent for review. */
  setOutcome: (id: string, outcome: { status: string; feedback?: string }) => void;
};

/** The rides store. */
export const useRides = create<State>()(
  persist(
    (set) => ({
      rides: [],
      addRide: (r, given) => { const id = given ?? uid(); set((s) => ({ rides: [{ ...r, id }, ...s.rides] })); return id; },
      removeRide: (id) => { noteRemoved('ride', [id]); set((s) => ({ rides: s.rides.filter((r) => r.id !== id) })); },
      renameRide: (id, name) => { const n = name.replace(/\s+/g, ' ').trim().slice(0, 80); if (n) set((s) => ({ rides: s.rides.map((r) => (r.id === id ? { ...r, name: n, updatedAt: Date.now() } : r)) })); },
      setOutcome: (id, o) => set((s) => ({ rides: s.rides.map((r) => (r.id === id && r.submission ? { ...r, submission: { ...r.submission, outcome: { ...o, checkedAt: Date.now() } } } : r)) })),
      markConditionAsked: (id) => set((s) => ({ rides: s.rides.map((r) => (r.id === id ? { ...r, conditionAsked: true } : r)) })),
      linkRide: (id, links) => set((s) => ({ rides: s.rides.map((r) => (r.id === id ? { ...r, ...links, updatedAt: Date.now() } : r)) })),
      setSubmission: (id, submission) => set((s) => ({ rides: s.rides.map((r) => (r.id === id ? { ...r, submission, updatedAt: Date.now() } : r)) })),
    }),
    // Version 1: top speeds of rides saved before they were judged over several steps are worked out again from the saved points.
    // Version 2: the sample ride that test builds saved on every phone is removed.
    // Version 4: top speeds are worked out again: a stop of over a minute used to throw away every speed before it, so a ride left recording read 0.
    // Version 5: the list is put back in date order: rides pulled by a sync used to be added on top, whatever their date.
    {
      name: 'myto-rides', storage: bigStorage, version: 5,
      migrate: (state, from) => {
        let rides = (state as { rides?: Ride[] }).rides ?? [];
        if (from < 4) rides = withCorrectTopSpeeds(rides);
        if (from < 2) rides = withoutSampleRide(rides);
        if (from < 5) rides = newestFirst(rides);
        return { ...(state as object), rides } as State;
      },
    },
  ),
);

/** The total distance of the rider's real rides, leaving out the sample ones. */
export const totalKm = (rides: Ride[]) => rides.filter((r) => !r.sample).reduce((n, r) => n + r.distanceKm, 0);
