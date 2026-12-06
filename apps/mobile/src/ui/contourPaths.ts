// The topographic lines of the Contour look, as SVG paths. Pure and deterministic: the same seed always draws the same hill, so a page
// does not change its lines between visits, and nothing is stored (each view works its lines out once, when it is laid out).
// A marching-squares terrain (real, continuous contour lines) was tried on 2026-12-03 and dropped: it drew many more lines across the
// top of every page, which read darker and busier than these rings.

/** A small seeded random number generator (mulberry32), so the lines are the same on every phone and every visit. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export type ContourPath = { d: string; /** Every fourth ring is an index contour, drawn heavier, as on a survey map. */ index: boolean };

/**
 * Closed, nested rings around one or two peaks, like a hill on a survey map, filling a `width` x `height` box (the rings run off its edges).
 * `rings` is how many lines each peak gets; `steps` the points on each ring (more is smoother).
 */
export function contourPaths({ width, height, seed = 1, rings = 7, steps = 48 }: { width: number; height: number; seed?: number; rings?: number; steps?: number }): ContourPath[] {
  if (width <= 0 || height <= 0) return [];
  const r = rng(seed);
  const span = Math.max(width, height);
  const peaks = [{ x: width * (0.62 + r() * 0.3), y: height * (0.1 + r() * 0.35) }, { x: width * (r() * 0.3), y: height * (0.75 + r() * 0.4) }];
  const out: ContourPath[] = [];
  for (const [pi, peak] of peaks.entries()) {
    // Each ring's wobble: three sine terms whose phases are fixed per peak, so neighbouring rings stay roughly parallel, like real contours.
    const phase = [r() * Math.PI * 2, r() * Math.PI * 2, r() * Math.PI * 2];
    const count = pi === 0 ? rings : Math.ceil(rings / 2);
    for (let i = 1; i <= count; i++) {
      const base = (span * 0.11) * i;
      const pts: [number, number][] = [];
      for (let s = 0; s < steps; s++) {
        const a = (s / steps) * Math.PI * 2;
        const wobble = 1 + 0.16 * Math.sin(2 * a + phase[0]!) + 0.09 * Math.sin(3 * a + phase[1]! + i * 0.25) + 0.05 * Math.sin(5 * a + phase[2]!);
        const rad = base * wobble;
        pts.push([peak.x + Math.cos(a) * rad * 1.25, peak.y + Math.sin(a) * rad * 0.8]);
      }
      out.push({ d: smooth(pts), index: out.length % 4 === 0 });
    }
  }
  return out;
}

/** A closed path through the points, as Catmull-Rom curves turned into cubic beziers, so the ring has no corners. */
function smooth(p: [number, number][]): string {
  const n = p.length;
  const at = (i: number) => p[(i + n) % n]!;
  const f = (v: number) => v.toFixed(1);
  let d = `M${f(p[0]![0])} ${f(p[0]![1])}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d + 'Z';
}

