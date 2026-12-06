import type { HandoffItem } from '@/api/handoff';

/**
 * How long to wait before asking again, given how many answers in a row were empty. There is no push (it needs a paid Apple account), so a phone in
 * the front has to ask; each ask wakes the radio, so it asks often only while a handoff is likely (just after the app came to the front or one
 * arrived) and settles to every two minutes. A rider who sends from one phone and looks at the other sees it within the wait.
 */
export function pollDelayMs(emptyInARow: number): number {
  if (emptyInARow < 6) return 20_000;
  if (emptyInARow < 18) return 60_000;
  return 120_000;
}

/** The one to open when several are waiting: the newest. The older ones are confirmed too, since opening them in turn would be noise. */
export function latestHandoff(items: HandoffItem[]): HandoffItem | undefined {
  return [...items].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
}

/** What a send came to, in words for the button. */
export function sentWords(sent: number): string {
  if (sent === 0) return 'No other phone found. Open Myto on your other phone, signed in to this account, then try again.';
  return sent === 1 ? 'Sent. It opens on your other phone.' : `Sent to ${sent} phones. It opens on each.`;
}

/**
 * What a received place does on this phone. Not recording: it becomes the ride's destination and the ride page opens on it, as if picked there.
 * Mid-ride the ride is not interrupted or re-planned: the "how to get there" sheet opens over what is on screen, and the rider chooses.
 */
export function applyHandoff(item: HandoffItem, d: { recording: boolean; ask: (to: { lat: number; lng: number }, name: string) => void; openRide: (place: { lat: number; lng: number; name: string }) => void }): void {
  const place = { lat: item.lat, lng: item.lng, name: item.name };
  if (d.recording) d.ask({ lat: item.lat, lng: item.lng }, item.name);
  else d.openRide(place);
}
