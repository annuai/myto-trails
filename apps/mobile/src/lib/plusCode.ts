import type { LatLng } from '@/lib/geo';

/**
 * Plus Codes (Open Location Code, an open standard, Apache 2.0): Google Maps names a spot with no address by one, e.g. "V9M4+M7W, Chikkanahalli".
 * The code is the coordinates, so it is decoded here with no network and no Google data. A short code (4 letters dropped) needs a reference
 * within about 50 km, such as the town named after it, to restore the dropped part. Spec: github.com/google/open-location-code.
 */
const ALPHABET = '23456789CFGHJMPQRVWX';
const SEP_AT = 8;
const PAIR_RES = [20, 1, 0.05, 0.0025, 0.000125];
const GRID_ROWS = 5;
const GRID_COLS = 4;
const C = '[23456789CFGHJMPQRVWX]';

/**
 * A Plus Code in text: "8FVC9G8F+6X" (full) or "9G8F+6X" (short). Inside a ?q= the "+" may arrive as a space ("V9M4 M7W"), accepted only for
 * a 4+2..3 short code that holds a digit, so two ordinary words are never read as one.
 */
const FULL = new RegExp(`(?:^|[^A-Z0-9])(${C}{8}\\+${C}{2,7})(?![A-Z0-9])`, 'i');
const SHORT = new RegExp(`(?:^|[^A-Z0-9])(${C}{4}[+ ]${C}{2,3})(?![A-Z0-9])`, 'i');

export type FoundCode = { code: string; full: boolean; rest: string };

/** Finds a Plus Code in shared words, normalised ("V9M4+M7W"), and the words around it without it (the town, for a short code). */
export function findPlusCode(text: string): FoundCode | undefined {
  const tidy = (s: string) => s.replace(/^[\s,]+|[\s,]+$/g, '').replace(/\s*,\s*,\s*/g, ', ');
  const full = FULL.exec(text);
  if (full) return { code: full[1].toUpperCase(), full: true, rest: tidy(text.replace(full[1], '')) };
  const short = SHORT.exec(text);
  if (!short || !/\d/.test(short[1])) return undefined;
  return { code: short[1].toUpperCase().replace(' ', '+'), full: false, rest: tidy(text.replace(short[1], '')) };
}

/** The centre of a full code's cell. */
export function decodePlusCode(code: string): LatLng | undefined {
  const digits = code.toUpperCase().replace('+', '').replace(/0+$/, '');
  if (digits.length < 2 || [...digits].some((d) => !ALPHABET.includes(d))) return undefined;
  let lat = -90;
  let lng = -180;
  let latSize = PAIR_RES[0];
  let lngSize = PAIR_RES[0];
  for (let i = 0; i < Math.min(digits.length, 10); i += 2) {
    latSize = lngSize = PAIR_RES[i / 2];
    lat += ALPHABET.indexOf(digits[i]) * latSize;
    lng += ALPHABET.indexOf(digits[i + 1] ?? '2') * lngSize;
  }
  for (const d of digits.slice(10)) {
    latSize /= GRID_ROWS;
    lngSize /= GRID_COLS;
    const n = ALPHABET.indexOf(d);
    lat += Math.floor(n / GRID_COLS) * latSize;
    lng += (n % GRID_COLS) * lngSize;
  }
  return { lat: Math.min(90, lat + latSize / 2), lng: lng + lngSize / 2 };
}

/** The first `length` code digits of a point (no separator): only used to fill in a short code from its reference. */
function encodeDigits(p: LatLng, length: number): string {
  let lat = Math.min(Math.max(p.lat, -90), 90 - 1e-9) + 90;
  let lng = ((((p.lng + 180) % 360) + 360) % 360);
  let out = '';
  for (let i = 0; out.length < length; i++) {
    const res = PAIR_RES[i];
    const a = Math.floor(lat / res);
    const b = Math.floor(lng / res);
    lat -= a * res;
    lng -= b * res;
    out += ALPHABET[a] + ALPHABET[b];
  }
  return out.slice(0, length);
}

/** A short code restored around `near` (the spec's recoverNearest): the spot of that code closest to the reference. */
export function recoverPlusCode(short: string, near: LatLng): LatLng | undefined {
  const sep = short.indexOf('+');
  const missing = SEP_AT - sep;
  if (sep < 0 || missing <= 0 || missing % 2) return undefined;
  const centre = decodePlusCode(encodeDigits(near, missing) + short.replace('+', ''));
  if (!centre) return undefined;
  // The cell the dropped digits name; the spot may sit just over its edge from the reference, so step one cell back toward it.
  const res = 20 ** (2 - missing / 2);
  let { lat, lng } = centre;
  if (near.lat + res / 2 < lat && lat - res >= -90) lat -= res;
  else if (near.lat - res / 2 > lat && lat + res <= 90) lat += res;
  if (near.lng + res / 2 < lng) lng -= res;
  else if (near.lng - res / 2 > lng) lng += res;
  return { lat, lng };
}
