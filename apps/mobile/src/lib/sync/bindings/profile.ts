// The rider's contacts, documents, saved places, bike and badges.

import type { DocPhoto } from '@/lib/localMedia/types';
import { useMarks } from '@/store/marks';
import { useMyBikeStore } from '@/store/myBike';
import { usePlaces, type PlaceKind, type SavedPlace } from '@/store/places';
import { useSavedDestinations, type SavedDestination } from '@/store/savedDestinations';
import { useProfile, type Contact, type Licence, type Medical, type Vehicle } from '@/store/profile';
import { removalsOf, useSyncLocal } from '@/store/syncLocal';
import { bindList, type Binding } from '../binding';
import type { Item } from '../syncCore';
import { EMPTIED, carried, clean, hydrated, isObject, keepMedia, mediaRefs, setCarried, single } from './shared';

/**
 * Exactly one primary contact, whatever two phones chose. The latest choice wins (ties by id), so every phone holding the same
 * contacts picks the same one.
 */
export function onePrimary(contacts: Contact[]): Contact[] {
  if (!contacts.length || contacts.filter((c) => c.primary).length === 1) return contacts;
  const marked = contacts.filter((c) => c.primary);
  const rank = (a: Contact, b: Contact) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || (a.id < b.id ? 1 : -1);
  const winner = [...(marked.length ? marked : contacts)].sort(rank)[0]!.id;
  return contacts.map((c) => (c.primary === (c.id === winner) ? c : { ...c, primary: c.id === winner }));
}

export const contactBinding = bindList({
  collection: 'contact', store: useProfile, removals: removalsOf('contact'),
  rows: (s) => s.contacts, write: (contacts: Contact[]) => ({ contacts: onePrimary(contacts) }), idOf: (c) => c.id,
  toItem: ({ id, updatedAt, ...data }) => ({ id, updatedAt, data: clean(data) }),
  toRow: (id, data, updatedAt) => ({ ...data, id, updatedAt }) as unknown as Contact,
});

/** The licence or the vehicle: listed when filled in, or as emptied once the rider has removed it. */
const card = <T extends Licence | Vehicle>(kind: 'licence' | 'vehicle') => single({
  collection: kind, stores: [useProfile],
  read() {
    const s = useProfile.getState();
    const value = s[kind] as T | undefined;
    if (value) { const { updatedAt, ...data } = value; return { updatedAt, data: clean(data) }; }
    const at = s.cleared?.[kind];
    return at === undefined ? null : { updatedAt: at, data: { ...EMPTIED } };
  },
  write(data, updatedAt) {
    const { cleared } = useProfile.getState();
    if (data.cleared === true) useProfile.setState({ [kind]: undefined, cleared: { ...cleared, [kind]: updatedAt } });
    else useProfile.setState({ [kind]: { ...data, updatedAt } });
  },
});
export const licenceBinding = card<Licence>('licence');
export const vehicleBinding = card<Vehicle>('vehicle');

export const medicalBinding = single({
  collection: 'medical', stores: [useProfile],
  read() {
    const { updatedAt, ...fields } = useProfile.getState().medical;
    const data = clean(fields);
    if (Object.keys(data).length) return { updatedAt, data };
    return updatedAt === undefined ? null : { updatedAt, data: { ...EMPTIED } };
  },
  write(data, updatedAt) {
    const { cleared: _, ...fields } = data;
    useProfile.setState({ medical: { ...(fields as Medical), updatedAt } });
  },
});

/** The details of a document photo. The picture travels only through the media queue (../media), when the rider switched that on. */
export const documentBinding = bindList({
  collection: 'document', store: useProfile, removals: removalsOf('document'),
  rows: (s) => s.photos, write: (photos: DocPhoto[]) => ({ photos }), idOf: (p) => p.id,
  toItem: ({ id, ...data }) => ({ id, data: clean(data) }),
  toRow: (id, data, _at, current) => ({ ...keepMedia(data, current), id }) as unknown as DocPhoto,
  refs: mediaRefs,
});

const PLACES: PlaceKind[] = ['home', 'work'];
function placeItem(kind: PlaceKind): Item | undefined {
  const s = usePlaces.getState();
  const place = s[kind];
  if (place) return { id: kind, updatedAt: place.setAt, data: clean(place) };
  const at = s.cleared?.[kind];
  // Listed emptied, like a one-record collection: removing both places would otherwise look like a store that failed to load.
  return at === undefined ? undefined : { id: kind, updatedAt: at, data: { ...EMPTIED } };
}
/** Home and Work. The count of rides that ended elsewhere stays on the phone. */
export const placeBinding: Binding = {
  collection: 'place',
  ready: hydrated(usePlaces),
  list: () => PLACES.flatMap((k) => placeItem(k) ?? []),
  get: (id) => (PLACES.includes(id as PlaceKind) ? placeItem(id as PlaceKind) : undefined),
  apply(ops) {
    const s = usePlaces.getState();
    const patch: Partial<Record<PlaceKind, SavedPlace | undefined>> = {};
    const cleared = { ...s.cleared };
    const endStrikes = { ...s.endStrikes };
    for (const op of ops) {
      const kind = op.id as PlaceKind;
      if (!PLACES.includes(kind)) continue;
      const next = op.type === 'put' && op.data.cleared !== true ? (op.data as unknown as SavedPlace) : undefined;
      // Another position is another place: what rides said about the old one does not count against it.
      if (next && (next.lat !== s[kind]?.lat || next.lng !== s[kind]?.lng)) endStrikes[kind] = 0;
      patch[kind] = next;
      if (op.type === 'put' && !next) cleared[kind] = op.updatedAt; else delete cleared[kind];
    }
    usePlaces.setState({ ...patch, cleared, endStrikes });
  },
};

export const bikeBinding = single({
  collection: 'bike', stores: [useMyBikeStore, useSyncLocal],
  read() {
    const { bike, removed } = useMyBikeStore.getState();
    // Null alone is a rider who never chose a bike.
    return bike || (bike === null && removed) ? { data: { ...carried('bike'), bike } } : null;
  },
  write(data) {
    const { bike, ...rest } = data;
    setCarried('bike', rest);
    useMyBikeStore.setState(isObject(bike) ? { bike: bike as never, removed: false } : { bike: null, removed: true });
  },
});

export const badgesBinding = single({
  collection: 'badges', stores: [useMarks, useSyncLocal],
  read() {
    const { held, services } = useMarks.getState();
    const rest = carried('badges');
    return Object.keys(held).length || services || Object.keys(rest).length ? { data: { ...rest, held, services } } : null;
  },
  write(data) {
    const { held, services, ...rest } = data;
    setCarried('badges', rest);
    useMarks.setState({ held: isObject(held) ? (held as Record<string, number>) : {}, services: typeof services === 'number' ? services : 0 });
  },
});

/** Places the rider saved by name to go to again: a list like contacts, newest first on every phone. */
export const savedPlaceBinding = bindList({
  collection: 'saved_place', store: useSavedDestinations, removals: removalsOf('saved_place'),
  rows: (s) => s.places, write: (places: SavedDestination[]) => ({ places }), idOf: (p) => p.id,
  toItem: ({ id, updatedAt, ...data }) => ({ id, updatedAt, data: clean(data) }),
  toRow: (id, data, updatedAt) => ({ ...data, id, updatedAt }) as unknown as SavedDestination,
  insert: (added, kept) => [...added, ...kept],
});
