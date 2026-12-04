import { useEffect, useRef, useState } from 'react';
import { Crosshair, Globe, MapPin } from 'lucide-react-native';
import { parseCoordinates } from '@/lib/parseCoordinates';
import { findMapsUrl, resolveSharedPlace, type SharedPlace } from '@/lib/sharedPlace';
import { searchPlaces, type Place, type PlaceResults } from '@/lib/placeSearch';
import { searchCentre, type SearchScope } from '@/lib/placeScope';
import type { LatLng } from '@/lib/geo';
import { asText, distanceKm } from '@/lib/units';
import { useLocation } from '@/store/location';
import { usePlaces } from '@/store/places';
import { Field } from '@/ui/Field';
import { ListCard, Row } from '@/ui/ListCard';
import { Text } from '@/ui/Text';

const MIN_CHARS = 3;
const WAIT_MS = 350;

/** How a place is described: where it is, and how far when it is beyond "nearby". */
export const placeSub = (p: Place): string | undefined => [p.detail, p.farKm ? `${asText(distanceKm(p.farKm))} away` : ''].filter(Boolean).join(' · ') || undefined;

/**
 * Search as you type, around the rider: `near` (the map or last stop being planned), else where the phone is, else Home. Far places are left out
 * unless nothing is nearby or the rider taps "Search everywhere". Picking a result hands it up and clears the box, ready for the next stop.
 */
export function PlaceSearch({ near, onPick, label = 'Add a place', disabled, initialQuery = '' }: { near?: LatLng; onPick: (p: Place) => void; label?: string; /** What the box starts with: a place known only by name, to be found on the map. */ initialQuery?: string; /** Typing is not allowed now (the bike is moving): the box is shown but cannot be written in. */ disabled?: boolean }) {
  const fix = useLocation((s) => s.fix);
  const home = usePlaces((s) => s.home);
  const centre = searchCentre(near, fix, home);
  const centreRef = useRef(centre);
  useEffect(() => { centreRef.current = centre; });
  const [q, setQ] = useState(initialQuery);
  const [scope, setScope] = useState<SearchScope>('nearby');
  const [found, setFound] = useState<PlaceResults>();
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const query = q.trim();
  // A Google Maps link (a share code) is followed to where it points; `shared.for` is the text it answers, so a stale answer is never shown for newer text.
  const [shared, setShared] = useState<{ for: string; place?: SharedPlace }>();
  const mapsLink = !!findMapsUrl(query);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- no link in the box: drop the old answer
    if (!mapsLink) { setShared(undefined); return; }
    let live = true;
    void resolveSharedPlace(query).then((place) => { if (live) setShared({ for: query, place }); });
    return () => { live = false; };
  }, [query, mapsLink]);
  const answer = shared?.for === query ? shared.place : undefined;
  const reading = mapsLink && shared?.for !== query;
  // Coordinates pasted from Google Maps are a place already: no search, one row to go there. A link with only a named place searches by the shared words.
  const coords = parseCoordinates(query);
  const pasted = coords ? { point: coords, name: undefined } : answer && 'point' in answer ? answer : undefined;
  const searchText = answer && 'search' in answer ? answer.search : query;
  const skipSearch = !!pasted || (mapsLink && !(answer && 'search' in answer));

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starting a request: it has to mark itself as loading before the answer comes back
    setOffline(false);
    if (searchText.length < MIN_CHARS || skipSearch) { setFound(undefined); setBusy(false); return; }
    setBusy(true);
    const ctl = new AbortController();
    const t = setTimeout(() => {
      searchPlaces(searchText, { near: centreRef.current, scope, signal: ctl.signal })
        .then((r) => { setFound(r); setBusy(false); })
        .catch((e: Error) => { if (e.name === 'AbortError') return; setFound(undefined); setOffline(true); setBusy(false); });
    }, WAIT_MS);
    return () => { clearTimeout(t); ctl.abort(); };
    // The centre is read when the search starts; moving the map or adding a stop must not restart a search that is already running.
  }, [searchText, skipSearch, scope]);

  return (
    <>
      <Field label={label} value={q} onChangeText={(t) => { setQ(t); setScope('nearby'); }} placeholder="Search a place, or paste coordinates or a Google Maps link" autoCorrect={false} returnKeyType="search" editable={!disabled} />
      {disabled ? <Text variant="label" tone="muted">Stop to search. You can still choose on the map.</Text> : null}
      {offline ? <Text variant="label" tone="stop">Search needs a connection.</Text> : null}
      {reading ? <Text variant="label" tone="muted">Reading the Google Maps link…</Text> : null}
      {mapsLink && !reading && !pasted && !(answer && 'search' in answer) ? <Text variant="label" tone="muted">Could not read that link. Check the signal, or paste the coordinates.</Text> : null}
      {pasted ? (
        <ListCard>
          <Row icon={Crosshair} label={pasted.name ? `Navigate to ${pasted.name}` : 'Navigate to coordinates'} sub={`${pasted.point.lat.toFixed(5)}, ${pasted.point.lng.toFixed(5)}`} chevron={false}
            onPress={() => { onPick({ name: pasted.name ?? 'Pasted spot', detail: '', point: pasted.point }); setQ(''); setFound(undefined); setScope('nearby'); }} />
        </ListCard>
      ) : null}
      {found?.widened ? <Text variant="label" tone="muted">Nothing nearby, so this searched everywhere.</Text> : null}
      {found?.places.length ? (
        <ListCard>
          {found.places.map((p, i) => <Row key={`${p.name}-${i}`} icon={MapPin} label={p.name} sub={placeSub(p)} chevron={false} onPress={() => { onPick(p); setQ(''); setFound(undefined); setScope('nearby'); }} />)}
          {found.limited ? <Row icon={Globe} label="Search everywhere" sub="Not what you wanted? Look beyond this area." chevron={false} onPress={() => setScope('everywhere')} /> : null}
        </ListCard>
      ) : found && !busy && !pasted ? <Text variant="label" tone="muted">Nothing found for “{searchText}”. Try another spelling.</Text> : null}
    </>
  );
}
