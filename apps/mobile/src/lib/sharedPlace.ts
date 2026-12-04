import type { LatLng } from '@/lib/geo';
import { parseCoordinates } from '@/lib/parseCoordinates';

/** What a share or a paste from Google Maps turned into: a spot (`point`, with the name when one is known), or only words to search for (`search`) when the link holds no coordinates. */
export type SharedPlace = { point: LatLng; name?: string } | { search: string };

const MAPS_URL = /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)[^\s]*/i;
/** Short links hold no coordinates themselves: they have to be followed to the long address they stand for. */
const SHORT_URL = /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl)\//i;

/** The Google Maps link inside shared or pasted text, minus the full stop or bracket a sentence puts after it. */
export function findMapsUrl(text: string): string | undefined {
  return MAPS_URL.exec(text)?.[0].replace(/[.,;:!?)\]]+$/, '');
}

/** The lines of shared text that are not a link (Maps shares "Name", "Address", then the link). */
const wordLines = (text: string): string[] => text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/https?:\/\//i.test(l));

/** The place's name from shared text: its first line, when that line is not a link. A bare link or a sentence with a link in it has none. */
export function nameFromShare(text: string): string | undefined {
  const first = text.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  return first && !/https?:\/\//i.test(first) ? first : undefined;
}

/** The name in a `/maps/place/Name/` address; none for an address that is only coordinates. */
export function nameFromMapsUrl(url: string): string | undefined {
  const m = /\/maps\/place\/([^/@?]+)/.exec(url);
  if (!m) return undefined;
  try {
    const name = decodeURIComponent(m[1].replace(/\+/g, ' ')).trim();
    return name && !parseCoordinates(name) ? name : undefined;
  } catch { return undefined; }
}

/**
 * The place in a query address (`maps?q=Name&ftid=…`, `maps/search/?api=1&query=Name`, `maps/search/12.86,+77.33`). A bare share from iPhone Google Maps lands on one of these
 * with no coordinates and no /maps/place/. Read with a regex: React Native's URL has no working searchParams.
 */
export function queryFromMapsUrl(url: string): string | undefined {
  // A dropped pin often lands on /maps/search/12.86,+77.33 instead of ?q=.
  const m = /[?&](?:q|query)=([^&#]*)/.exec(url) ?? /\/maps\/search\/([^/?#]+)/.exec(url);
  if (!m) return undefined;
  try { return decodeURIComponent(m[1].replace(/\+/g, ' ')).trim() || undefined; } catch { return undefined; }
}

/**
 * Follows a short link's redirects and gives the address it ends on; a phone's fetch follows them, so `url` is the last one. HEAD first: React
 * Native's fetch only answers once the whole body is in, and a Google Maps page is 230 to 800 KB, too slow on a weak signal for the timeout.
 */
export async function fetchFinalUrl(url: string): Promise<{ url: string }> {
  const follow = async (method: 'HEAD' | 'GET') => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    try { return (await fetch(url, { method, signal: ctl.signal })).url || url; } finally { clearTimeout(t); }
  };
  try { return { url: await follow('HEAD') }; } catch { return { url: await follow('GET') }; }
}

/**
 * Turns what Google Maps shares or a rider pastes into a place. Coordinates and long links are read on the spot. A short link (maps.app.goo.gl) is
 * followed to its long address first, which needs a signal. When the address still holds no coordinates (a named place) the shared words come back as
 * `search`, for our own place search: Google's place data is not used (its terms bar storing it or pairing it with our router).
 * `undefined` when the text is not a place at all, or a short link could not be followed and there are no words to search.
 */
export async function resolveSharedPlace(text: string, get: (url: string) => Promise<{ url: string }> = fetchFinalUrl): Promise<SharedPlace | undefined> {
  const url = findMapsUrl(text);
  if (!url) {
    const point = parseCoordinates(text);
    return point ? { point } : undefined;
  }
  const shared = nameFromShare(text);
  const found = (point: LatLng, from: string): SharedPlace => {
    const name = shared ?? nameFromMapsUrl(from);
    return name ? { point, name } : { point };
  };
  const direct = parseCoordinates(url);
  if (direct) return found(direct, url);
  let landed = url;
  if (SHORT_URL.test(url)) {
    try {
      landed = (await get(url)).url;
      const point = parseCoordinates(landed);
      if (point) return found(point, landed);
    } catch { /* offline or blocked: fall through to the words */ }
  }
  const query = queryFromMapsUrl(landed);
  const queryPoint = query ? parseCoordinates(query) : undefined;
  if (queryPoint) return found(queryPoint, landed);
  // Lines join with commas so the name stays its own part for the step-down search (openSharedPlace).
  const words = wordLines(text).join(', ') || nameFromMapsUrl(landed) || query;
  return words ? { search: words } : undefined;
}
