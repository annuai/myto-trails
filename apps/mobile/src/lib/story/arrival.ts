import type { PillionPose } from './moment';
import type { Visit, VisitId } from './visits';

/** A tapped notification: its id, where it points, and the text it showed. */
export type Tap = { id: string; route: string; title?: string; body?: string };

type Arrival = { visit: VisitId; pose: PillionPose; titles: string[]; button: string; /** Said when the notification carried no text of its own. */ fallback: string };

const WAIT: PillionPose = 'waiting-for-a-ride';
const MAP: PillionPose = 'map-reading';

/**
 * What Pillion says when a rider arrives from a notification, one entry per context. The title is Pillion's voice; the line under it is the
 * notification's own text (the weather, the trail, the to-do), so the facts are never written twice. `visit` only picks how the dialog
 * draws it (the waving dog is for `hello`), the pose is what the rider sees.
 */
const NUDGE: Record<string, Arrival> = {
  first: { visit: 'waiting', pose: WAIT, titles: ['Pillion is by the bike', 'Ready when you are'], button: 'Start a ride', fallback: 'Ten minutes is enough to start.' },
  lapse: { visit: 'waiting', pose: WAIT, titles: ['The bike and I are right here', 'No rush, Pillion is waiting'], button: 'Start a ride', fallback: 'Even a short loop counts.' },
  weekend: { visit: 'map', pose: MAP, titles: ['Pillion is eyeing the weekend', 'Weekend plans?'], button: 'See the plan', fallback: 'Got a route in mind?' },
  weather: { visit: 'waiting', pose: 'weather-sky', titles: ['Pillion checked the sky', 'Pillion says it is a good one'], button: "Let's ride", fallback: 'Good riding weather.' },
  club: { visit: 'map', pose: 'club-ride', titles: ['Your club is riding', 'Pillion has the route out'], button: 'See the ride', fallback: 'Your club would like to see you there.' },
  milestone: { visit: 'finished', pose: 'milestone-odometer', titles: ['Nearly there', 'Pillion is counting kilometres'], button: 'Go for a ride', fallback: 'One good ride gets you there.' },
  photos: { visit: 'finished', pose: 'tired-happy', titles: ['Good ride, Pillion says', 'Tired and happy'], button: 'Share photos', fallback: 'Add a few photos for your club.' },
  home: { visit: 'finished', pose: 'tired-happy', titles: ['Heading home?', 'Pillion is ready to head back'], button: 'Show me the way', fallback: 'The way back is one tap away.' },
  standing: { visit: 'finished', pose: 'standing-up', titles: ['Pillion is standing tall', 'A good month'], button: 'See how', fallback: 'You are riding well this month.' },
};

const UPKEEP: Arrival = { visit: 'waiting', pose: 'bike-care', titles: ['The bike could use a hand', 'Pillion nudged the bike'], button: 'Open to-dos', fallback: 'Something is due.' };
const TRIP_EVE: Arrival = { visit: 'map', pose: MAP, titles: ["Tomorrow's ride", 'Pillion has the map out'], button: 'Open the trip', fallback: 'Check your list before you go.' };
const TRIP_DAY: Arrival = { visit: 'waiting', pose: 'ride-day', titles: ['Ride day', 'Pillion is ready to go'], button: 'Open the trip', fallback: 'Have a safe one.' };
const CHECK: Arrival = { visit: 'waiting', pose: 'pre-ride-check', titles: ['Two minutes before we go', 'A quick look at the bike'], button: 'Start the check', fallback: 'Tyres, brakes, chain, lights.' };

/** The arrival for a notification id, or undefined for one Pillion stays out of (a ride in progress, an alarm, his own visits). */
function pick(id: string): Arrival | undefined {
  const [kind, type] = id.split(':');
  if (kind === 'nudge') return type ? NUDGE[type] : undefined;
  if (kind === 'todo' || kind === 'svc') return UPKEEP;
  if (kind === 'check') return CHECK;
  if (kind === 'trip') return id.endsWith(':eve') ? TRIP_EVE : TRIP_DAY;
  return undefined;
}

/**
 * Pillion's landing for a tapped notification: a visit whose button goes where the notification pointed. A rider who is mid-ride is not
 * shown this (the caller checks), and `pillion:` visits, `ride:paused` and alarms go straight to their screen as before.
 * `rand` picks Pillion's line (injected so tests are exact).
 */
export function arrivalVisit(tap: Tap, rand: () => number = Math.random): Visit | undefined {
  const a = pick(tap.id);
  if (!a) return undefined;
  const title = a.titles[Math.min(a.titles.length - 1, Math.floor(rand() * a.titles.length))]!;
  return { id: a.visit, pose: a.pose, title, body: tap.body?.trim() || a.fallback, button: a.button, route: tap.route };
}
