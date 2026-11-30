/**
 * What the sync screens do: create, unlock, change, turn off and delete the encrypted cloud copy (docs/sync-design.md). The rule here:
 * no keyring is uploaded before the rider has been seen to keep its recovery code, and until it is on the server it stays in the
 * Keychain with that code.
 */
import { ApiFailure, api } from '@/api/client';
import { getSyncKeyring, syncV2Api } from '@/api/syncV2';
import { fromBase64, toBase64 } from '@/lib/backup/format';
import {
  changePassphrase, changeRecoveryCode, createKeyring, normalizeRecoveryText, unlockWithPassphrase, unlockWithRecoveryCode, type Progress, type UnlockedKey,
} from '@/lib/syncCrypto';
import { clearPending, forgetSyncKey, readKey, readPending, saveKey, savePending, type PendingSetup } from '@/store/syncKey';
import { useAuth } from '@/store/auth';
import { useMediaQueue } from '@/store/mediaQueue';
import { useSync } from '@/store/sync';
import { disableSync, startSyncV2 } from './syncNow';

/** A failure with words for the rider. */
export class SetupError extends Error {
  constructor(message: string) { super(message); this.name = 'SetupError'; }
}

const LOCKED = 'Sync is locked on this phone. Unlock it first.';
const NO_COPY = 'There is no cloud copy any more. Set up sync again.';
const CHANGED = 'The cloud copy changed on another phone, so this was not saved. Try again.';
const offline = (e: unknown) => e instanceof ApiFailure && e.status === 0;

/** The account's id: what the keyring and every record are sealed to, the same on every phone. */
async function riderId(token: string): Promise<string> {
  const { id } = await api<{ id?: string }>('/me', { token });
  if (!id) throw new SetupError('Encrypted sync is not ready yet. Try again later.');
  return id;
}

/** Makes the key for a new cloud copy and its recovery code. Nothing is sent: the code must be confirmed first. */
export async function prepareNewCopy(token: string, passphrase: string, onProgress?: Progress): Promise<void> {
  const userId = await riderId(token);
  if (await getSyncKeyring(token)) throw new SetupError('Sync is already set up for your account. Unlock it with your passphrase or recovery code.');
  const { keyring, recoveryCode, key } = await createKeyring(userId, passphrase, onProgress);
  await savePending({ kind: 'new', userId, keyId: key.keyId, key: toBase64(key.key), keyring, recoveryCode, confirmed: false }, token);
}

/** Whether what was typed is the code's last group, in any case and with O, I and L read as the code reads them. */
export const matchesLastGroup = (code: string, typed: string) => normalizeRecoveryText(typed) === normalizeRecoveryText(code).slice(-4);

/** The rider has retyped the last group: the keyring may go up. */
export async function confirmRecoveryCode(token: string, typed: string): Promise<'done' | 'waiting' | 'none'> {
  const p = await readPending();
  if (!p) throw new SetupError('This setup is no longer here. Start again.');
  if (!matchesLastGroup(p.recoveryCode, typed)) throw new SetupError('That does not match the last 4 characters of your code.');
  await savePending({ ...p, confirmed: true }, token);
  return finishPending(token);
}

/**
 * Carries a confirmed setup as far as it can go now; safe to call again and again (the sync screen does). `waiting`: not on the server
 * yet. `none`: nothing confirmed is waiting.
 */
export async function finishPending(token: string): Promise<'done' | 'waiting' | 'none'> {
  const p = await readPending();
  if (!p?.confirmed) return 'none';
  return p.kind === 'new' ? finishNewCopy(token, p) : finishNewCode(token, p);
}

async function finishNewCopy(token: string, p: PendingSetup & { kind: 'new' }): Promise<'done' | 'waiting'> {
  const { v2, migration } = useSync.getState();
  // Sync moves past `upload` only once the server has the keyring.
  if (v2?.keyId === p.keyId && migration?.step !== 'upload') { await clearPending(); return 'done'; }
  let there: Awaited<ReturnType<typeof getSyncKeyring>> = null;
  try { there = await getSyncKeyring(token); } catch (e) { if (!offline(e)) throw e; }
  if (there && there.keyId !== p.keyId) {
    await forgetSyncKey();
    throw new SetupError('Sync was set up on another phone first. Unlock it with that passphrase or recovery code. The code you just saved will not work.');
  }
  const key: UnlockedKey = { userId: p.userId, keyId: p.keyId, key: fromBase64(p.key) };
  await saveKey(key, token);
  // Not awaited: the first upload can take long, and sync keeps its own place from here.
  void startSyncV2({ key, keyring: p.keyring });
  return 'waiting';
}

