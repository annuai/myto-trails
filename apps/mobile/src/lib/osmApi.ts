import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { secureRandomBytes } from '@/lib/backup/crypto';
import { keychainStorage } from '@/store/authStorage';
import { authorizeUrl, challengeFor, codeFromRedirect, multipartBody, OSM_API, OSM_REDIRECT, OSM_SITE, osmConfigured, randomToken, tokenBody } from './osm';

// The OpenStreetMap token lives in the Keychain / Keystore, like the app's own sign-in token. The web test build has no such store.
const KEY = 'myto-osm-token';
// Sharing is retried in the background with the phone locked, so the token goes through keychainStorage: a bare read there was an unhandled
// rejection, "User interaction is not allowed" (Sentry MYTO-MOBILE-4).
const keychain = (onUnreadable: () => void = () => {}) => keychainStorage(SecureStore, onUnreadable);
const vault = {
  /** null: no token. undefined: it cannot be read right now (phone locked), which must not be taken for signed out. */
  get: async (): Promise<string | null | undefined> => {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(KEY) ?? null;
    let unreadable = false;
    const token = await keychain(() => { unreadable = true; }).getItem(KEY);
    return unreadable ? undefined : token;
  },
  set: (v: string) => (Platform.OS === 'web' ? Promise.resolve(void globalThis.localStorage?.setItem(KEY, v)) : keychain().setItem(KEY, v)),
  del: () => (Platform.OS === 'web' ? Promise.resolve(void globalThis.localStorage?.removeItem(KEY)) : keychain().removeItem(KEY)),
};

/** Signs the rider in to OpenStreetMap in the system browser and keeps the token. They see OpenStreetMap's own page, so we never see a password. */
export async function connectOsm(): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!osmConfigured()) return { ok: false, error: 'Sharing with OpenStreetMap is not set up in this build yet.' };
  // Not expo-crypto's getRandomBytes: it can answer with Math.random in a development build.
  const verifier = randomToken(await secureRandomBytes(32)), state = randomToken(await secureRandomBytes(16));
  try {
    const res = await WebBrowser.openAuthSessionAsync(authorizeUrl({ challenge: challengeFor(verifier), state }), OSM_REDIRECT);
    if (res.type !== 'success') return { ok: false, error: 'The sign-in was not finished.' };
    const got = codeFromRedirect(res.url, state);
    if ('error' in got) return { ok: false, error: got.error };
    const r = await fetch(`${OSM_SITE}/oauth2/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: tokenBody(got.code, verifier) });
    const body = (await r.json().catch(() => ({}))) as { access_token?: string; error?: string };
    // invalid_client: the registration on openstreetmap.org is marked confidential, which needs a secret an app cannot keep. It must be a public client (PKCE only).
    if (body.error === 'invalid_client') return { ok: false, error: 'OpenStreetMap does not accept this app registration (it must be a public client). The app needs a new OpenStreetMap client id.' };
    if (!r.ok || !body.access_token) return { ok: false, error: 'OpenStreetMap did not accept the sign-in.' };
    await vault.set(body.access_token);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not reach OpenStreetMap. Check the connection and try again.' };
  }
}

/** Forgets the saved OpenStreetMap token. */
export const disconnectOsm = (): Promise<void> => vault.del();
/** True when the rider has connected OpenStreetMap, false when not, undefined when the token cannot be read right now (phone locked). */
export const hasOsmToken = async (): Promise<boolean | undefined> => {
  const token = await vault.get();
  return token === undefined ? undefined : !!token;
};

/** 'sent'; 'auth' when the sign-in has lapsed or was withdrawn; 'refused' when OpenStreetMap will not take this trace; 'later' when it could not be reached. */
export type UploadResult = 'sent' | 'auth' | 'refused' | 'later';

/** Uploads a GPX trace to OpenStreetMap with the saved token. */
export async function uploadTrace(gpx: string): Promise<UploadResult> {
  const token = await vault.get();
  // The phone locked since the last check: keep the ride queued, the sign-in has not lapsed.
  if (token === undefined) return 'later';
  if (!token) return 'auth';
  try {
    const boundary = `myto${randomToken(await secureRandomBytes(12))}`;
    const r = await fetch(`${OSM_API}/api/0.6/gpx/create`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/form-data; boundary=${boundary}` }, body: multipartBody(boundary, gpx) });
    if (r.ok) return 'sent';
    if (r.status === 401 || r.status === 403) return 'auth';
    return r.status >= 500 || r.status === 429 ? 'later' : 'refused';
  } catch {
    return 'later';
  }
}
