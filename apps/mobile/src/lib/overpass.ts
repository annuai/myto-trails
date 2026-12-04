// Overpass, the free OpenStreetMap query service (no key), as every feature asks it: Get lost's places and the pre-ride check's fuel stops.
import { APP_HEADERS } from './appHeaders';
import { fetchWithTimeout } from './routing';

/**
 * Three public servers asked at once; the first good answer wins and the others are cancelled. Checked 2026-12-03: the main server often
 * turns queries away "at capacity" (502), kumi.systems (dropped) answered 200 with an HTML page saying its database was missing, and
 * mail.ru answered in about 27 seconds. One server at a time with a 25 s timeout failed almost every time, and Get lost told the rider
 * to check a signal that was fine.
 */
export const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
/** Overpass answers a wide query slowly, and a busy server slower still (about 27 s seen on mail.ru): longer than a routing request's timeout. */
const TIMEOUT_MS = 35_000;
/**
 * When every server said it was busy, more rounds after this pause, doubled each time (Overpass asks clients to back off exponentially).
 * Busy servers turn a query away in under a second, so the extra rounds cost seconds, not the minute of a slow answer.
 */
const RETRY_AFTER_MS = 3_000;
const ROUNDS = 3;

/**
 * Why Overpass gave no answer: `offline` when no server could be reached at all (no signal), `busy` when servers answered but without
 * data (at capacity, broken, too slow). The rider is told different things: one is their signal, the other is not.
 */
export class OverpassUnavailable extends Error {
  /** `slow`: a server used its whole timeout, so the round already cost the rider half a minute and is not tried again. */
  constructor(readonly why: 'offline' | 'busy', cause?: unknown, readonly slow = false) { super(`overpass ${why}`, { cause }); this.name = 'OverpassUnavailable'; }
}

type Fetcher = (url: string, init: RequestInit & { signal?: AbortSignal }, ms?: number) => Promise<Response>;
const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError';
const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const abort = () => { clearTimeout(t); reject(abortError()); };
  const t = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
  if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
});

/**
 * The JSON answer to an Overpass `query` (one with `[out:json]`). Throws `OverpassUnavailable` when no server answers with data (after
 * retries if they were only busy), and an AbortError when the caller gave up. `wait` is the pause before the retry (tests pass 0).
 */
export async function askOverpass(query: string, { signal, fetcher = fetchWithTimeout, wait = RETRY_AFTER_MS }: { signal?: AbortSignal; fetcher?: Fetcher; wait?: number } = {}): Promise<{ elements: unknown[] }> {
  const body = `data=${encodeURIComponent(query)}`;
  let failure: OverpassUnavailable | undefined;
  for (let round = 0; round < ROUNDS; round++) {
    if (round) await pause(wait * 2 ** (round - 1), signal);
    try {
      return await askAll(body, signal, fetcher);
    } catch (e) {
      if (isAbort(e) || signal?.aborted) throw abortError();
      failure = e as OverpassUnavailable;
      if (failure.why === 'offline') break; // nothing was reached: waiting will not bring the signal back
      if (failure.slow) break; // a 35 s round, then pauses, then more: the rider has waited long enough (80 s was seen)
    }
  }
  throw failure ?? new OverpassUnavailable('busy');
}

/** One round: every server at once, the first answer with data wins and the rest are cancelled. */
async function askAll(body: string, signal: AbortSignal | undefined, f: Fetcher): Promise<{ elements: unknown[] }> {
  const round = new AbortController();
  const stop = () => round.abort();
  signal?.addEventListener('abort', stop);
  let reached = false, slow = false;
  try {
    return await Promise.any(OVERPASS.map(async (url) => {
      let res: Response;
      try {
        res = await f(url, { method: 'POST', signal: round.signal, headers: { ...APP_HEADERS, 'Content-Type': 'application/x-www-form-urlencoded' }, body }, TIMEOUT_MS);
      } catch (e) {
        // A timeout means the server was there but slow; anything else (a failed fetch) means it could not be reached.
        if (e instanceof Error && /timed out/.test(e.message)) reached = slow = true;
        throw e;
      }
      reached = true;
      if (!res.ok) throw new Error(`overpass ${res.status}`);
      // A broken server can answer 200 with an HTML error page: that fails here, as a busy server, not as an answer with nothing in it.
      const json = (await res.json()) as { elements?: unknown; remark?: unknown };
      if (!Array.isArray(json?.elements)) throw new Error('overpass answered without data');
      // A query the server could not finish comes back as 200 with no elements and a "runtime error" remark. Taken as an answer, it
      // won the race over a slower server that had the places, and Get lost said nothing was there (seen 2026-12-03).
      if (typeof json.remark === 'string' && /error/i.test(json.remark)) throw new Error(`overpass: ${json.remark}`);
      return json as { elements: unknown[] };
    }));
  } catch (e) {
    if (signal?.aborted) throw abortError();
    throw new OverpassUnavailable(reached ? 'busy' : 'offline', e, slow);
  } finally {
    round.abort(); // cancels the servers still working once one has answered
    signal?.removeEventListener('abort', stop);
  }
}