async function finishNewCode(token: string, p: PendingSetup & { kind: 'code' }): Promise<'done' | 'waiting'> {
  try {
    const answer = await syncV2Api(token).putKeyring({ keyring: p.keyring, keyId: p.keyId, ifVersion: p.ifVersion });
    if (answer !== 'ok') {
      const there = await getSyncKeyring(token);
      // The same sealed slot already there: an earlier upload whose answer was lost.
      if (!there || recSlot(there.keyring) !== recSlot(p.keyring)) {
        await clearPending();
        throw new SetupError('The cloud copy changed on another phone, so the new code was not saved. Make a new one again.');
      }
    }
  } catch (e) {
    if (offline(e)) return 'waiting';
    throw e;
  }
  await clearPending();
  return 'done';
}

const recSlot = (keyring: Record<string, unknown>) => (keyring.rec as { ct?: string } | undefined)?.ct;

/** Gives up a setup that is waiting. A new cloud copy that never reached the server leaves nothing behind. */
export const discardPending = () => clearPending();

/** Opens the cloud copy another phone (or an earlier setup) made, and starts syncing with it. */
export async function unlockSync(token: string, secret: { passphrase: string } | { recoveryCode: string }, onProgress?: Progress): Promise<void> {
  const userId = await riderId(token);
  const there = await getSyncKeyring(token);
  if (!there) throw new SetupError(NO_COPY);
  const key = 'passphrase' in secret
    ? await unlockWithPassphrase(there.keyring, userId, secret.passphrase, onProgress)
    : await unlockWithRecoveryCode(there.keyring, userId, secret.recoveryCode, onProgress);
  await saveKey(key, token);
  // Anything waiting was made for a copy this one replaces.
  await clearPending();
  void startSyncV2({ key });
}

async function unlocked(token: string) {
  const key = await readKey();
  if (!key) throw new SetupError(LOCKED);
  const there = await getSyncKeyring(token);
  if (!there) throw new SetupError(NO_COPY);
  return { key, there };
}

/** A new passphrase for the same cloud copy; the recovery code and the other phones are not affected. */
export async function changeSyncPassphrase(token: string, passphrase: string, onProgress?: Progress): Promise<void> {
  const { key, there } = await unlocked(token);
  const keyring = await changePassphrase(there.keyring, key, passphrase, onProgress);
  if ((await syncV2Api(token).putKeyring({ keyring, keyId: key.keyId, ifVersion: there.version })) !== 'ok') throw new SetupError(CHANGED);
}

/** Makes a replacement recovery code. The old one keeps working until the new one is confirmed. */
export async function prepareNewCode(token: string): Promise<void> {
  const { key, there } = await unlocked(token);
  const { keyring, recoveryCode } = await changeRecoveryCode(there.keyring, key);
  await savePending({ kind: 'code', userId: key.userId, keyId: key.keyId, ifVersion: there.version, keyring, recoveryCode, confirmed: false }, token);
}

/** Starts syncing again on a phone that still holds the key. */
export async function turnOnSync(): Promise<void> {
  const key = await readKey();
  if (!key || !useAuth.getState().token) throw new SetupError(LOCKED);
  await startSyncV2({ key });
}

/** Stops syncing on this phone. The cloud copy and the key stay. */
export async function turnOffSync(): Promise<void> {
  // Or a waiting setup would turn sync on again the next time the screen opens.
  await clearPending();
  await disableSync({ eraseCloud: false });
}

/** Deletes the cloud copy (old and encrypted). Throws, keeping everything, when the server could not be told. */
export async function deleteCloudCopy(): Promise<void> {
  await disableSync({ eraseCloud: true });
  // A new cloud copy must not start filling with photos unasked.
  useMediaQueue.getState().reset();
  await forgetSyncKey();
}
