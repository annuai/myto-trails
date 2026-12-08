import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Crosshair, Globe, History, MapPin, Pencil, Star, X } from 'lucide-react-native';
import { parseCoordinates } from '@/lib/parseCoordinates';
import { findMapsUrl, resolveSharedPlace, type SharedPlace } from '@/lib/sharedPlace';
import { searchPlaces, type Place, type PlaceResults } from '@/lib/placeSearch';
import { matchRecents, recentSub, samePlace, type RecentPlace, type RecentSource } from '@/lib/recentPlaces';
import { searchCentre, type SearchScope } from '@/lib/placeScope';
import type { LatLng } from '@/lib/geo';
import { asText, distanceKm } from '@/lib/units';
import { useLocation } from '@/store/location';
import { usePlaces } from '@/store/places';
import { useRecentPlaces } from '@/store/recentPlaces';
import { useSavePlaceAsk, useSavedDestinations, type SavedDestination } from '@/store/savedDestinations';
import { space } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { IconButton } from '@/ui/IconButton';
import { Field } from '@/ui/Field';
import { ListCard, Row } from '@/ui/ListCard';
import { Text } from '@/ui/Text';
import { TextButton } from '@/ui/TextButton';

const MIN_CHARS = 3;
const WAIT_MS = 350;
/** Recent places shown before anything is typed, until the rider asks for all of them. */
const RECENT_FIRST = 5;
/** Recent places shown above the search results that match what is typed. */
const RECENT_MATCHES = 3;
/** Typed characters before recent places are matched: one letter matches nearly every place. */
const RECENT_MIN_CHARS = 2;

/** A spinner and what it is waiting for, so a slow connection reads as working rather than stuck. */
function Waiting({ label }: { label: string }) {
  const { c } = useTheme();
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      <ActivityIndicator size="small" color={c.accent} />
      <Text variant="label" tone="muted">{label}</Text>
    </View>
  );
}

/**
 * A recent place: tap to go there again. The star saves it under a name (or, once saved, edits the saved one); the cross removes it from
 * recents, since where the rider has been is private.
 */
function RecentRow({ r, savedAs, onPick }: { r: RecentPlace; savedAs?: SavedDestination; onPick: (r: RecentPlace) => void }) {
  const { open } = useSavePlaceAsk.getState();
  return <Row icon={History} label={r.name} sub={recentSub(r)} chevron={false} onPress={() => onPick(r)}
    right={<View style={{ flexDirection: 'row' }}>
      <IconButton icon={Star} label={savedAs ? `Edit saved place ${savedAs.name}` : `Save ${r.name}`} plain tone={savedAs ? 'accent' : 'muted'}
        onPress={() => open(savedAs ?? { name: r.name, detail: r.detail, lat: r.lat, lng: r.lng })} />
      <IconButton icon={X} label={`Remove ${r.name} from recent places`} plain tone="muted" onPress={() => useRecentPlaces.getState().remove(r.at)} />
    </View>} />;
}

