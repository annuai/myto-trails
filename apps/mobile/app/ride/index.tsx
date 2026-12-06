import { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutAnimation, Linking, Platform, UIManager, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { BellRing, House, MapPin, Pause, Route as RouteIcon, Shuffle, Users } from 'lucide-react-native';
import { CheckinSheet } from '@/features/CheckinSheet';
import { DestinationOption } from '@/features/trip/DestinationOption';
import { useReducedMotion } from '@/ui/motion';

import { DestinationSheet } from '@/features/group/DestinationSheet';
import { useDirections } from '@/features/ride/useDirections';
import { StartBar, TrailHint } from '@/features/trip/RideStartActions';
import { useGuideTarget } from '@/store/guideTarget';
import { useLegs } from '@/store/legs';
import { goHome } from '@/features/home/goHome';
import { usePlaces } from '@/store/places';
import { useRideDraft } from '@/store/rideDraft';
import { findHabits } from '@/lib/habit';
import { rideTitle } from '@/lib/rideTitle';
import { asText, distanceKm, durationParts } from '@/lib/units';
import { chooseDayRoute, rideLoneTrail, startTodaysRide, startTrip } from '@/features/trip/startTrip';
import { RouteSheet } from '@/features/ride/RouteSheet';
import { SendToPhoneButton } from '@/features/handoff/SendToPhoneButton';
import { GetLostSheet } from '@/features/ride/GetLostSheet';
import { terrainLabel, useGetLost } from '@/features/ride/useGetLost';
import { RANDOM_WARNING } from '@/lib/getLost/terrains';
import { plannedSlots, slotTimeText } from '@/lib/plannedRides';
import { useTrips } from '@/store/trips';
import { radius, space } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { GroupSheet } from '@/features/GroupSheet';
import { GroupIntroSheet } from '@/features/group/GroupIntroSheet';
import { GroupStart } from '@/features/group/GroupStart';
import { useGroupSession } from '@/features/group/useGroupSession';
import { startSignIn } from '@/lib/signIn';
import { SegmentedTabs } from '@/ui/SegmentedTabs';
import { useGroupIntro, useGroupIntroDue } from '@/store/groupIntro';
import { clockLabel } from '@/lib/community';
import { SIM_GROUP_ID } from '@/lib/groupSim';
import { prepareSimRide, SIM_TRAIL_SLUG } from '@/lib/simRide';
import { useSimRide } from '@/store/simRide';
import { useCompanion } from '@/store/companion';
import { needsSettings } from '@/lib/rideAccess';
import { needsAlwaysExplainer, requestRideLocationAccess, rideLocationAccess } from '@/lib/backgroundLocation';
import { motionAskDue } from '@/lib/motionAsk';
import { requestActivityPermission } from '@/lib/osActivity';
import { useTypingUnlock } from '@/lib/useCanType';
import { useMotionAsk } from '@/store/motionAsk';
import { useLocation } from '@/store/location';
import { useRecorder } from '@/store/recorder';
import { OsmMap } from '@/ui/map/OsmMap';
import { dueInfo } from '@/lib/todos';
import { papersSummary, paperStatus } from '@/lib/documentEntries';
import { todayISO } from '@/lib/dates';
import { dayIndexOn, dayTitle, dayTrail, tripStatus, type DayTrail } from '@/lib/tripPlan';
import { tripChecks } from '@/lib/tripReadiness';
import { useProfile } from '@/store/profile';
import { totalKm, useRides } from '@/store/rides';
import { useTodos } from '@/store/todos';
import { useTrailStore } from '@/store/trails';
import { Button } from '@/ui/Button';
import { ChoiceChip, StatusChip, type Status } from '@/ui/Chip';
import { BackHeader, PageTitle, SectionTitle } from '@/ui/Header';
import { ListCard, Row } from '@/ui/ListCard';
import { Columns } from '@/ui/Columns';
import { Screen } from '@/ui/Screen';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';
import { track } from '@/lib/analytics';

// Android animates layout changes only once asked; without it the chosen card would jump open.
if (Platform.OS === 'android') UIManager.setLayoutAnimationEnabledExperimental?.(true);

type Check = { label: string; status: Status; word: string; go?: string };

/** The phone's position as soon as there is one, or nothing after `ms`. */
async function fixWithin(ms: number): Promise<{ lat: number; lng: number } | undefined> {
  const end = Date.now() + ms;
  for (;;) {
    const f = useLocation.getState().fix;
    if (f) return { lat: f.lat, lng: f.lng };
    if (Date.now() >= end) return undefined;
    await new Promise((r) => setTimeout(r, 300));
  }
}

/** Record, ready: where are you going, the map, what we can truly check before a ride, then one big Start. */
export default function RideReady() {
  const router = useRouter();
  const home = usePlaces((s) => s.home);
  const { c: colors } = useTheme();
  const { autostart, mode, checkin: checkinParam, pick: pickParam } = useLocalSearchParams<{ autostart?: string; mode?: string; checkin?: string; pick?: string }>();
  const running = useRecorder((s) => s.status === 'running');
  const [source, setSource] = useState<'gps' | 'sim'>('gps');
  /** A simulated ride with a made-up group riding the test route, for trying the live map, the turns and the group on one phone. */
  const [simGroup, setSimGroup] = useState(false);
  /** What the simulated ride is doing before it starts: finding the phone's position, then the road to the trail. */
  const [simNote, setSimNote] = useState<string>();
  const noisy = useSimRide((s) => s.noisy);
  const lowBattery = useSimRide((s) => s.lowBattery);
  const mapDebug = useSimRide((s) => s.mapDebug);
  const [explain, setExplain] = useState(false);
  const [askMotion, setAskMotion] = useState(false);
  const [checkinOpen, setCheckinOpen] = useState(checkinParam === '1');
  const [groupOpen, setGroupOpen] = useState(false);
  // Solo or with a group. A group that is on always shows as Group; the first time this screen opens, the explainer opens over it.
  const [together, setTogether] = useState(mode === 'group');
  const introDue = useGroupIntroDue();
  const [howOpen, setHowOpen] = useState(false);
  const showHow = howOpen || introDue;
  const closeHow = () => { setHowOpen(false); useGroupIntro.getState().markSeen(); };
  const checkin = useCompanion((s) => s.checkin);
  const group = useCompanion((s) => s.group);
  const session = useGroupSession();
  const live = useCompanion((s) => s.live);
  const groupMode = !!group || together;
  const [signInProblem, setSignInProblem] = useState<string>();
  const autoPause = useCompanion((s) => s.autoPause);
  const { licence, vehicle, contacts } = useProfile();
  const rides = useRides((s) => s.rides);
  const { offline, nextTrip } = useTrailStore();
  const todos = useTodos((s) => s.todos);
  const overdue = todos.filter((t) => dueInfo(t, totalKm(rides)).state === 'overdue').length;
  const trail = nextTrip;
  const trips = useTrips((s) => s.trips);
  // Planned rides for today, closest to the time now first. A trail picked on its own page (no trip) gets a card too.
  const slots = useMemo(() => plannedSlots(trips, new Map(trips.map((t) => [t.id, rides.filter((r) => t.rideIds.includes(r.id)).map((r) => r.startedAt)]))), [trips, rides]);
  const loneTrail = trail && !slots.some((s) => dayTrail(s.trip.days?.[s.dayIndex])?.slug === trail.slug) ? trail : undefined;
  // The trip under way (or ready to start) adds its own rows: today's route and how much of the pack list is done.
  const trip = useTrips((s) => s.trips.find((t) => { const st = tripStatus(t, todayISO()); return st === 'active' || st === 'ready'; }));
  const pack = todos.filter((t) => !!trip && t.tripId === trip.id);
  const fix = useLocation((s) => s.fix);
  const gpsError = useLocation((s) => s.error);
  // Start looking for the rider as soon as this screen opens, so a fix is ready by the time the ride starts.
  useEffect(() => (source === 'gps' || simGroup ? useLocation.getState().acquire() : undefined), [source, simGroup]);
  const here = useMemo(() => (fix ? { lat: fix.lat, lng: fix.lng } : undefined), [fix]);
  /** The place the rider chose to ride to, and the road to it from where they are: shown on the map with the time it takes. */
  // Kept for this session so leaving this page and coming back finds the place still chosen (see store/rideDraft).
  const dest = useRideDraft((s) => s.dest);
  const setDest = useRideDraft((s) => s.setDest);
  const [destOpen, setDestOpen] = useState(false);
  /** Get lost: the terrain asked for (set while the place came from it) and the sheet to choose one. */
  const lost = useRideDraft((s) => s.lost);
  const setLost = useRideDraft((s) => s.setLost);
  const [lostOpen, setLostOpen] = useState(false);
  const getLost = useGetLost(here);
  const [routeOpen, setRouteOpen] = useState(false);
  /** An imported GPX track waiting for this ride, and the route of its own a recording ride is following. */
  const gpxTrack = useRideDraft((s) => s.track);
  const adhoc = useLegs((s) => (s.plan && 'adhoc' in s.plan ? s.plan.adhoc[0] : undefined));
  const lineShown = useLegs((s) => s.lineShown);
  const routeName = (running ? adhoc?.name : gpxTrack?.name) ?? trail?.name;
  const canSearch = useTypingUnlock(destOpen);
  // In Group mode the place is the group's: once there is a group it is the one the leader pinned, before that the one chosen for it.
  const groupDest = group && live.regroup ? { lat: live.regroup.lat, lng: live.regroup.lng, name: live.regroup.note ?? 'A spot on the map' } : undefined;
  const mapDest = group ? groupDest ?? dest : dest;
  const { directions: toDest, failed: toDestFailed } = useDirections(here, mapDest, { reroute: false });

  const gps: Check = source === 'sim' ? { label: 'GPS', status: 'unknown', word: 'Simulated' }
    : fix ? (fix.accuracy === undefined || fix.accuracy <= 30 ? { label: 'GPS', status: 'good', word: fix.accuracy ? `Good, ±${Math.round(fix.accuracy)} m` : 'Good' } : { label: 'GPS', status: 'caution', word: `Weak, ±${Math.round(fix.accuracy)} m` })
    : gpsError ? { label: 'GPS', status: 'stop', word: 'No location' } : { label: 'GPS', status: 'unknown', word: 'Looking…' };
  const checks: Check[] = [
    gps,
    contacts.length ? { label: 'Emergency contact', status: 'good', word: 'Set', go: '/documents/contacts' } : { label: 'Emergency contact', status: 'caution', word: 'Add one', go: '/documents/contacts' },
    overdue ? { label: 'To-dos', status: 'caution', word: `${overdue} overdue`, go: '/todos' } : { label: 'To-dos', status: 'good', word: 'Up to date' },
  ];
  // Papers are a one-time, optional setup. Here they are one row, and only while something needs the rider's attention.
  const papers = papersSummary(paperStatus(licence, vehicle));
  if (papers) checks.push({ label: 'Documents', status: papers.status, word: papers.word, go: '/documents' });
  if (trip) {
    const day = trip.days?.[dayIndexOn(trip, todayISO()) ?? 0];
    for (const c of tripChecks({ places: day?.stops?.filter((s) => !s.via).length ?? 0, pack: { total: pack.length, done: pack.filter((t) => t.done).length } })) checks.push({ ...c, go: `/trips/${trip.id}` });
  }
  if (trail) checks.push(offline[trail.slug] ? { label: `Offline pack: ${trail.name}`, status: 'good', word: 'Ready' } : { label: `Offline pack: ${trail.name}`, status: 'caution', word: 'Not downloaded', go: `/trail/${trail.slug}` });

  // The answers to "Where are you going?", closest planned ride first. The first is chosen until the rider picks another.
  type Choice = { key: string; title: string; sub?: string; trail?: DayTrail; word: string; chip?: { status: Status; label: string }; onNavigate?: () => void; onStart: () => void };
  const picked = useRideDraft((s) => s.picked);
  const setPicked = useRideDraft((s) => s.setPicked);
  const choices: Choice[] = [
    ...slots.map((s): Choice => {
      const first = s.dayIndex === 0 && !s.trip.startedAt;
      const dayOf = dayTrail(s.trip.days?.[s.dayIndex]);
      const when = slotTimeText(s.sinceMin, s.trip.startTime ?? 0);
      return { key: `${s.trip.id}:${s.dayIndex}`, title: s.trip.name, sub: [dayTitle(s.trip.days?.[s.dayIndex]), when].filter(Boolean).join(' · '), trail: dayOf, word: first ? 'Start trip' : `Record day ${s.dayIndex + 1}`, chip: dayOf ? { status: dayOf.status, label: dayOf.statusLabel } : undefined,
        onNavigate: () => chooseDayRoute(s.trip.id, s.date), onStart: () => (first ? startTrip(s.trip.id, router) : startTodaysRide(s.trip.id, router)) };
    }),
    ...(loneTrail ? [{ key: 'trail', title: loneTrail.name, sub: 'Your next ride', trail: loneTrail, word: 'Start ride', chip: { status: loneTrail.status, label: loneTrail.statusLabel }, onStart: () => { rideLoneTrail(loneTrail); void start(); } }] : []),
    ...(gpxTrack ? [{ key: 'track', title: gpxTrack.name, sub: 'Imported track, for this ride only', word: 'Start ride', onStart: () => { useGuideTarget.getState().clear(); useLegs.getState().start({ adhoc: [gpxTrack] }); void start(); } }] : []),
    // A place of their own: the road to it, and how long it takes, show on the map before the ride starts.
    ...(source === 'gps' ? [{ key: 'place', title: 'Set a destination', sub: dest ? dest.name : 'Pick a place and see the road, and how long it takes.', word: dest ? `Ride to ${dest.name}` : 'Choose a place', onStart: () => { if (!dest) { setDestOpen(true); return; } useLegs.getState().clear(); void start(); } }] : []),
    // A random place of a chosen terrain, set as the destination the same way "Set a destination" sets one (see lib/getLost).
    ...(source === 'gps' ? [{ key: 'lost', title: 'Get lost', sub: dest && lost ? `${dest.name} · ${terrainLabel(lost.terrain)}` : 'Pick a terrain and we pick the place. Totally random.', word: dest && lost ? `Ride to ${dest.name}` : 'Pick a terrain', onStart: () => { if (!dest || !lost) { setLostOpen(true); return; } useLegs.getState().clear(); void start(); } }] : []),
    // A trip day chosen for a start that never recorded must not follow another kind of ride, so those choices drop it.
    { key: 'free', title: 'Roam free', sub: 'Nowhere to be. Ride wherever the road pulls you.', word: 'Start roaming', onStart: () => { useTrailStore.getState().cancelPlan(); useGuideTarget.getState().clear(); useLegs.getState().clear(); void start(); } },
  ];
  // Planned rides first; with none, roaming is the quick answer and the rider opens "Set a destination" when they want one.
  // One greeting for the moment, from the day, the hour and the rider's usual times. It always fits on two lines.
  const [clockNow] = useState(Date.now);
  const title = rideTitle({ now: new Date(clockNow), habits: useMemo(() => findHabits(rides, clockNow), [rides, clockNow]), rides: rides.length, planned: slots.length > 0 || !!loneTrail });
  const chosen = choices.find((c) => c.key === picked) ?? choices.find((c) => c.key !== 'place' && c.key !== 'lost')!;
  // The road to a place shows on the map for a place chosen to ride to, and in Group mode for the group's.
  const showDest = groupMode ? !!mapDest : !!dest && (chosen.key === 'place' || chosen.key === 'lost');

  /** The simulated group rides the real road from where this phone is to the trail's start. Without a position or a connection it rides the built-in test loop instead, and says so. */
  const prepareSim = async () => {
    useSimRide.getState().clear();
    setSimNote('Finding your location…');
    const here = await fixWithin(10_000);
    if (!here) { setSimNote('No location yet, so the built-in test loop is used.'); return; }
    setSimNote('Finding the road to the trail…');
    try { useSimRide.getState().set(await prepareSimRide(here, SIM_TRAIL_SLUG)); setSimNote(undefined); }
    catch { setSimNote('The road could not be found, so the built-in test loop is used.'); }
  };
  const begin = async () => {
    // false means an unfinished ride is still on disk: go home, where it is offered for saving or discarding.
    if (!running && source === 'sim' && simGroup) await prepareSim();
    if (!running && source === 'sim' && simGroup) useCompanion.getState().setGroup({ id: SIM_GROUP_ID, code: 'SIMGRP', name: 'Simulated group ride', role: 'leader' });
    // A place chosen here is what the ride guides to, whether it is starting now or is already recording. A trail still in hand
    // would take the screen's guidance over, so the place replaces it (as "Roam free" clears it).
    const toPlace = !groupMode && (chosen.key === 'place' || chosen.key === 'lost') && !!dest;
    if (toPlace) { useTrailStore.getState().cancelPlan(); useGuideTarget.getState().set(dest); }
    const ok = running || (await useRecorder.getState().start(source));
    if (ok && !running) track('ride_started', { source });
    // The place chosen here is the ride's own now; the next visit to this page starts clean.
    if (ok && (!running || toPlace)) useRideDraft.getState().clear();
    router.replace(ok ? '/ride/live' : '/');
  };
  // Before the system asks for Always location, say why: without it, recording stops when the phone locks.
  const askLocation = async () => { if (!running && source === 'gps' && (await needsAlwaysExplainer())) setExplain(true); else await begin(); };
  // Before the first ride, the motion permission is explained once; whatever the answer, the start carries on.
  const start = async () => { if (!running && source === 'gps' && (await motionAskDue())) setAskMotion(true); else await askLocation(); };
  const answerMotion = async (ask: boolean) => { setAskMotion(false); useMotionAsk.getState().markAsked(); if (ask) await requestActivityPermission(); await askLocation(); };
  // Always location is asked for; where the system will not ask again the rider goes to Settings, and presses Start when back.
  const allow = async () => { setExplain(false); const before = await rideLocationAccess(); const now = await requestRideLocationAccess(); if (needsSettings(before, now, Platform.OS)) { await Linking.openSettings(); return; } await begin(); };
  // Start trip and Record day open this screen already decided: recording starts at once (the Always-location question still comes first).
  const autostarted = useRef(false);
  useEffect(() => { if (autostart === '1' && !autostarted.current && !running) { autostarted.current = true; void start(); } });

  // A group ride is started from the Group side, and then recorded like any other ride, guided by the group's destination, not a plan of the rider's own.
  // The place and Get lost cards share one destination, so choosing between them must not carry the other's place across.
  const select = (key: string) => {
    if (key === 'lost' && !lost) setDest(undefined);
    if (key === 'place' && lost) { setDest(undefined); setLost(undefined); }
    // A card only chooses; what is missing (a place, a terrain) is asked for by Start or by the card's own button (owner's call, 2026-12-04).
    setPicked(key);
  };
  const freeChoice = choices.find((c) => c.key === 'free')!;
  const reduced = useReducedMotion();
  // The chosen card opens and the others close in one soft move rather than a jump.
  const choose = (key: string) => { if (!reduced) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); select(key); };
  // A ride type picked on the tab bar's Ride dial (`pick`) is chosen and started in one go. The start waits a render so it starts the choice just made, not the one before; a place or
  // terrain not yet given opens its sheet instead, and the rider presses Start once it is set.
  const startNext = useRef<string>(undefined);
  const pick = (key: string) => {
    choose(key);
    if (key === 'place' && (!dest || lost)) { setDestOpen(true); return; }
    if (key === 'lost' && !lost) { setLostOpen(true); return; }
    if (key === chosen.key) chosen.onStart();
    else startNext.current = key;
  };
  useEffect(() => { if (startNext.current && chosen.key === startNext.current) { startNext.current = undefined; chosen.onStart(); } });
  // Once per opening, after the first paint: a pick for a kind of ride this screen does not offer now (Group mode, a simulated source) is left to the rider.
  useEffect(() => {
    if (!pickParam || running || groupMode || !choices.some((c) => c.key === pickParam)) return;
    const t = setTimeout(() => pick(pickParam), 0);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- the pick is the reason this screen was opened, applied once; later choices are the rider's

  const signIn = () => { setSignInProblem(undefined); startSignIn('/ride').catch((e: Error) => setSignInProblem(e.message)); };

  return (
    <Screen footer={running ? <Button big variant="accent" label="Back to your ride" onPress={() => void start()} /> : <StartBar trail={groupMode ? undefined : chosen.trail} label={groupMode ? (group ? 'Start ride' : session.token ? 'Start group' : 'Sign in to start') : chosen.word} onNavigate={chosen.onNavigate} onStart={groupMode ? (group ? freeChoice.onStart : session.token ? () => void session.start(dest) : signIn) : chosen.onStart} />} overlay={<>
      <Sheet open={askMotion} title="Know when you have stopped" onClose={() => { setAskMotion(false); useMotionAsk.getState().markAsked(); }}>
        <Text variant="label" tone="muted">Motion & Fitness lets Myto tell a red light from riding, so notes and search open sooner when you stop. It stays on this phone.</Text>
        <Button label="Continue" onPress={() => void answerMotion(true)} />
        <Button variant="soft" label="Not now" onPress={() => void answerMotion(false)} />
      </Sheet>
      <Sheet open={explain} title="Keep recording when your phone is locked" onClose={() => setExplain(false)}>
        <Text variant="label" tone="muted">{Platform.OS === 'android' ? 'Settings opens next. Tap Permissions, then Location, then choose Allow all the time, and come back to press Start.' : 'Choose Always Allow on the next screen.'} Without it, your ride stops recording whenever the screen locks or another app, like Google Maps, is in front.</Text>
        <Button label="Allow always" onPress={() => void allow()} />
        <Button variant="soft" label="Not now" onPress={() => { setExplain(false); void begin(); }} />
      </Sheet>
      <CheckinSheet open={checkinOpen} onClose={() => setCheckinOpen(false)} />
      <RouteSheet open={routeOpen} onClose={() => setRouteOpen(false)} onTrails={() => router.push('/trails')} following={!!routeName || (running && !!lineShown)} />
      <GroupSheet open={groupOpen} onClose={() => setGroupOpen(false)} position={here} />
      <GroupIntroSheet open={showHow} onClose={closeHow} onStart={() => setTogether(true)} />
      <GetLostSheet open={lostOpen} onClose={() => setLostOpen(false)} ask={getLost.ask} />
      <DestinationSheet open={destOpen} canType={canSearch} lost={!group && chosen.key === 'lost' ? { onRandomize: getLost.randomize, onTerrain: () => setLostOpen(true) } : undefined} onClose={() => setDestOpen(false)} near={here} current={group ? groupDest : dest} onSet={async (p, name) => { if (group) await session.pin(p, name); else setDest({ lat: p.lat, lng: p.lng, name: name ?? 'A spot on the map' }); }} />
    </>}>
      <BackHeader />
      <PageTitle fit sub={groupMode ? (group ? 'Your group is ready. Start when everyone is in.' : 'Start a group, or join one with a code.') : choices.length === 1 ? 'No plans. Record wherever you go.' : 'Pick a place to ride to, or roam free.'}>{groupMode ? 'Ride together' : title}</PageTitle>
      <View style={{ marginBottom: space[3] }}>
        <SegmentedTabs label="Ride solo or with a group" value={group || together ? 'group' : 'solo'} onChange={(k) => { setTogether(k === 'group'); }}
          tabs={[{ key: 'solo', label: 'Solo' }, { key: 'group', label: 'Group' }]} />
      </View>
      {groupMode ? (
        <GroupStart session={session} here={here} destinationLabel={mapDest?.name} onDestination={() => setDestOpen(true)} onHow={() => setHowOpen(true)} onManage={() => setGroupOpen(true)} onSignIn={signIn} signInProblem={signInProblem} />
      ) : null}
      {!groupMode && choices.length > 1 ? <View accessibilityRole="radiogroup" style={{ gap: space[3] }}>
        {choices.map((c) => (
          <DestinationOption key={c.key} title={c.title} sub={c.sub} tint={c.key === 'place' ? 'sage' : c.key === 'lost' ? 'clay' : c.key === 'free' ? 'sand' : 'sky'} selected={c.key === chosen.key} onSelect={() => choose(c.key)}>
            {c.chip ? <View style={{ flexDirection: 'row' }}><StatusChip status={c.chip.status} label={c.chip.label} /></View> : null}
            {c.key === 'lost' ? <Button variant="soft" onCard icon={Shuffle} arrow label={dest ? 'Somewhere else?' : 'Pick a terrain'} onPress={() => (dest ? setDestOpen(true) : setLostOpen(true))} /> : null}
            {c.key === 'place' ? <Button variant="soft" onCard icon={MapPin} arrow label={dest ? 'Somewhere else?' : 'Where to?'} onPress={() => setDestOpen(true)} /> : null}
            {c.trail ? <TrailHint slug={c.trail.slug} onNavigate={() => { c.onNavigate?.(); }} /> : null}
          </DestinationOption>
        ))}
      </View> : null}
      {source === 'gps' ? (
        <View style={{ marginTop: space[4] }}>
          {showDest && mapDest
            ? <OsmMap height={260} radius={24} interactive={false} position={here} line={toDest?.line} destination={mapDest} />
            : <OsmMap height={220} radius={24} follow interactive={false} position={here} />}
          {showDest && mapDest ? (
            <View pointerEvents="none" style={{ position: 'absolute', left: space[3], bottom: space[3], right: space[3], borderRadius: radius.control, backgroundColor: colors.card, paddingHorizontal: space[4], paddingVertical: space[3], gap: space.half }}>
              <Text variant="bodyMedium" numberOfLines={1}>{mapDest.name}</Text>
              <Text variant="label" tone="muted">{toDest ? `${asText(distanceKm(toDest.totalM / 1000))} · about ${asText(durationParts(Math.max(1, toDest.etaMin) * 60))}` : toDestFailed ? 'The road service could not be reached. You will still be guided once you are riding.' : here ? 'Finding the road…' : 'Finding your location…'}</Text>
            </View>
          ) : null}
          {showDest && mapDest && !groupMode ? <View style={{ marginTop: space[3] }}><SendToPhoneButton place={mapDest} kind={lost ? 'lost' : 'destination'} /></View> : null}
        </View>
      ) : null}
      <Text variant="caption" tone="muted" style={{ marginTop: space[2] }}>
        {source === 'sim' ? 'Moves along a test loop so you can try recording on a laptop. Not a real ride.'
          : chosen.key === 'lost' ? RANDOM_WARNING
          : fix ? 'Your position is shown above. It is only saved once you start.'
          : gpsError ?? 'Finding your location. If asked, allow location access.'}
      </Text>
      {home ? <View style={{ marginTop: space[3] }}><ListCard><Row icon={House} label="Ride home" sub="Directions home" onPress={() => goHome(router, home)} /></ListCard></View> : null}
      <SectionTitle>Before you go</SectionTitle>
      <Columns rightStartsWithSection left={<>
      <ListCard>
        {checks.map((c) => <Row key={c.label} label={c.label} right={<StatusChip status={c.status} label={c.word} />} onPress={c.go ? () => router.push(c.go as never) : undefined} chevron={false} />)}
      </ListCard>
      <SectionTitle>Options</SectionTitle>
      <ListCard>
        <Row icon={RouteIcon} label="Route" value={routeName ?? 'None'} onPress={() => setRouteOpen(true)} />
        <Row icon={Pause} label="Pause when stopped" sub="After 5 minutes still. It carries on when you move." value={autoPause ? 'On' : 'Off'} onPress={() => useCompanion.getState().setAutoPause(!autoPause)} chevron={false} />
        <Row icon={BellRing} label="I haven't arrived" value={checkin ? `Back by ${clockLabel(new Date(checkin.expectedAt).getHours() * 60 + new Date(checkin.expectedAt).getMinutes())}` : 'Off'} onPress={() => setCheckinOpen(true)} />
      </ListCard>
      </>} right={<>
      <SectionTitle>Location</SectionTitle>
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        <ChoiceChip label="Phone GPS" selected={source === 'gps'} onPress={() => { setSource('gps'); setSimGroup(false); }} />
        <ChoiceChip label="Simulated (testing)" selected={source === 'sim' && !simGroup} onPress={() => { setSource('sim'); setSimGroup(false); }} />
      </View>
      <View style={{ flexDirection: 'row', gap: space[2], marginTop: space[2], flexWrap: 'wrap' }}>
        <ChoiceChip icon={Users} label="Simulated group ride (testing)" selected={source === 'sim' && simGroup} onPress={() => { setSource('sim'); setSimGroup(true); }} />
        {source === 'sim' ? <ChoiceChip label="Noisy GPS" selected={noisy} onPress={() => useSimRide.getState().setNoisy(!noisy)} /> : null}
        {source === 'sim' ? <ChoiceChip label="Map numbers" selected={mapDebug} onPress={() => useSimRide.getState().setMapDebug(!mapDebug)} /> : null}
        {source === 'sim' && simGroup ? <ChoiceChip label="Low battery" selected={lowBattery} onPress={() => useSimRide.getState().setLowBattery(!lowBattery)} /> : null}
      </View>
      <Text variant="caption" tone="muted" style={{ marginTop: space[3] }}>
        {source === 'sim' && simGroup ? (simNote ?? 'Rides the real road from where you are to the Manchanabele Dam trail with Annuai, Pranab, Jithin and Abha: Pranab leads, Jithin asks to wait and later for help, Abha stops for fuel. Not a real ride.')
          : source === 'sim' ? 'Moves along a test loop so you can try recording on a laptop. Not a real ride.'
          : fix ? 'Your position is shown above. It is only saved once you start.'
          : gpsError ?? 'Finding your location. If asked, allow location access.'}
      </Text>
      </>} />
    </Screen>
  );
}
