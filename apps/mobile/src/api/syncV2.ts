// Encrypted sync's calls (/api/v1/sync/v2), and the file uploads and downloads to storage.

import type { SyncV2BlobPrepareResponse, SyncV2KeyringRecord, SyncV2Manifest, SyncV2Response, SyncV2Usage } from '@moto-trails/domain';
import type { MediaApi } from '@/lib/sync/media/runMedia';
import type { MigrationApi } from '@/lib/sync/migrateLegacy';
import { SyncKeyRejected, SyncLimited } from '@/lib/sync/runSyncV2';
import { ApiFailure, REQUEST_TIMEOUT_MS, api } from './client';

/** Storage answers 5xx under load ("reduce your request rate"); a file is tried again a few times before the round fails. */
const STORAGE_TRIES = 3;
export async function withStorageRetry(send: () => Promise<{ status: number }>, wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<{ status: number }> {
  let res = await send();
  for (let n = 1; n < STORAGE_TRIES && res.status >= 500; n++) { await wait(1000 * n); res = await send(); }
  return res;
}

/** A file goes straight to or from storage on a signed address, so no token is sent with it. */
async function file(url: string, init: { method: 'GET' | 'PUT'; body?: Uint8Array }): Promise<{ status: number; bytes: Uint8Array }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), REQUEST_TIMEOUT_MS * 3);
  try {
    const res = await fetch(url, {
      method: init.method, signal: ctl.signal,
      // The upload address is signed for this content type and the exact length.
      headers: init.body ? { 'content-type': 'application/octet-stream' } : {},
      body: init.body as BodyInit | undefined,
    });
    return { status: res.status, bytes: res.ok && init.method === 'GET' ? new Uint8Array(await res.arrayBuffer()) : new Uint8Array(0) };
  } catch {
    throw new ApiFailure(0, 'network', 'Cannot reach Moto Trails. Check your connection.');
  } finally { clearTimeout(timer); }
}

const ok = (status: number) => status >= 200 && status < 300;

/** The calls for a token, in the form the engine and the migration need. */
export function syncV2Api(token: string): MigrationApi & MediaApi {
  /** The server's refusals the engine acts on, in its own words. */
  const named = async <T>(call: Promise<T>): Promise<T> => {
    try { return await call; } catch (e) {
      if (e instanceof ApiFailure && e.status === 409 && (e.code === 'key_changed' || e.code === 'no_keyring')) throw new SyncKeyRejected(e.code);
      if (e instanceof ApiFailure && e.status === 429) throw new SyncLimited(e.message);
      throw e;
    }
  };
  /** The signed download address, or null when the server has no such file (yet). */
  const blobUrl = async (id: string): Promise<string | null> => {
    try { return (await api<{ url: string }>(`/sync/v2/blobs/${encodeURIComponent(id)}`, { token })).url; } catch (e) {
      if (e instanceof ApiFailure && e.status === 404) return null;
      throw e;
    }
  };
  return {
    blobUrl,
    sync: (body) => named(api<SyncV2Response>('/sync/v2', { method: 'POST', body, token })),
    manifest: (after) => named(api<SyncV2Manifest>(`/sync/v2/manifest?after=${after}`, { token })),
    prepare: (items) => named(api<SyncV2BlobPrepareResponse>('/sync/v2/blobs/prepare', { method: 'POST', body: { items }, token })),
    async upload(url, bytes) {
      const res = await withStorageRetry(() => file(url, { method: 'PUT', body: bytes }));
      if (!ok(res.status)) throw new ApiFailure(res.status, 'error', `A file could not be saved (${res.status}).`);
    },
    commit: async (id) => { await api('/sync/v2/blobs/commit', { method: 'POST', body: { id }, token }); },
    async getBlob(id) {
      const url = await blobUrl(id);
      if (url === null) return null;
      const res = await file(url, { method: 'GET' });
      if (res.status === 404) return null;
      if (!ok(res.status)) throw new ApiFailure(res.status, 'error', `A file could not be fetched (${res.status}).`);
      return res.bytes;
    },
    getKeyring: () => getSyncKeyring(token),
    async putKeyring(body) {
      try { await api('/sync/v2/keyring', { method: 'PUT', body: { keyring: body.keyring, ifVersion: body.ifVersion }, token }); return 'ok'; } catch (e) {
        if (e instanceof ApiFailure && e.status === 409 && (e.code === 'version_conflict' || e.code === 'key_changed')) return e.code;
        throw e;
      }
    },
    async retireLegacy() {
      try { await named(api('/sync/v2/legacy/retire', { method: 'POST', token })); return 'ok'; } catch (e) {
        if (e instanceof ApiFailure && e.status === 409 && e.code === 'not_migrated') return 'incomplete';
        throw e;
      }
    },
  };
}

/** The wrapped key on the server, or null when there is no cloud copy. */
export async function getSyncKeyring(token: string): Promise<SyncV2KeyringRecord | null> {
  try { return await api<SyncV2KeyringRecord>('/sync/v2/keyring', { token }); } catch (e) {
    if (e instanceof ApiFailure && e.status === 404) return null;
    throw e;
  }
}

/** How much of the encrypted sync allowance is used. */
export const getSyncV2Usage = (token: string) => api<SyncV2Usage>('/sync/v2/usage', { token });
