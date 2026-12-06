import { describe, expect, it } from 'vitest';
import { arrivalVisit } from './arrival';

const first = () => 0;
const tap = (id: string, body?: string, route = '/ride') => ({ id, route, body });

describe('arrivalVisit', () => {
  it('speaks for each ride nudge, with the notification text under Pillion\'s line and his button leading to its route', () => {
    const v = arrivalVisit(tap('nudge:weather:weather:2026-12-05:v0', 'Sunny, 27°C and dry.', '/ride'), first)!;
    expect(v).toMatchObject({ pose: 'weather-sky', title: 'Pillion checked the sky', body: 'Sunny, 27°C and dry.', button: "Let's ride", route: '/ride' });
  });

  it('has a line for every nudge kind', () => {
    for (const t of ['first', 'lapse', 'weekend', 'weather', 'club', 'milestone', 'photos', 'home', 'standing']) expect(arrivalVisit(tap(`nudge:${t}:k:v0`), first), t).toBeDefined();
  });

  it('covers to-dos, services, the bike check and the evening before versus the day of a trip', () => {
    expect(arrivalVisit(tap('todo:a:2026-12-01:0'), first)!.title).toBe('The bike could use a hand');
    expect(arrivalVisit(tap('svc:a:0'), first)!.button).toBe('Open to-dos');
    expect(arrivalVisit(tap('check:trip:x:2026-12-01'), first)!.button).toBe('Start the check');
    expect(arrivalVisit(tap('trip:x:2026-12-01:eve'), first)!.pose).toBe('map-reading');
    expect(arrivalVisit(tap('trip:x:2026-12-01:day0:pre'), first)!).toMatchObject({ title: 'Ride day', pose: 'ride-day' });
  });

  it('falls back to a line of its own when the notification had no text', () => {
    expect(arrivalVisit(tap('nudge:first:first:1:v0'), first)!.body).toBe('Ten minutes is enough to start.');
  });

  it('stays out of Pillion\'s own visits, a paused ride and alarms, which go straight to their screen', () => {
    for (const id of ['pillion:rest:1', 'ride:paused:1', 'alarm:g:1', 'nudge:unknown:k']) expect(arrivalVisit(tap(id), first), id).toBeUndefined();
  });
});
