import { describe, expect, it, vi } from 'vitest';

// The real SQL against an in-memory SQLite, starting from the waypoint table an older version made.
vi.mock('expo-sqlite', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const raw = new DatabaseSync(':memory:');
  raw.exec('CREATE TABLE waypoints (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, kind TEXT)');
  raw.exec("INSERT INTO waypoints (name, lat, lng) VALUES ('Old', 1, 2)");
  const db = {
    execAsync: async (sql: string) => { raw.exec(sql); },
    runAsync: async (sql: string, ...a: (string | number | null)[]) => { raw.prepare(sql).run(...a); },
    getFirstAsync: async (sql: string) => raw.prepare(sql).get() ?? null,
    getAllAsync: async (sql: string) => raw.prepare(sql).all().map((r) => ({ ...r })),
    withTransactionAsync: async (f: () => Promise<void>) => { await f(); },
  };
  return { openDatabaseAsync: async () => db };
});

import { journal } from './journalStore';

describe('the ride journal on disk', () => {
  it('adds the leg columns to an older journal, keeps its rows, and reads leg records back', async () => {
    // A ride left unfinished by the older version: its meta row, written without clearing the old waypoint.
    const { openDatabaseAsync } = await import('expo-sqlite');
    await journal.read();
    await (await openDatabaseAsync('x')).runAsync("INSERT INTO meta (id, started_at, source) VALUES (1, 5, 'gps')");
    await journal.appendWaypoint({ name: 'Coorg', lat: 3, lng: 4, stopId: 's1', leg: 'skipped' });
    expect((await journal.read())!.waypoints).toEqual([{ name: 'Old', lat: 1, lng: 2 }, { name: 'Coorg', lat: 3, lng: 4, stopId: 's1', leg: 'skipped' }]);
  });
});
