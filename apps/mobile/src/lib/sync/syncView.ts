// Which sync screen the rider sees and what it says is wrong. Pure, so it can be tested without the screen.

import { specOf } from '@moto-trails/domain';
import type { Migration } from './migrateLegacy';
import { splitV2, type V2State } from './syncCoreV2';

/** What the server said about the cloud copy. */
export type CloudState = { status: 'loading' | 'error' | 'none' } | { status: 'some'; keyId: string };

export type ViewInput = {
  signedIn: boolean;
  pending: { confirmed: boolean } | null;
  cloud: CloudState;
  /** The key id of the data key this phone holds for the signed-in rider. */
  localKeyId: string | null;
  sync: { enabled: boolean; v2: Pick<V2State, 'keyId'> | null; migration: Pick<Migration, 'keyId'> | null };
};

/** `update-old`: on the plaintext sync of earlier versions, which keeps working until a passphrase is set. */
export type SyncViewName = 'signed-out' | 'finish-setup' | 'loading' | 'unknown' | 'no-copy' | 'update-old' | 'locked' | 'off' | 'on';

export function syncView({ signedIn, pending, cloud, localKeyId, sync }: ViewInput): SyncViewName {
  if (!signedIn) return 'signed-out';
  if (pending && !pending.confirmed) return 'finish-setup';
  const { enabled, v2, migration } = sync;
  const old = enabled && !v2 && !migration;
  // This phone holds the key its sync state is for.
  const mine = !!localKeyId && (migration ?? v2)?.keyId === localKeyId;
  if (cloud.status === 'some') {
    if (localKeyId !== cloud.keyId) return 'locked';
    return mine && enabled ? 'on' : 'off';
  }
  if (cloud.status === 'none') {
    // This phone made the key and its upload has not happened yet.
    if (mine && migration) return enabled ? 'on' : 'off';
    return old ? 'update-old' : 'no-copy';
  }
  if (mine) return enabled ? 'on' : 'off';
  if (old) return 'update-old';
  return cloud.status === 'loading' ? 'loading' : 'unknown';
}

export type Problem = { text: string; tone: 'stop' | 'muted' };

type ProblemInput = {
  lastError: string | null; blocked: 'quota' | 'scope' | null; skipped: number; held?: number;
  v2: Pick<V2State, 'problem' | 'unreadable' | 'baseline'> | null;
  migration: Pick<Migration, 'step' | 'note'> | null;
};

const items = (n: number, one: string, many: string) => (n === 1 ? `1 item ${one}` : `${n} items ${many}`);

/** Everything the rider should know about, worst first. */
export function syncProblems(s: ProblemInput): Problem[] {
  const out: Problem[] = [];
  const stop = (text: string) => out.push({ text, tone: 'stop' });
  const note = (text: string) => out.push({ text, tone: 'muted' });
  if (s.v2?.problem === 'key_changed') stop('Sync was reset. Unlock again.');
  if (s.v2?.problem === 'no_keyring') stop('Your cloud copy was removed. Set up sync again.');
  if (s.blocked === 'quota') stop('Your cloud copy is full. Delete things you no longer need and the rest will follow.');
  if (s.lastError) stop(s.lastError);
  if (s.migration) note(s.migration.note ?? (s.migration.step === 'upload' ? 'Waiting to finish setting up. It will carry on when there is a connection.' : 'Moving your things into the encrypted copy.'));
  const held = s.held ?? 0;
  if (held > 0) note(`Sync did not delete ${held === 1 ? '1 item' : `${held} items`}: too many went missing at once.`);
  if (s.skipped > 0) note(`${items(s.skipped, 'is too large to sync and stays', 'are too large to sync and stay')} on this phone.`);
  if (s.v2?.unreadable.length) note(`${items(s.v2.unreadable.length, 'in your cloud copy could not be read, so this phone left it', 'in your cloud copy could not be read, so this phone left them')} alone.`);
  const newer = Object.entries(s.v2?.baseline ?? {}).filter(([k, b]) => b.v > (specOf(splitV2(k).c)?.v ?? b.v)).length;
  if (newer) note(`${items(newer, 'was saved by a newer version of Myto Moto. Update the app to sync your changes to it', 'were saved by a newer version of Myto Moto. Update the app to sync your changes to them')}.`);
  // The engine puts some of these in `lastError` too.
  return out.filter((p, i) => out.findIndex((x) => x.text === p.text) === i);
}
