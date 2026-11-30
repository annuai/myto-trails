// Rides, trips and to-dos. They list and store through the plaintext adapters, so a record hashes the same under both engines: a
// difference would make every ride look edited when a rider moves over, and fork it.

import { TRIP_LINES_FIELD, attachTripLines, detachTripLines, stableStringify, type TripLines } from '@moto-trails/domain';
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import { useRides } from '@/store/rides';
import { useTodos } from '@/store/todos';
import { useTrips } from '@/store/trips';
import { ridesAdapter, todosAdapter, tripsAdapter } from '../adapters';
import type { Binding, FileCodec } from '../binding';
import type { Adapter, ApplyOp } from '../syncCore';
import { decodeTrack, encodeTrack } from '../trackCodec';
import { hydrated } from './shared';

const bind = (collection: 'ride' | 'trip' | 'todo', store: { persist: { hasHydrated(): boolean } }, a: Adapter, file?: FileCodec): Binding => ({
  collection, file, ready: hydrated(store), list: a.list, get: a.get, removedAt: a.removedAt, forgetRemoved: a.forgetRemoved,
  apply: (ops) => a.applyMany!(ops as ApplyOp[]),
});

/** A ride's points and breaks. Kept named when missing: points are never removed from a ride, so a phone without them has lost them. */
const rideTrack: FileCodec = {
  class: 'track', field: 'trackBlob', keepWhenMissing: true,
  pack: (item) => {
    const r = useRides.getState().rides.find((x) => x.id === item.id);
    return { data: item.data, bytes: r && r.points.length > 0 ? encodeTrack(r.points, r.breaks) : null };
  },
  unpack: (data, bytes) => (bytes ? { data, extra: decodeTrack(bytes) } : { data }),
};

/** A trip's imported lines. `mtime: 0` and stable JSON: the same lines must give the same bytes, or they upload every time. */
const tripLines: FileCodec = {
  class: 'track', field: TRIP_LINES_FIELD,
  pack: (item) => {
    const { data, lines } = detachTripLines(item.data);
    return { data, bytes: lines ? gzipSync(strToU8(stableStringify(lines)), { level: 6, mtime: 0 }) : null };
  },
  unpack: (data, bytes) => ({ data: attachTripLines(data, bytes ? (JSON.parse(strFromU8(gunzipSync(bytes))) as TripLines) : null) }),
};

export const rideBinding = bind('ride', useRides, ridesAdapter, rideTrack);
export const tripBinding = bind('trip', useTrips, tripsAdapter, tripLines);
export const todoBinding = bind('todo', useTodos, todosAdapter);
