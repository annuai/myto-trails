// What the live screen's question card says for each leg question (lib/legs), and the places "Another place" offers.

import { countdownSec, type DayProgress, type LegAnswer, type LegPrompt, type LegStop } from './legs';

/** A question as a card: a title, one line on what happens by itself, and the answers, the main one first. */
export type LegCard = { title: string; note: string; actions: { label: string; answer: LegAnswer }[] };

/** The card for a question about the place called `name`. Null when there is nothing to show (`waiting` included). */
export function cardWords(p: LegPrompt, name: string, now: number): LegCard | null {
  const s = countdownSec(p, now);
  switch (p.kind) {
    case 'offTo': return { title: `Off to ${name}?`, note: s === null ? 'Starts when you ride off' : `Starts in ${s} s`, actions: [{ label: 'Go', answer: 'go' }, { label: 'Not now', answer: 'notNow' }] };
    case 'showLine': return { title: 'Show the route on the map?', note: s === null ? name : `${name} · shows in ${s} s`, actions: [{ label: 'Show route', answer: 'yes' }, { label: 'No', answer: 'no' }] };
    // "Keep it" is the main answer: doing nothing already skips.
    case 'skip': return { title: `Skip ${name}?`, note: `Skipping in ${s} s`, actions: [{ label: 'Keep it', answer: 'keep' }, { label: 'Skip', answer: 'skip' }] };
    case 'undo': return { title: `Skipped ${name}`, note: 'It stays on the day', actions: [{ label: 'Undo', answer: 'undo' }] };
    default: return null;
  }
}

/**
 * Whether the quiet "Day's places" button shows: no question is on the card, the bike stands (picking is not for a moving one), and
 * there is somewhere to head for or a leg to stop.
 */
export const showPlacesButton = (s: { card: boolean; active: boolean; canChoose: boolean; ahead: number; guiding: boolean }): boolean =>
  !s.card && s.active && s.canChoose && (s.ahead > 0 || s.guiding);

/** The places a rider can head to instead: those with a point, done ones included (choosing one reopens it). */
export const placeRows = (stops: LegStop[], progress: DayProgress): { id: string; name: string; sub?: string }[] =>
  stops.filter((s) => s.point).map((s) => ({
    id: s.id, name: s.name,
    sub: progress[s.id] === 'arrived' ? 'Reached' : progress[s.id] === 'skipped' ? 'Skipped' : s.via ? 'Pass through' : undefined,
  }));