/** A saved place: tap to go there; the pencil renames or removes it. */
function SavedRow({ s, onPick }: { s: SavedDestination; onPick: (s: SavedDestination) => void }) {
  return <Row icon={Star} label={s.name} sub={s.detail} chevron={false} onPress={() => onPick(s)}
    right={<IconButton icon={Pencil} label={`Rename or remove ${s.name}`} plain tone="muted" onPress={() => useSavePlaceAsk.getState().open(s)} />} />;
}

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
  const [allRecents, setAllRecents] = useState(false);
  const [allSaved, setAllSaved] = useState(false);
  const recents = useRecentPlaces((s) => s.places);
  const saved = useSavedDestinations((s) => s.places);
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

  // Every place picked here is kept in recent places, so it is offered again before anything is typed.
  const pick = (p: Place, from: RecentSource = 'search') => {
    useRecentPlaces.getState().add({ name: p.name, detail: p.detail || undefined, lat: p.point.lat, lng: p.point.lng, from });
    onPick(p); setQ(''); setFound(undefined); setScope('nearby'); setAllRecents(false); setAllSaved(false);
  };
  const pickRecent = (r: RecentPlace) => pick({ name: r.name, detail: r.detail ?? '', point: { lat: r.lat, lng: r.lng } }, r.from);
  const pickSaved = (s: SavedDestination) => pick({ name: s.name, detail: s.detail ?? '', point: { lat: s.lat, lng: s.lng } });
  const savedAs = (r: RecentPlace) => saved.find((s) => samePlace(s, r));
  const matching = query.length >= RECENT_MIN_CHARS && !pasted && !mapsLink;
  // Saved first, then recents, then the search: a place already listed higher up is left out lower down, so none shows twice.
  const matchedSaved = matching ? matchRecents(saved, query, RECENT_MATCHES) : [];
  const matched = matching ? matchRecents(recents.filter((r) => !savedAs(r)), query, RECENT_MATCHES) : [];
  const listed = [...matchedSaved, ...matched];
  const results = found?.places.filter((p) => !listed.some((r) => samePlace(r, { name: p.name, ...p.point }))) ?? [];
  const shownRecents = allRecents ? recents : recents.slice(0, RECENT_FIRST);
  const shownSaved = allSaved ? saved : saved.slice(0, RECENT_FIRST);

  return (
    <>
      <Field label={label} value={q} onChangeText={(t) => { setQ(t); setScope('nearby'); }} placeholder="Search a place, or paste coordinates or a Google Maps link" autoCorrect={false} returnKeyType="search" editable={!disabled} />
      {disabled ? <Text variant="label" tone="muted">Stop to search. You can still choose on the map.</Text> : null}
      {offline ? <Text variant="label" tone="stop">{recents.length ? 'Search needs a connection. Your recent places still work.' : 'Search needs a connection.'}</Text> : null}
      {reading ? <Waiting label="Reading the Google Maps link…" /> : busy ? <Waiting label="Searching…" /> : null}
      {!query && saved.length ? (
        <>
          <Text variant="label" tone="muted">Saved</Text>
          <ListCard>
            {shownSaved.map((s) => <SavedRow key={s.id} s={s} onPick={pickSaved} />)}
            {!allSaved && saved.length > RECENT_FIRST ? <Row icon={Star} label={`Show all ${saved.length} saved places`} chevron={false} onPress={() => setAllSaved(true)} /> : null}
          </ListCard>
        </>
      ) : null}
      {!query && recents.length ? (
        <>
          <Text variant="label" tone="muted">Recent</Text>
          <ListCard>
            {shownRecents.map((r) => <RecentRow key={r.at} r={r} savedAs={savedAs(r)} onPick={pickRecent} />)}
            {!allRecents && recents.length > RECENT_FIRST ? <Row icon={History} label={`Show all ${recents.length} recent places`} chevron={false} onPress={() => setAllRecents(true)} /> : null}
          </ListCard>
          {allRecents ? <TextButton label="Clear all recent places" onPress={() => { useRecentPlaces.getState().clear(); setAllRecents(false); }} /> : null}
        </>
      ) : null}
      {listed.length ? <ListCard>{matchedSaved.map((s) => <SavedRow key={s.id} s={s} onPick={pickSaved} />)}{matched.map((r) => <RecentRow key={r.at} r={r} onPick={pickRecent} />)}</ListCard> : null}
      {mapsLink && !reading && !pasted && !(answer && 'search' in answer) ? <Text variant="label" tone="muted">Could not read that link. Check the signal, or paste the coordinates.</Text> : null}
      {pasted ? (
        <ListCard>
          <Row icon={Crosshair} label={pasted.name ? `Navigate to ${pasted.name}` : 'Navigate to coordinates'} sub={`${pasted.point.lat.toFixed(5)}, ${pasted.point.lng.toFixed(5)}`} chevron={false}
            onPress={() => pick({ name: pasted.name ?? 'Pasted spot', detail: '', point: pasted.point }, mapsLink ? 'maps' : 'search')} />
        </ListCard>
      ) : null}
      {found?.widened ? <Text variant="label" tone="muted">Nothing nearby, so this searched everywhere.</Text> : null}
      {found && results.length ? (
        <ListCard>
          {results.map((p, i) => <Row key={`${p.name}-${i}`} icon={MapPin} label={p.name} sub={placeSub(p)} chevron={false} onPress={() => pick(p)} />)}
          {found.limited ? <Row icon={Globe} label="Search everywhere" sub="Not what you wanted? Look beyond this area." chevron={false} onPress={() => setScope('everywhere')} /> : null}
        </ListCard>
      ) : found && !busy && !pasted && !listed.length ? <Text variant="label" tone="muted">Nothing found for “{searchText}”. Try another spelling.</Text> : null}
    </>
  );
}
