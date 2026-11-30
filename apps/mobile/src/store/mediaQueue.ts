// Photo sync on this phone: the rider's two switches and what the queue knows about each file (lib/sync/media).

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { bigStorage } from './persist';

/** What the queue knows about one journal or document file, by `collection:localId`. */
export type MediaItem = {
  /** Whose file is on this phone: made here (never overwritten), or fetched from the cloud copy. */
  from: 'here' | 'cloud';
  /** The cloud name this phone's file was last matched with, and the file's size and date (`stamp`) then. */
  blob?: string;
  stamp?: string;
  /** The encrypted size, to ask the server about the file again. */
  size?: number;
  /** The server holds `blob` (last confirmed at `checkedAt`). */
  done?: true;
  checkedAt?: number;
  /** The record names bytes this phone does not have, though it has a file of its own: neither is touched. */
  foreign?: true;
  problem?: 'too_large' | 'quota' | 'failed';
  /** A failed step is not tried again before `until`, unless the file or its name changes (`on`). */
  wait?: { on: string; until: number; tries: number };
};

/** Why nothing is moving: the rider asked for Wi-Fi, there is no connection, or this build cannot tell what the connection is. */
export type MediaWaiting = 'wifi' | 'offline' | 'no_network_info' | null;

type Data = {
  /** Off until the rider turns it on, on each phone separately. */
  enabled: boolean;
  wifiOnly: boolean;
  /** The cloud copy `items` describes. */
  keyId: string | null;
  /** The cloud copy the switch was turned on for; null until the first run after turning it on. */
  allowed: string | null;
  items: Record<string, MediaItem>;
  /** The cloud space is full: nothing new is offered to the server before this time. */
  fullUntil: number;
  /** Counts for the Sync screen, from the last run. */
  status: { send: number; fetch: number; tooLarge: number; sent: number };
  waiting: MediaWaiting;
  /** The server's words when it limited uploads. */
  notice: string | null;
};
type State = Data & {
  setEnabled(enabled: boolean): void;
  setWifiOnly(wifiOnly: boolean): void;
  /** "Sync now": stop waiting after failures and a full cloud. */
  retry(): void;
  reset(): void;
};

const clean = (): Data => ({ enabled: false, wifiOnly: true, keyId: null, allowed: null, items: {}, fullUntil: 0, status: { send: 0, fetch: 0, tooLarge: 0, sent: 0 }, waiting: null, notice: null });

export const useMediaQueue = create<State>()(
  persist(
    (set) => ({
      ...clean(),
      setEnabled: (enabled) => set({ enabled, allowed: null, waiting: null, notice: null }),
      setWifiOnly: (wifiOnly) => set({ wifiOnly, waiting: null }),
      retry: () => set((s) => ({ fullUntil: 0, notice: null, items: Object.fromEntries(Object.entries(s.items).map(([k, { wait: _, ...x }]) => [k, x])) })),
      reset: () => set(clean()),
    }),
    // A row per file: with a long journal this outgrows one Android storage row.
    { name: 'myto-sync-media', storage: bigStorage },
  ),
);
