// The phone's files behind the media queue. Originals are only read, except for moving a download into an absent or fetched place.

import { Image } from 'react-native';
import { Directory, File, Paths, UploadType } from 'expo-file-system';
import { SaveFormat, manipulateAsync } from 'expo-image-manipulator';
import { mediaUri } from '@/lib/journalMedia';
import { photoUri } from '@/lib/localMedia';
import { fileSink, withSource } from '@/lib/syncCrypto/deviceFiles';
import type { MediaDevice, MediaRef } from './device';

/** The long side of a photo's sync copy, in pixels, and its JPEG quality. */
const MAX_LONG_SIDE = 1600;
const JPEG_QUALITY = 0.8;
/** A transfer that stalls must not hold the queue for ever. */
const TRANSFER_MS = 180_000;

const root = () => new Directory(Paths.cache, 'sync-media');
const transfers = () => new Directory(root(), 'transfer');
const copies = () => new Directory(root(), 'copies');
const ensure = (d: Directory) => { if (!d.exists) d.create({ intermediates: true, idempotent: true }); return d; };
const remove = (d: Directory) => { if (d.exists) d.delete(); };
const fileOf = (ref: MediaRef) => new File(ref.kind === 'doc' ? photoUri(ref.id) : mediaUri(ref.id, ref.kind));
const copyPrefix = (ref: MediaRef) => `${ref.kind}-${ref.id}~`;

async function withTimeout(signal: AbortSignal, work: (s: AbortSignal) => Promise<void>): Promise<void> {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  const timer = setTimeout(stop, TRANSFER_MS);
  signal.addEventListener('abort', stop);
  if (signal.aborted) stop();
  try { await work(ctl.signal); } finally { clearTimeout(timer); signal.removeEventListener('abort', stop); }
}

export const mediaDevice: MediaDevice = {
  stamp(ref) {
    const f = fileOf(ref);
    return f.exists ? `${f.size}:${f.modificationTime}` : null;
  },

  async outgoing(ref, stamp) {
    const original = fileOf(ref).uri;
    if (ref.kind === 'voice') return original;
    // The stamp is in the name, so a changed photo never reuses an old copy.
    const staged = new File(ensure(copies()), `${copyPrefix(ref)}${stamp.replace(/[^0-9]+/g, '-')}.jpg`);
    // Reused, because a second encode might not give the same bytes, and the file is named by its bytes.
    if (staged.exists) return staged.uri;
    const { width, height } = await Image.getSize(original);
    if (Math.max(width, height) <= MAX_LONG_SIDE) return original;
    const resize = width >= height ? { width: MAX_LONG_SIDE } : { height: MAX_LONG_SIDE };
    const out = await manipulateAsync(original, [{ resize }], { compress: JPEG_QUALITY, format: SaveFormat.JPEG });
    await new File(out.uri).move(staged, { overwrite: true });
    return new File(copies(), staged.name).uri;
  },

  dropOutgoing(ref) {
    if (!copies().exists) return;
    for (const f of copies().list()) if (f instanceof File && f.name.startsWith(copyPrefix(ref))) f.delete();
  },

  read: withSource,

  temp(name) {
    const file = new File(ensure(transfers()), name);
    return {
      uri: file.uri,
      sink: () => fileSink(new File(ensure(transfers()), name)),
      remove: () => { for (const uri of [file.uri, `${file.uri}.part`]) { const f = new File(uri); if (f.exists) f.delete(); } },
    };
  },

  put: (url, uri, signal) => withTimeout(signal, async (s) => {
    // The address is signed for this content type and the file's exact length.
    const res = await new File(uri).upload(url, { httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, headers: { 'content-type': 'application/octet-stream' }, signal: s });
    if (res.status < 200 || res.status >= 300) throw new Error(`upload ${res.status}`);
  }),

  get: (url, uri, signal) => withTimeout(signal, async (s) => { await File.downloadFileAsync(url, new File(uri), { idempotent: true, signal: s }); }),

  place(from, ref, expected) {
    if (mediaDevice.stamp(ref) !== expected) return false;
    const to = fileOf(ref);
    ensure(to.parentDirectory);
    new File(from.uri).moveSync(to, { overwrite: expected !== null });
    return true;
  },

  clearTemp: () => remove(transfers()),
  clearAll: () => remove(root()),
};
