import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { House, Map as MapIcon, MapPin, Mountain, Shuffle } from 'lucide-react-native';
import { RANDOM_WARNING } from '@/lib/getLost/terrains';
import type { LatLng } from '@/lib/geo';
import { PlaceSearch } from '@/features/place/PlaceSearch';
import { Button } from '@/ui/Button';
import { ListCard, Row } from '@/ui/ListCard';
import { OsmMap } from '@/ui/map/OsmMap';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';
import { fixed, inkSolid, radius, size } from '@/theme/tokens';
import { useLocation } from '@/store/location';
import { usePlaces } from '@/store/places';

/** The part of the screen's height the map takes when choosing a spot. */
const MAP_SHARE = 0.5;
/** Where the map opens when nothing says where the rider is (no position passed in, none found yet): the middle of India, wide enough to find the way from. */
const FALLBACK_CENTRE: LatLng = { lat: 20.59, lng: 78.96 };

/**
 * Where the ride is going (the group's destination, or the place chosen before a ride). A sheet to search a place (results come up as you type) or to choose one on the map, which opens over it as a
 * second sheet: the map moves under a pin that stays at the middle, and "Set destination" takes the spot under the pin. Picking a search
 * result sets it at once. Either way this closes and the sheet beneath shows the new destination.
 */
export function DestinationSheet({ open, onClose, near, current, onSet, title = 'Destination', hint, query, setLabel = 'Set destination', canType, onClear, lost }: {
  open: boolean; onClose: () => void;
  /** The rider's position: results nearer it come first and the map opens here. */ near?: LatLng;
  /** The destination now, where the map opens when there is one. */ current?: LatLng;
  /** `detail` is a search result's second line (town, state). */ onSet: (p: LatLng, name?: string, detail?: string) => Promise<unknown> | void;
  title?: string;
  /** A line under the search that says whose destination this sets. */ hint?: string;
  /** What the search starts with. */ query?: string;
  /** The button that takes the spot on the map. */ setLabel?: string;
  /** False while the bike is moving (useTypingUnlock): searching is shut, choosing on the map and Home are not. Required, so no screen forgets the gate. */ canType: boolean;
  /** Given when the destination may be removed: shows "Remove the destination" while one is set. */ onClear?: () => void;
  /** Given while the ride's mode is Get lost: a Randomize button (another random place of the same terrain; returns the problem to show, or nothing once one is set) and a way back to the terrain choice. */
  lost?: { onRandomize: () => Promise<string | undefined>; onTerrain: () => void };
}) {
  const [mapOpen, setMapOpen] = useState(false);
  const [centre, setCentre] = useState<LatLng>();
  const [rolling, setRolling] = useState(false);
  const [problem, setProblem] = useState<string>();
  const { height } = useWindowDimensions();
  // Choosing on the map is always offered: it opens on the destination so far, else where the rider is, else the last place the phone knew, else the fallback.
  const fix = useLocation((s) => s.fix);
  const home = usePlaces((s) => s.home);
  const from: LatLng = current ?? near ?? (fix ? { lat: fix.lat, lng: fix.lng } : FALLBACK_CENTRE);
  const done = () => { setMapOpen(false); setProblem(undefined); onClose(); };
  const randomize = async () => {
    if (!lost || rolling) return;
    setRolling(true); setProblem(undefined);
    const p = await lost.onRandomize();
    setRolling(false);
    if (p) setProblem(p); else done();
  };
  const set = async (p: LatLng, name?: string, detail?: string) => { await onSet(p, name, detail); done(); };
  return (
    <>
      <Sheet open={open} title={title} onClose={() => { setMapOpen(false); onClose(); }}>
        {hint ? <Text variant="label" tone="muted">{hint}</Text> : null}
        {lost ? <>
          <Button label={rolling ? 'Finding…' : 'Randomize'} icon={Shuffle} disabled={rolling} onPress={() => void randomize()} />
          <Text variant="label" tone={problem ? 'stop' : 'muted'}>{problem ?? RANDOM_WARNING}</Text>
          <ListCard><Row icon={Mountain} label="Change terrain" onPress={() => { done(); lost.onTerrain(); }} /></ListCard>
        </> : null}
        <PlaceSearch label="Search a place" near={near} disabled={!canType} initialQuery={query} onPick={(p) => void set(p.point, p.name, p.detail)} />
        <ListCard>
          {home ? <Row icon={House} label="Home" sub="Ride home" onPress={() => void set({ lat: home.lat, lng: home.lng }, 'Home')} /> : null}
          <Row icon={MapIcon} label="Choose on the map" sub="Move the map to put the pin on the spot" onPress={() => { setCentre(from); setMapOpen(true); }} />
        </ListCard>
        {onClear && current ? <Button variant="soft" label="Remove the destination" onPress={() => { onClear(); done(); }} /> : null}
      </Sheet>
      <Sheet open={open && mapOpen} title="Choose on the map" onClose={() => setMapOpen(false)}>
        <View style={{ height: height * MAP_SHARE, borderRadius: radius.card, overflow: 'hidden' }}>
          <OsmMap height="fill" pickFrom={from} onCenter={setCentre} radius={radius.card} />
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ marginBottom: size.pin }}><MapPin size={size.pin} color={fixed.white} fill={inkSolid} strokeWidth={size.outline} /></View>
          </View>
        </View>
        <Text variant="label" tone="muted">The pin stays in the middle. Move the map until it is on the spot, then set it.</Text>
        <Button label={setLabel} disabled={!centre} onPress={() => centre && void set(centre)} />
      </Sheet>
    </>
  );
}
