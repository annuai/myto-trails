import type { Activity, Evidence } from './motionFusion';

/** One line of a motion trace: a piece of evidence and the state the detector gave after it. */
export type TraceLine = Evidence & { state?: Activity; /** the detector's confidence; `conf` belongs to the OS reading */ sure?: number };

/** Ticks are left out: replaying regenerates them. One JSON object per line, so a long ride can be written as it goes. */
export const encodeTrace = (lines: TraceLine[]): string => lines.filter((l) => l.k !== 'tick').map((l) => JSON.stringify(l)).join('\n');

/** Reads a trace back into evidence for lib/motionReplay. Lines that are not valid are skipped. */
export function decodeTrace(text: string): Evidence[] {
  const out: Evidence[] = [];
  for (const line of text.split('\n')) {
    try {
      const parsed = JSON.parse(line) as Evidence & { state?: Activity; sure?: number; conf?: number };
      if (!parsed || typeof parsed.t !== 'number') continue;
      const { sure, ...e } = parsed;
      delete e.state;
      // Old traces fed the step counter as an OS "walking" and put the detector's confidence in `conf`; they have no `sure`.
      if (e.k === 'os' && sure === undefined && e.activity === 'walking') out.push({ k: 'steps', t: e.t });
      else if (e.k === 'gps' || e.k === 'shake' || e.k === 'os' || e.k === 'steps') out.push(e);
    } catch { /* a cut-off last line */ }
  }
  return out;
}
