import { describe, expect, it } from 'vitest';
import { decodeTrace, encodeTrace } from './motionTrace';

describe('motion trace', () => {
  it('round-trips evidence, drops ticks and survives a cut-off last line', () => {
    const text = encodeTrace([{ k: 'gps', t: 1, lat: 1, lng: 2, speed: 3, acc: 4, state: 'riding', sure: 0.9 }, { k: 'tick', t: 2 }, { k: 'shake', t: 3, vib: 0.1, stepHz: 0 }]);
    expect(text.split('\n')).toHaveLength(2);
    expect(decodeTrace(`${text}\n{"k":"gps","t":`).map((e) => e.k)).toEqual(['gps', 'shake']);
  });

  it('keeps the OS confidence apart from the detector’s own', () => {
    const text = encodeTrace([{ k: 'os', t: 1, activity: 'stationary', conf: 0.66, inVehicle: true, state: 'riding', sure: 0.8 }, { k: 'steps', t: 2, state: 'on_foot', sure: 0.7 }]);
    expect(decodeTrace(text)).toEqual([{ k: 'os', t: 1, activity: 'stationary', conf: 0.66, inVehicle: true }, { k: 'steps', t: 2 }]);
  });
  // Before native activity readings, "walking" came from the step counter and `conf` on a line was the detector's.
  it('reads the step lines of an old trace as steps', () => {
    expect(decodeTrace('{"k":"os","t":5,"activity":"walking","state":"on_foot","conf":0.7}')).toEqual([{ k: 'steps', t: 5 }]);
  });
});
