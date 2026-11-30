// The one `settings` record, gathered from five stores. Each setting carries the time it was last changed, so two phones merge field by
// field. A setting nobody changed from its default is left out: a new phone's defaults can then never overwrite the rider's choices.

import { isSyncedSettingKey, stableStringify, type SettingStamp, type SyncData } from '@moto-trails/domain';
import { DEFAULT_PREFS } from '@/lib/routing';
import { useAlarms } from '@/store/alarms';
import { useAppearance } from '@/store/appearance';
import { useNotifications } from '@/store/notifications';
import { defaultPrefs } from '@/store/notificationsCore';
import { useRegion } from '@/store/region';
import { useRoutePrefs } from '@/store/routePrefs';
import { useSyncLocal } from '@/store/syncLocal';
import { isApplying } from '../applying';
import { carried, isObject, setCarried, single } from './shared';

type Values = Record<string, unknown>;
type Source = {
  store: { getState(): never; subscribe(f: (s: never, prev: never) => void): unknown; persist: { hasHydrated(): boolean } };
  /** The synced settings a state holds, by sync key. */
  values(state: never): Values;
  /** Whether this version can hold a value under a key of this store. */
  accepts(key: string, v: unknown): boolean;
  /** Stores a value; undefined removes it or puts the default back. */
  write(key: string, v: unknown): void;
  fallback(key: string): unknown;
  owns(key: string): boolean;
};

type Store<S> = { getState(): S; setState(patch: never): void; subscribe(f: (s: S, prev: S) => void): unknown; persist: { hasHydrated(): boolean } };

/** A store whose synced settings are a fixed list of its own fields. */
function fields<S>(prefix: string, store: Store<S>, specs: Record<string, { def: unknown; ok(v: unknown): boolean }>): Source {
  const name = (key: string) => key.slice(prefix.length);
  const owns = (key: string) => key.startsWith(prefix) && Object.prototype.hasOwnProperty.call(specs, name(key));
  return {
    store: store as never, owns,
    values: (s) => Object.fromEntries(Object.keys(specs).map((f) => [prefix + f, (s as Values)[f]])),
    accepts: (key, v) => v === undefined || specs[name(key)]!.ok(v),
    write: (key, v) => store.setState({ [name(key)]: v === undefined ? specs[name(key)]!.def : v } as never),
    fallback: (key) => specs[name(key)]!.def,
  };
}

const flag = (def: boolean) => ({ def, ok: (v: unknown) => typeof v === 'boolean' });

/** A store holding an open set of settings under one field. */
function map(prefix: string, store: Store<never>, read: (s: never) => Values, put: (next: Values) => void, ok: (key: string, v: unknown) => boolean, def: Values = {}): Source {
  const name = (key: string) => key.slice(prefix.length);
  return {
    store: store as never,
    owns: (key) => key.startsWith(prefix),
    values: (s) => Object.fromEntries(Object.entries(read(s)).map(([k, v]) => [prefix + k, v])),
    accepts: (key, v) => v === undefined || ok(name(key), v),
    write(key, v) {
      const { [name(key)]: _old, ...rest } = read(store.getState());
      const value = v === undefined ? def[name(key)] : v;
      put(value === undefined ? rest : { ...rest, [name(key)]: value });
    },
    fallback: (key) => def[name(key)],
  };
}

const SOURCES: Source[] = [
  fields('region.', useRegion as never, {
    unit: { def: null, ok: (v) => v === null || v === 'km' || v === 'mi' },
    home: { def: null, ok: (v) => v === null || typeof v === 'string' },
  }),
  fields('route.', useRoutePrefs as never, Object.fromEntries(Object.entries(DEFAULT_PREFS).map(([k, v]) => [k, flag(v)]))),
  fields('appearance.', useAppearance as never, { inverted: flag(false), mapTilt: flag(true) }),
  map('notifications.', useNotifications as never, (s) => (s as { prefs: Values }).prefs, (prefs) => useNotifications.setState({ prefs: prefs as never }),
    (_k, v) => typeof v === 'boolean' || Number.isFinite(v), defaultPrefs() as unknown as Values),
  map('alarms.', useAlarms as never, (s) => (s as { settings: Values }).settings, (settings) => useAlarms.setState({ settings: settings as never }),
    (k, v) => isObject(v) && v.key === k && typeof v.refId === 'string' && (v.kind === 'trip' || v.kind === 'event') && Number.isFinite(v.leadMin)),
];

const same = (a: unknown, b: unknown) => stableStringify(a) === stableStringify(b);
const sourceOf = (key: string) => (isSyncedSettingKey(key) ? SOURCES.find((s) => s.owns(key)) : undefined);

// Stamps the rider's changes, from the moment this module loads and whether or not sync is on: turning sync on later must know which
// phone chose last. A store being read from the phone, and sync's own writes, are not changes.
for (const source of SOURCES) {
  source.store.subscribe((state, prev) => {
    if (!source.store.persist.hasHydrated() || isApplying()) return;
    const before = source.values(prev), after = source.values(state);
    const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => isSyncedSettingKey(k) && !same(before[k], after[k]));
    if (!changed.length) return;
    const { stamps, unknownSettings } = useSyncLocal.getState();
    const next = { ...stamps }, unknown = { ...unknownSettings };
    // Always past the last one, so a phone with a slow clock can still change a setting it took from another.
    for (const k of changed) { next[k] = Math.max(Date.now(), (next[k] ?? 0) + 1); delete unknown[k]; }
    useSyncLocal.setState({ stamps: next, unknownSettings: unknown });
  });
}

function listed(): Record<string, SettingStamp> {
  const values: Values = Object.assign({}, ...SOURCES.map((s) => s.values(s.store.getState())));
  const { stamps, unknownSettings } = useSyncLocal.getState();
  const out: [string, SettingStamp][] = [];
  for (const key of new Set([...Object.keys(values), ...Object.keys(stamps)])) {
    const source = sourceOf(key);
    if (!source) continue;
    const v = values[key], at = stamps[key];
    if (at !== undefined) out.push([key, v === undefined ? { at } : { at, v }]);
    // Chosen before stamps began: older than any stamped choice.
    else if (v !== undefined && !same(v, source.fallback(key))) out.push([key, { at: 0, v }]);
  }
  return { ...Object.fromEntries(out), ...unknownSettings };
}

export const settingsBinding = single({
  collection: 'settings', stores: [useSyncLocal, ...SOURCES.map((s) => s.store)],
  read() {
    const all = listed(), rest = carried('settings');
    return Object.keys(all).length || Object.keys(rest).length ? { data: { ...rest, fields: all } } : null;
  },
  write(data: SyncData) {
    const { fields: incoming, ...rest } = data;
    setCarried('settings', rest);
    const stamps = { ...useSyncLocal.getState().stamps }, unknown = { ...useSyncLocal.getState().unknownSettings };
    for (const [key, field] of Object.entries(isObject(incoming) ? incoming : {})) {
      if (!isObject(field) || !Number.isFinite(field.at)) continue;
      const source = sourceOf(key);
      if (!source || !source.accepts(key, field.v)) { unknown[key] = field as SettingStamp; delete stamps[key]; continue; }
      if (!same(source.values(source.store.getState())[key], field.v)) source.write(key, field.v);
      stamps[key] = field.at as number;
      delete unknown[key];
    }
    // After the stores: writing them may have stamped the keys with the time now.
    useSyncLocal.setState({ stamps, unknownSettings: unknown });
  },
});
