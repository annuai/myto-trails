// What the Sync screen says about photo sync. Pure, so it can be tested without the screen.

import type { SyncV2Usage } from '@moto-trails/domain';
import type { useMediaQueue } from '@/store/mediaQueue';
import type { Problem } from '../syncView';

const MB = 1024 * 1024;

/** "12.3 of 100 MB". */
export const mediaUsageText = (u: SyncV2Usage): string => `${(u.bytes.media / MB).toFixed(1)} of ${u.maxBytes.media / MB} MB`;

type View = Pick<ReturnType<typeof useMediaQueue.getState>, 'enabled' | 'waiting' | 'status' | 'fullUntil' | 'notice'>;

const files = (n: number) => (n === 1 ? '1 file' : `${n} files`);

export function mediaLines(m: View, now = Date.now()): Problem[] {
  if (!m.enabled) return [{ text: 'Off: this phone sends and fetches no photos or voice notes. Any already in your cloud copy stay there until you delete the cloud copy. Free for everyone for now.', tone: 'muted' }];
  const out: Problem[] = [];
  if (m.fullUntil > now) out.push({ text: 'Your cloud space for photos is full, so new ones stay on this phone. Space from deleted ones comes back after about a month.', tone: 'stop' });
  if (m.notice) out.push({ text: m.notice, tone: 'stop' });
  const { send, fetch, tooLarge } = m.status;
  const waiting = [send ? `${files(send)} to send` : '', fetch ? `${files(fetch)} to fetch` : ''].filter(Boolean).join(', ');
  if (m.waiting === 'wifi') out.push({ text: 'Waiting for Wi-Fi.', tone: 'muted' });
  if (m.waiting === 'offline') out.push({ text: 'No signal. Photos will carry on later.', tone: 'muted' });
  if (m.waiting === 'no_network_info') out.push({ text: 'This version of the app cannot tell whether you are on Wi-Fi. Update the app, or turn off "Only on Wi-Fi".', tone: 'stop' });
  if (waiting) out.push({ text: `${waiting}. This carries on while the app is open.`, tone: 'muted' });
  if (tooLarge) out.push({ text: `${tooLarge === 1 ? '1 file is too large to sync and stays' : `${tooLarge} files are too large to sync and stay`} on this phone.`, tone: 'muted' });
  out.push({ text: 'Included free for everyone for now. Turning this off leaves what was sent in your cloud copy.', tone: 'muted' });
  return out;
}
