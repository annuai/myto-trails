import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { rideLocationAccess } from '@/lib/backgroundLocation';
import { ALWAYS_CHOICE } from '@/lib/locationWords';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { asText, distanceKm, speedKmh } from '@/lib/units';
import { isWeak, startGpsHealth, stepGpsHealth } from '@/lib/gpsHealth';
import { shownSpeedKmh } from '@/lib/liveSpeed';
import { AppState, Linking, Platform, Pressable, ScrollView, Share, Vibration, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Camera, Eye, EyeOff, Flag, Megaphone, Mic, Minus, Music, Pause, PenLine, Play, Search, Square, Siren, Users } from 'lucide-react-native';
import { RideDestinationSheet } from '@/features/ride/RideDestinationSheet';
import { useRideRotation } from '@/features/ride/useRideRotation';
import { CheckinSheet } from '@/features/CheckinSheet';
import { DocumentsSheet } from '@/features/DocumentsSheet';
import { Compass } from '@/ui/Compass';
import { compass } from '@/ui/Compass.tokens';
import { CompassOverlay } from '@/ui/CompassOverlay';
import { headingDegrees, headingWord } from '@/lib/compass';
import { useSensorHeading } from '@/lib/useSensorHeading';
import { SosActions } from '@/features/emergency/SosActions';
import { useEmergency } from '@/features/emergency/useEmergency';
import { CameraCapture } from '@/features/camera/CameraCapture';
import { FilmSheet } from '@/features/film/FilmSheet';
import { GroupSheet } from '@/features/GroupSheet';
import { NoteSheet } from '@/features/NoteSheet';
import { ReportSheet } from '@/features/ReportSheet';
import { clockLabel } from '@/lib/community';
import { sosMessage } from '@/lib/sosMessage';
import { rejoinTarget, routeBearing, startReroute, stepReroute } from '@/lib/reroute';
import { compassWord, prepareTrail, startGuide, stepGuide, type Guide } from '@/lib/trailGuide';
import { WAYPOINT_KINDS, WAYPOINT_LABEL } from '@/lib/waypointKinds';
import { RiderSheet } from '@/features/group/RiderSheet';
import { MediaCard } from '@/features/ride/MediaCard';
import { canShowMedia, useNowPlaying } from '@/features/ride/useNowPlaying';
import { GroupRail, ResumeGuidance, StatsStrip, TurnCard } from '@/features/ride/LiveHud';
import { useSpeedTicks } from '@/features/ride/useSpeedTicks';
import { useDirections } from '@/features/ride/useDirections';
import { LegPlacesSheet, LegPromptCard } from '@/features/ride/LegPrompt';
import { useLegGuidance } from '@/features/ride/useLegGuidance';
import { fallbackFor } from '@/lib/legDirections';
import { ownWaypoints } from '@/lib/legs';
import { useLegs } from '@/store/legs';
import { useVoiceGuidance } from '@/features/ride/useVoiceGuidance';
import { useStatusSince } from '@/features/ride/useStatusSince';
import { useSmoothedRide } from '@/features/ride/useSmoothedRide';
import { fromDirections, fromTrail, type Instruction } from '@/lib/guidance';
import { SIM_GROUP_ID, SIM_ROUTE } from '@/lib/groupSim';
import { useSimRide } from '@/store/simRide';
import { sunArrival, sunArrivalText } from '@/lib/sunTimes';
import { legsAside, useGuideTarget } from '@/store/guideTarget';
import { useDestinationNotice } from '@/store/destinationNotice';
import { roadToward } from '@/lib/guideRoad';
import { sayAloud } from '@/features/ride/sayAloud';
import { LeadCards } from '@/features/group/LeadCards';
import { LeaderExitSheet } from '@/features/group/LeaderExitSheet';
import { BackupLeadSheet } from '@/features/group/BackupLeadSheet';
import { useLeadActions } from '@/features/group/useLeadActions';
import { useLead } from '@/store/lead';
import { useCanNavigate } from '@/features/group/useCanNavigate';
import { riderSlots, riderTiles, sortRiders } from '@/lib/groupCore';
import { useCompanion } from '@/store/companion';
import { ChoiceChip } from '@/ui/Chip';
import { useJournalActions } from '@/lib/useJournalActions';
import { Banner } from '@/ui/Banner';
import { gapText, RESUMED_NOTICE_MS } from '@/lib/resumeRide';
import { clock } from '@/lib/format';
import { endRide } from '@/features/ride/endRide';
import { useAutoEndPrompt } from '@/AutoEndHost';
import { breaksOf, mergeBreaks, splitSegments } from '@/lib/track';
import { useRecorder } from '@/store/recorder';
import { Button } from '@/ui/Button';
import { buzz } from '@/lib/haptics';
import { useMotion } from '@/store/motion';
import { HoldButton } from '@/ui/HoldButton';
import { haversine, travelHeading, type LatLng } from '@/lib/geo';
import type { RiderMark } from '@/lib/riderClusters';
import { OsmMap } from '@/ui/map/OsmMap';
import { useRouteLine } from '@/api/useApi';
import { useTrailStore } from '@/store/trails';
import { useLocation } from '@/store/location';
import { Screen } from '@/ui/Screen';
import { useLayout } from '@/ui/useLayout';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';
import { TurnCover } from '@/ui/TurnCover';
import { Icon } from '@/ui/Icon';
import { IconButton } from '@/ui/IconButton';
import { fixed, layout, radius, size, space, glove } from '@/theme/tokens';
import { InkFill } from '@/ui/InkFill';
import { Theme, useTheme } from '@/theme/ThemeProvider';
import { nowMs } from '@/lib/clock';

/** Live riding: dark, no tab bar, big numbers, nothing that needs text input. */
export default function Live() {
  return <Theme mode="dark" screen><LiveBody /></Theme>;
}

function LiveBody() {
  const router = useRouter();
  const { c } = useTheme();
  const { landscape } = useLayout();
  const r = useRecorder();
  const emergency = useEmergency();
  const planned = useTrailStore((s) => s.nextTrip);
  // A ride with legs follows a line only once its start is reached and the rider says so (or does not say no); the planned trail then
  // plays no part.
  const legs = useLegGuidance(planned?.slug);
  const trailLine = useRouteLine(legs.active ? legs.trailSlug ?? legs.fallback?.slug : planned?.slug);
  const group = useCompanion((s) => s.group);
  const simGroup = group?.id === SIM_GROUP_ID;
  // A simulated group rides the real road to a trail when one was found (guided by its own turns), else the built-in test loop.
  const mapDebug = useSimRide((s) => s.mapDebug);
  const simRoad = useSimRide((s) => (simGroup ? s.ride : undefined));
  const routeLine = simGroup ? (simRoad ? undefined : SIM_ROUTE) : legs.gpx ?? trailLine;
  const lineKey = legs.active ? legs.lineId ?? legs.fallback?.id : planned?.slug;
  const checkin = useCompanion((s) => s.checkin);
  const live = useCompanion((s) => s.live);
  const canNavigate = useCanNavigate();
  /** The rider whose tile was tapped: the sheet shows where they are and how far they have to go. */
  const [riderId, setRiderId] = useState<string>();
  /** The rider's sheet is kept drawn while it slides away, so it is told to close rather than removed. */
  const [riderOpen, setRiderOpen] = useState(false);
  const showRider = (id: string) => { setRiderId(id); setRiderOpen(true); };
  const fix = useLocation((s) => s.fix);
  const watchedAt = useLocation((s) => s.fixAt);
  const motionStopped = useMotion((s) => s.stopped);
  const gpsError = useLocation((s) => s.error);
  const lastPoint = r.points[r.points.length - 1];
  const breaks = useMemo(() => mergeBreaks(breaksOf(splitSegments(r.points)), r.pauseBreaks), [r.points.length, r.pauseBreaks]); // eslint-disable-line react-hooks/exhaustive-deps -- keyed on the point count, which changes only when a point is added
  // The dot follows the live GPS fix straight away; on a simulated ride it follows the simulated track.
  const last = r.source === 'sim' ? lastPoint : fix ? { lat: fix.lat, lng: fix.lng } : lastPoint;
  // The same spot as an object that only changes when the position does, so the map is not redrawn every second.
  const lastSpot = useMemo(() => last, [last?.lat, last?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  // The riders of the group on the map: a colour each, the leader and anyone who needs help first. This phone is drawn at its own live position.
  const riderMarks = useMemo<RiderMark[]>(() => {
    if (!group || live.riders.length < 2) return [];
    const slots = riderSlots(live.riders);
    // This phone is the arrow on the map, so it is not one of the pins.
    return sortRiders(live.riders, live.me ?? '').flatMap((x) => (x.id !== live.me && x.lat != null && x.lng != null ? [{ id: x.id, name: x.name, slot: slots.get(x.id) ?? 0, lat: x.lat, lng: x.lng, status: x.status }] : []));
  }, [group, live.riders, live.me]);
  // Where the rider is being guided: a place they asked to be taken to, else the group's destination.
  const baseTarget = useGuideTarget((s) => s.to);
  // A rider the rider has set off to help comes first; ending it ("Continue the ride") goes back to the place, route or destination underneath.
  const rescue = useGuideTarget((s) => s.rescue);
  const rescueRider = rescue ? live.riders.find((x) => x.id === rescue.riderId) : undefined;
  const rescueLat = rescueRider?.lat, rescueLng = rescueRider?.lng;
  const rescueSpot = useMemo(() => (rescue && rescueLat != null && rescueLng != null ? { lat: rescueLat, lng: rescueLng, name: rescue.name } : undefined), [rescue?.name, rescueLat, rescueLng]); // eslint-disable-line react-hooks/exhaustive-deps -- keyed on the rescued rider's name and position, not on objects rebuilt at every update
  const target = rescueSpot ?? baseTarget;
  const regroup = useMemo(() => (live.regroup ? { lat: live.regroup.lat, lng: live.regroup.lng, name: live.regroup.note ?? undefined } : undefined), [live.regroup]);
  const destination = target ?? legs.target ?? regroup;
  /** "Another place" was tapped: the list of the day's places is wanted. */
  const [placesOpen, setPlacesOpen] = useState(false);
  const closePlaces = useCallback(() => setPlacesOpen(false), []);
  const pauseTarget = useGuideTarget.getState().pause;
  const paused = useGuideTarget((s) => s.paused);
  // After "Stop guiding": a way back to the directions (nothing is guided to, and no rescue is on).
  const resume = paused && !baseTarget && !rescue ? <ResumeGuidance name={paused.name} onPress={useGuideTarget.getState().resume} /> : null;
  const endRescue = useGuideTarget.getState().endRescue;
  // The direction of travel from the track: the raw material for the heading, which is steadied below.
  const course = useMemo(() => travelHeading(r.points), [r.points]);
  const [, tick] = useState(0);
  // Help on a solo ride's lock screen card opens this screen with the SOS sheet up.
  const { sos: sosParam } = useLocalSearchParams<{ sos?: string }>();
  const [sos, setSos] = useState(!!sosParam);
  const [seenSosParam, setSeenSosParam] = useState(sosParam);
  if (sosParam !== seenSosParam) { setSeenSosParam(sosParam); if (sosParam) setSos(true); }
  // The screen stays on while the rider is looking at the ride (a bike mount). Locking the phone still records through the background task.
  useEffect(() => {
    if (r.paused) return;
    void activateKeepAwakeAsync('myto-live-screen').catch(() => undefined);
    return () => { void Promise.resolve(deactivateKeepAwake('myto-live-screen')).catch(() => undefined); };
  }, [r.paused]);
  const [journalOpen, setJournalOpen] = useState(false);
  const [compassOpen, setCompassOpen] = useState(false);
  // Whether the phone lets the ride record with the screen locked. Read from the permission itself, and again on coming back from Settings.
  const [lockedOk, setLockedOk] = useState(true);
  useEffect(() => {
    const read = () => void rideLocationAccess().then((a) => setLockedOk(a === 'always')).catch(() => undefined);
    read();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') read(); });
    return () => sub.remove();
  }, []);
  const [docsOpen, setDocsOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [checkinOpen, setCheckinOpen] = useState(false);
  /** When the rider last dropped a waypoint: for a few seconds the screen asks what it marks. */
  const [dropAt, setDropAt] = useState(0);
  const [off, setOff] = useState(false);
  /** How tall the turn card and notices over the top of the map are, so the camera can keep the rider clear of them. */
  const [hudH, setHudH] = useState(0);
  /** The same for the group row and numbers over the bottom of the map. */
  const [footH, setFootH] = useState(0);
  /** Only the navigation: the numbers and the group row are hidden, and the map takes their room. Everything shows by default. */
  const [quiet, setQuiet] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);
  /** Sideways, how wide the column of turn card and numbers over the left of the map is. */
  const [sideW, setSideW] = useState(0);
  /** How tall the round buttons in the map's top right corner are, so the map's compass goes below them. */
  const [cornerH, setCornerH] = useState(0);
  /** The list of riders in a tapped map badge is open: the turn card steps aside so it is not covered. */
  const [picking, setPicking] = useState(false);
  const follow = useRef(startReroute);
  const prevSpot = useRef<LatLng | undefined>(undefined);
  /** Off the trail: where on it to rejoin, some way ahead. The road to it is found like the road to any place. */
  const [rejoinTo, setRejoinTo] = useState<LatLng>();
  const j = useJournalActions(r.startedAt);
  const stopping = useRef(false);
  const [health, setHealth] = useState(startGpsHealth);
  const [resumedAt, setResumedAt] = useState(0);
  useEffect(() => { const sub = AppState.addEventListener('change', (st) => { if (st === 'active') setResumedAt(nowMs()); }); return () => sub.remove(); }, []);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(id); }, []);
  // Auto-end (AutoEndHost) saves the ride itself and opens its story, so the screen does not send the rider Home over it. Saved with
  // the phone locked, the screen goes Home when the rider comes back to it.
  useEffect(() => { if (r.status === 'idle' && !stopping.current && !useAutoEndPrompt.getState().ending) router.replace('/'); }, [r.status, router, resumedAt]);
  const autoEnd = useAutoEndPrompt();
  // A place the rider asked to be guided to is for this ride only.
  useEffect(() => () => { if (useRecorder.getState().status === 'idle') { useGuideTarget.getState().clear(); useDestinationNotice.getState().clear(); useSimRide.getState().clear(); useLead.getState().dismiss(); useLead.getState().closeBackup(); } }, []);
  // Heading to the start, then along the trail. Off the trail (only once on it, as lib/reroute decides): buzz, say so and guide back to a point ahead on it. Back on it: clear that.
  const trail = useMemo(() => (routeLine ? prepareTrail(routeLine) : undefined), [routeLine]);
  const guideState = useRef(startGuide);
  const [guide, setGuide] = useState<Guide>();
  /** The route the guide state belongs to: a day's line changes mid-ride, and the next one starts from its own start. */
  const guidedKey = useRef(lineKey);
  useEffect(() => {
    if (guidedKey.current !== lineKey) {
      guidedKey.current = lineKey; guideState.current = startGuide; follow.current = startReroute;
      setGuide(undefined); setOff(false); setRejoinTo(undefined);
    }
    if (!trail || !last || r.paused) return;
    const before = guideState.current.phase;
    const g = stepGuide(guideState.current, trail, last);
    guideState.current = g.state;
    setGuide(g.guide);
    if (g.state.phase === 'finished' && before !== 'finished') {
      Vibration.vibrate([0, 300, 150, 300]);
      // The day moves on to its next place. Said here, as the card for the line goes away with it.
      if (legs.lineId) { sayAloud('You reached the end of the route.'); useLegs.getState().lineDone(); return; }
      if (legs.fallback) { sayAloud('You reached the end of the route.'); useLegs.getState().trailRidden(legs.fallback.id); return; }
    }
    if (before === 'to_start' && g.state.phase === 'on_trail') { buzz.confirm(); sayAloud('At the start. Following the trail.'); }
    if (g.state.phase !== 'on_trail') { follow.current = startReroute; prevSpot.current = last; setOff(false); setRejoinTo(undefined); return; }
    // Off the trail is decided by lib/reroute: how far is "off" follows the GPS and the speed, and the wrong way is noticed within seconds.
    const speedMps = r.speedKmh / 3.6;
    const step = stepReroute(follow.current, { now: Date.now(), distM: g.guide.offM, accM: fix?.accuracy ?? undefined, speedMps, headingDeg: course, routeDeg: routeBearing(trail.line, { segment: g.state.segment }), stepM: prevSpot.current ? haversine(prevSpot.current, last) : 0 });
    prevSpot.current = last;
    follow.current = step.state;
    // A trail drawn while a leg guides elsewhere is not being followed, so leaving it is not "off route".
    if (step.wentOff && !target && !legs.target) { setOff(true); setRejoinTo(rejoinTarget(trail, g.guide.alongM, speedMps)); Vibration.vibrate([0, 400, 200, 400]); }
    if (step.backOn) { setOff(false); setRejoinTo(undefined); }
  }, [last?.lat, last?.lng, lineKey, !!trail]); // eslint-disable-line react-hooks/exhaustive-deps -- runs once per new GPS fix, and when the route changes or arrives; everything else it reads is current at that moment
  // What to tell the rider next. A route in hand is followed by its own bends; before its start, and with no route, the road to a place is asked for.
  const start = routeLine?.[0];
  const toStart = !!routeLine && guide?.phase === 'to_start';
  // A place the rider chose overrides the trail (it stays on the map); "Stop guiding" goes back to rejoining it.
  const rejoining = !rescueSpot && !simRoad && !target && !!routeLine && !toStart && !!rejoinTo;
  const roadTo = roadToward({ rescue: rescueSpot, target, sim: !!simRoad, leg: legs.target, trail: !!routeLine, toStart, start, rejoin: rejoinTo, regroup });
  /** The road asked for is the leg's: through its pass-through places, with the one kept on the phone when there is no signal. */
  const legRoad = !!legs.target && roadTo === legs.target;
  const { directions, failed: roadFailed, rerouting, rerouted } = useDirections(lastSpot, roadTo, { motion: { accM: fix?.accuracy ?? undefined, speedMps: r.speedKmh / 3.6, headingDeg: course }, via: legRoad ? legs.via : undefined, fallback: legRoad ? fallbackFor : undefined });
  // One buzz for each new way found, and a longer one when the road is left (the trail's own monitor buzzes for the trail).
  useEffect(() => { if (rerouted > 0) buzz.reroute(); }, [rerouted]);
  useEffect(() => { if (rerouting && !rejoining) Vibration.vibrate([0, 300, 150, 300]); }, [rerouting]); // eslint-disable-line react-hooks/exhaustive-deps -- buzz once when rerouting starts; `rejoining` is only read, not a trigger
  // The position and heading the map and the turn card show are steadied, not raw: on a road they are the road's, elsewhere the fix and the smoothed direction of travel.
  const followLine = rescueSpot ? directions?.line : simRoad?.directions.line ?? (roadTo ? directions?.line : undefined) ?? routeLine;
  const followRoad = useMemo(() => (followLine && followLine.length > 1 ? prepareTrail(followLine) : undefined), [followLine]);
  // A simulated or recorded point carries no accuracy, so only a real fix narrows the snapping.
  const accM = r.source === 'gps' ? fix?.accuracy ?? undefined : undefined;
  const smooth = useSmoothedRide({ position: lastSpot, speedMps: r.speedKmh / 3.6, course, line: followLine, accM });
  const heading = smooth.heading;
  // The compass reads the phone's compass sensor; the direction of travel from the track stands in where the phone has none.
  const sensor = useSensorHeading();
  const compassHeading = sensor ?? heading;
  const arrowHeading = smooth.arrow;
  const spot = smooth.position ?? lastSpot;
  const instruction = useMemo<Instruction | undefined>(() => {
    if (!spot) return undefined;
    if (simRoad && !rescueSpot) return fromDirections(simRoad.directions, spot, simRoad.name);
    if (roadTo) {
      const eyebrow = rescueSpot ? `To ${rescueSpot.name}` : target ? target.name ?? 'Navigation' : legRoad ? legs.target!.name : rejoining ? 'Back to the trail' : toStart ? 'To the start' : 'Group destination';
      if (directions) return { ...fromDirections(directions, spot, eyebrow), off: rerouting };
      return { kind: 'straight', distM: haversine(spot, roadTo), text: `Head ${compassWord(spot, roadTo)}${rejoining ? ' to rejoin the trail' : ''}. ${roadFailed ? 'The road service could not be reached' : 'Finding the road…'}`, eyebrow, remainingM: null, etaMin: null, off: false, arrived: false };
    }
    return routeLine && guide ? fromTrail(guide, start, spot, off) : undefined;
  }, [spot, roadTo?.lat, roadTo?.lng, toStart, target, rescueSpot, legRoad, legs.target?.name, directions, roadFailed, routeLine, simRoad, guide, start, off, rerouting, rejoining]); // eslint-disable-line react-hooks/exhaustive-deps -- `roadTo` is keyed on its coordinates, not on the object
  // Only for a place the rider chose: when they would get there against that place's sunrise or sunset. Hidden unless within 10 minutes of one.
  const arriveEtaMin = instruction?.etaMin ?? null;
  const sun = useMemo(() => {
    const s = target && arriveEtaMin ? sunArrival(nowMs() + arriveEtaMin * 60_000, target) : undefined;
    return s ? sunArrivalText(s) : undefined;
  }, [target?.lat, target?.lng, arriveEtaMin]); // eslint-disable-line react-hooks/exhaustive-deps -- `target` is read for its coordinates only
  useVoiceGuidance(instruction, r.speedKmh / 3.6);
  // On reaching the rider, or when they say they are OK, the card asks whether to carry on: one tap goes back to the ride as it was.
  const helpResolved = !!rescue && !!rescueRider && rescue.startStatus !== 'ok' && rescueRider.status === 'ok';
  // What the card's close button stops: a rescue, a chosen place, or the day's line being followed. A leg has none; its questions move it on.
  const dropFallback = legs.fallback && !legs.target ? useTrailStore.getState().cancelPlan : undefined;
  const onStop = rescue ? endRescue : target ? pauseTarget : legs.lineId ? useLegs.getState().lineDone : dropFallback;
  const stopLabel = rescue ? 'Continue the ride' : !target && (legs.lineId || dropFallback) ? 'Stop following' : undefined;
  const helpPrompt = rescue && (instruction?.arrived || helpResolved) ? { text: helpResolved ? `${rescue.name} is OK now.` : `You have reached ${rescue.name}.`, action: 'Help given, continue the ride', onAction: endRescue } : undefined;
  // The leader changed the group's destination: said under the card until the rider has seen it. A rescue's own question comes first.
  const noticeText = useDestinationNotice((s) => s.text);
  const noticePrompt = noticeText ? { text: noticeText, action: 'Got it', onAction: useDestinationNotice.getState().clear } : undefined;
  const shownPrompt = helpPrompt ?? noticePrompt;
  const shareHere = () => Share.share({ message: sosMessage(last) });

  const [exitOpen, setExitOpen] = useState(false);
  const [destOpen, setDestOpen] = useState(false);
  /** A leader whose group is still riding cannot just stop: they pass the lead on (and leave), or end the group for everyone. */
  const mustPassFirst = group?.role === 'leader' && live.riders.some((x) => x.id !== live.me);
  const stop = async () => { if (mustPassFirst) { setExitOpen(true); return; } await doStop(); };
  const doStop = async () => {
    buzz.stop();
    stopping.current = true;
    const id = await endRide();
    router.replace(id ? `/story/${id}` : '/');
  };

  // The rider's own waypoints: the records of the day's places are not drawn, counted or renamed here.
  const waypoints = useMemo(() => ownWaypoints(r.waypoints), [r.waypoints]);
  const shown = r.paused ? 0 : r.source === 'sim' ? r.speedKmh : shownSpeedKmh(r.speedKmh, r.lastFixAt, nowMs());
  const speed = shown === null ? { value: '–', unit: speedKmh(0).unit } : speedKmh(shown);
  useSpeedTicks(shown === null ? null : Number(speed.value), !r.paused);
  const distance = distanceKm(r.meters / 1000);
  const ageSec = r.lastFixAt ? Math.max(0, Math.round((nowMs() - r.lastFixAt) / 1000)) : 0;
  // A silent GPS is asked for a position (RecorderHost), and a rider standing still is not warned for a short silence: a phone at rest may send nothing.
  // Either watch hearing a fix counts: the recording task and the one that moves the dot on the map.
  const standing = !r.moving || motionStopped;
  // The screen turns only on a deliberate turn of the phone, believed sooner when the bike stands.
  useRideRotation(!standing);
  const nextHealth = r.source === 'gps' && !r.paused ? stepGpsHealth(health, { now: nowMs(), lastFixAt: Math.max(r.lastFixAt, watchedAt ?? 0), resumedAt, stopped: standing }) : startGpsHealth;
  if (nextHealth.lost !== health.lost || nextHealth.freshSince !== health.freshSince) setHealth(nextHealth);
  const lostSignal = nextHealth.lost;
  const weakSignal = !lostSignal && r.source === 'gps' && !r.paused && isWeak(fix?.accuracy);
  // The background task is what keeps recording with the screen locked; tell the rider when it is not running.
  const foregroundOnly = r.source === 'gps' && !r.paused && Platform.OS !== 'web' && !lockedOk && nowMs() - r.startedAt > 3000;
  // One quiet line under the numbers: how fresh the position is, and while guided by a route, how far the group's meeting place is.
  const regroupKm = regroup && last ? haversine(last, regroup) / 1000 : null;
  const fixNote = [
    r.source === 'gps' && !fix && gpsError ? gpsError : r.paused ? 'Paused. Nothing is recorded until you resume.' : r.lastFixAt ? `Last fix ${ageSec} s ago${fix?.accuracy ? ` · GPS ±${Math.round(fix.accuracy)} m` : ''}` : 'Waiting for a GPS fix…',
    regroup && regroupKm !== null && (target || legs.target || routeLine) ? `${regroup.name ?? 'Regroup'} ${asText(distanceKm(regroupKm))}` : '',
  ].filter(Boolean).join(' · ');
  const media = useNowPlaying(mediaOpen);
  // The media panel takes the numbers' place in the same card, so showing it moves nothing else.
  const statsStrip = <StatsStrip distance={distance} time={clock(r.elapsedMs(nowMs()))} speed={speed} paused={r.paused} note={fixNote} />;
  const stats = mediaOpen && canShowMedia ? <MediaCard status={media.status} track={media.track} onCommand={media.command} onAllow={media.allow} onStart={media.startDefault} /> : statsStrip;
  const status = (
    <View style={{ gap: space[2] }}>
      {r.error ? <Banner eyebrow="Storage" title={r.error} /> : null}
      {autoEnd.prompt ? (
        <View style={{ gap: space[2] }}>
          <Banner eyebrow="Auto-end" title={autoEnd.prompt.text} onPress={autoEnd.prompt.action === 'warn' ? autoEnd.keep : undefined} />
          <View style={{ flexDirection: 'row', gap: space[2] }}>
            {autoEnd.prompt.action === 'ask' ? <Button flex label="End" onPress={() => { buzz.stop(); stopping.current = true; autoEnd.end(); }} /> : null}
            <Button flex variant="soft" label="Keep recording" onPress={autoEnd.keep} />
          </View>
        </View>
      ) : null}
      {r.resumed && nowMs() - r.resumed.at < RESUMED_NOTICE_MS ? <Banner eyebrow="Back on the road" title={`Picked up your ride after ${gapText(r.resumed.gapMs)}${group ? '. The group is still riding.' : '.'}`} /> : null}
      {legs.lineId && !routeLine ? <Banner eyebrow="Route" title={`The route of ${legs.lineName} has not loaded yet. Tap to stop following it.`} onPress={useLegs.getState().lineDone} /> : null}
      {lostSignal ? <Banner eyebrow="GPS" title="Lost GPS signal, still recording" /> : weakSignal ? <Banner eyebrow="GPS" title="Weak GPS signal. The route may be rough here." /> : null}
      {dropAt && nowMs() - dropAt < 6000 && waypoints.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {WAYPOINT_KINDS.map((k) => <ChoiceChip key={k} label={WAYPOINT_LABEL[k]} onPress={() => { void r.retypeLastWaypoint(k); setDropAt(0); }} />)}
        </View>
      ) : null}
      {checkin ? <Pressable {...glove} accessibilityRole="button" onPress={() => setCheckinOpen(true)} style={{ minHeight: size.target, justifyContent: 'center' }}><Text variant="label" tone="muted">Check-in on · back by {clockLabel(new Date(checkin.expectedAt).getHours() * 60 + new Date(checkin.expectedAt).getMinutes())}</Text></Pressable> : null}
      {foregroundOnly ? <Banner eyebrow="Heads up" title={`Recording stops if you lock the phone. Tap to allow ${ALWAYS_CHOICE} in Settings.`} onPress={() => void Linking.openSettings()} /> : null}
    </View>
  );
  // The other riders of the group ride, with how far they are and a way to navigate to them (once stopped).
  const tiles = group ? riderTiles(live.riders, live.me, last, nowMs()) : [];
  // Questions about the lead, over the map: a leader back in contact, a leader out of it, a leader's low battery.
  const lead = useLeadActions();
  const backupOpen = useLead((s) => s.backupOpen);
  const others = tiles.filter((t) => !t.isMe);
  const leadCards = (
    <LeadCards leaderName={live.riders.find((x) => x.role === 'leader')?.name} canTakeBack={live.canTakeBack} canTakeLead={live.canTakeLead} onTakeBack={() => void lead.takeBack()} onTakeLead={() => void lead.take()} />
  );
  const statusSince = useStatusSince(live.riders);
  const groupRail = group && live.riders.length > 1 ? <GroupRail tiles={tiles} since={statusSince} onSelect={(t) => showRider(t.id)} onAll={() => setGroupOpen(true)} /> : null;
  const picked = tiles.find((t) => t.id === riderId);
  // The controls' fill (`controlFill`: lit warm in Contour, plain `raised` in Survey). Dropped while pressed, so the press still shows as the flat darker colour.
  // The icon and label sit in a View over it: on web a bare icon is painted under the absolute fill layer and vanishes.
  const lit = (pressed: boolean) => (pressed ? null : <InkFill layer fill={c.controlFill} style={{ borderRadius: radius.control }} />);
  const pauseBtn = (h: number) => (
    <Pressable {...glove} accessibilityRole="button" accessibilityLabel={r.paused ? 'Resume ride' : 'Pause ride'} onPress={() => { (r.paused ? buzz.resume : buzz.pause)(); void (r.paused ? r.resume() : r.pause()); }} style={({ pressed }) => ({ flex: 1, minHeight: h, borderRadius: radius.control, overflow: 'hidden', backgroundColor: r.paused ? c.accent : pressed ? fixed.darkPressed : c.raised, alignItems: 'center', justifyContent: 'center', gap: space[2] })}>
      {({ pressed }) => (<>
        {r.paused ? null : lit(pressed)}
        <View style={{ alignItems: 'center', gap: space[2] }}>
          <Icon icon={r.paused ? Play : Pause} size={h > 70 ? 26 : 22} />
          <Text variant="labelMedium" style={r.paused ? { color: c.accentInk } : undefined}>{r.paused ? 'Resume' : 'Pause'}</Text>
        </View>
      </>)}
    </Pressable>
  );
  const waypointBtn = (h: number) => (
    <Pressable {...glove} accessibilityRole="button" accessibilityLabel="Drop a waypoint" onPress={() => { buzz.waypoint(); void useRecorder.getState().addWaypoint().then(() => setDropAt(Date.now())); }} style={({ pressed }) => ({ flex: 1, minHeight: h, borderRadius: radius.control, overflow: 'hidden', backgroundColor: pressed ? fixed.darkPressed : c.raised, alignItems: 'center', justifyContent: 'center', gap: space[2] })}>
      {({ pressed }) => (<>{lit(pressed)}<View style={{ alignItems: 'center', gap: space[2] }}><Icon icon={Flag} size={h > 70 ? 26 : 22} /><Text variant="labelMedium">Waypoint{waypoints.length ? ` · ${waypoints.length}` : ''}</Text></View></>)}
    </Pressable>
  );
  // SOS is held, like Stop, so a glove or a bump cannot open it. A shorter hold than Stop, because it is the one a hurt rider reaches for.
  const sosBtn = (h: number) => (
    <HoldButton label="SOS" icon={Siren} color={c.stop} tone="stop" row borderOnly background={c.paper} ms={700} minHeight={h} onComplete={() => { buzz.help(); setSos(true); }} />
  );

  const smallBtn = (label: string, icon: typeof Users, onPress: () => void, h: number) => (
    <Pressable {...glove} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ flex: 1, minHeight: h, borderRadius: radius.control, overflow: 'hidden', backgroundColor: pressed ? fixed.darkPressed : c.raised, flexDirection: 'row', gap: space[3], alignItems: 'center', justifyContent: 'center' })}>
      {({ pressed }) => (<>{lit(pressed)}<View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}><Icon icon={icon} size={22} /><Text variant="bodyMedium">{label}</Text></View></>)}
    </Pressable>
  );

  // While guided to a rider or a chosen place the day's places wait (LegHost), so nothing about them is asked or offered.
  const aside = legsAside({ to: baseTarget, rescue });
  const legCard = aside ? null : <LegPromptCard compact={landscape} canChoose={canNavigate} onAnother={() => setPlacesOpen(true)} />;

  // The map is the stage of the screen: the turn card floats over its top, and the group and the numbers sit under it.
  const mapData = { line: simRoad?.directions.line ?? routeLine, track: r.points, trackBreaks: breaks, position: spot, accuracy: accM, waypoints, riderMarks, destination, guide: roadTo ? directions?.line : undefined, heading, arrowHeading, glideMs: smooth.glideMs };
  // On the map's top right corner, where the turn card and the numbers it controls are.
  const quietBtn = (
    <View onLayout={(e) => setCornerH(Math.round(e.nativeEvent.layout.height))} style={{ position: 'absolute', top: space[3], right: space[3], gap: space[2] }}>
      <IconButton size={size.compact} icon={quiet ? Eye : EyeOff} label={quiet ? 'Show ride and group details' : 'Hide ride and group details'} onPress={() => setQuiet(!quiet)} />
      <IconButton size={size.compact} icon={Search} label="Set or change destination" onPress={() => setDestOpen(true)} />
      {canShowMedia ? <IconButton size={size.compact} icon={Music} selected={mediaOpen} label={mediaOpen ? 'Hide media controls' : 'Show media controls'} onPress={() => setMediaOpen(!mediaOpen)} /> : null}
    </View>
  );
  const holdStop = (h: number) => <HoldButton label="Hold to stop" icon={Square} color={fixed.stopFill} fill={c.recordFill} minHeight={h} onComplete={stop} />;
  const quickRow = (h: number) => <View style={{ flexDirection: 'row', gap: space[3] }}>{sosBtn(h)}{smallBtn('Report', Megaphone, () => setReportOpen(true), h)}{smallBtn('Group', Users, () => setGroupOpen(true), h)}</View>;
  // The main actions stay at the foot of the screen, whatever else the page holds.
  const actions = (h: number, q: number) => (
    <View style={{ gap: space[3] }}>
      <View style={{ flexDirection: 'row', gap: space[3] }}>{pauseBtn(h)}{waypointBtn(h)}{holdStop(h)}</View>
      {quickRow(q)}
    </View>
  );

  return (
    <Screen scroll={false} footer={landscape ? undefined : actions(88, size.button)} overlay={<>
      <RideDestinationSheet open={destOpen} onClose={() => setDestOpen(false)} near={last} />
      <LegPlacesSheet open={placesOpen && !aside} canChoose={canNavigate} onClose={closePlaces} />
      <ReportSheet open={reportOpen} onClose={() => setReportOpen(false)} at={last} />
      <LeaderExitSheet open={exitOpen} tiles={tiles} successorId={live.successor} onClose={() => setExitOpen(false)} onGone={() => { setExitOpen(false); void doStop(); }} />
      <BackupLeadSheet open={backupOpen && group?.role === 'leader' && others.length > 0} tiles={tiles} successorId={live.successor} onClose={() => useLead.getState().closeBackup()} />
      <GroupSheet open={groupOpen} onClose={() => setGroupOpen(false)} position={last} onRider={showRider} />
      {picked ? <RiderSheet open={riderOpen} tile={picked} me={spot} heading={heading} road={followRoad} canNavigate={canNavigate} onClose={() => setRiderOpen(false)} onGo={() => setGroupOpen(false)} /> : null}
      <CheckinSheet open={checkinOpen} onClose={() => setCheckinOpen(false)} />
      <DocumentsSheet open={docsOpen} onClose={() => setDocsOpen(false)} />
      <CompassOverlay open={compassOpen} heading={compassHeading} onClose={() => setCompassOpen(false)} />
      <CameraCapture open={j.cameraOpen} onPhoto={j.cameraPhoto} onClose={j.closeCamera} />
      <FilmSheet open={!!j.film} source={j.film?.source ?? null} initial={j.film?.entry?.look ?? j.film?.look} onSave={j.saveFilm} onClose={j.closeFilm} />
      <NoteSheet open={noteOpen} canType={j.canType} onSave={j.addNote} onClose={() => setNoteOpen(false)} />
      <Sheet open={journalOpen} title="Ride journal" onClose={() => setJournalOpen(false)}>
        <Button icon={j.recording ? Square : Mic} label={j.recording ? `Stop recording ${Math.floor(j.seconds / 60)}:${String(j.seconds % 60).padStart(2, '0')}` : 'Record a voice note'} onPress={() => void j.toggleVoice()} />
        <Button variant="soft" icon={Camera} label="Take photo" onPress={() => { setJournalOpen(false); void j.addPhoto('camera'); }} />
        <Button variant="soft" icon={PenLine} label={j.canType ? 'Write a note' : 'Write a note (when stopped)'} onPress={() => { setJournalOpen(false); setNoteOpen(true); }} />
        {j.problem ? <Text variant="label" tone="stop">{j.problem}</Text> : null}
      </Sheet>
      <Sheet open={sos} title="SOS" onClose={() => setSos(false)}>
        <SosActions emergency={emergency} onShare={() => void shareHere()} />
      </Sheet>
      {/* Last, so it is over everything: this screen's two sets of controls are chosen by the app, a moment after Android has turned the screen. */}
      <TurnCover />
    </>}>
      <StatusBar hidden={landscape} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: size.target }}>
        <View style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <View accessible accessibilityLabel={r.paused ? 'Paused' : 'Recording'} style={{ width: size.dot, height: size.dot, borderRadius: radius.chip, backgroundColor: r.paused ? c.muted : c.stop }} />
          <Pressable {...glove} accessibilityRole="button" accessibilityLabel={compassHeading === undefined ? 'Compass, no heading yet. Open full screen' : `Compass, heading ${headingWord(compassHeading)}, ${headingDegrees(compassHeading)} degrees. Open full screen`} hitSlop={space[2]} onPress={() => setCompassOpen(true)}>
            <Compass heading={compassHeading} size={compass.mini} />
          </Pressable>
          {/* Upright there is no room for a word beside the buttons: the dot says recording (red) or paused (grey), and Pause turns into Resume. */}
          {landscape ? <Text variant="labelMedium" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>{r.paused ? 'Paused' : r.source === 'sim' ? 'Recording (simulated)' : 'Recording'}</Text> : null}
          {/* Landscape only: the system status bar is hidden there (see <StatusBar hidden> below), so the time, its one useful part, moves into this row. Upright the bar stays and already shows the time. The page redraws every second, so no timer of its own. */}
          {landscape ? <Text variant="labelMedium" numberOfLines={1} style={{ flexShrink: 0 }}>{new Date(nowMs()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</Text> : null}
        </View>
        <View style={{ flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
          {landscape ? <Pressable {...glove} accessibilityRole="button" onPress={() => setReportOpen(true)} style={{ minHeight: size.target, justifyContent: 'center' }}><Text variant="labelMedium" tone="accent">Report</Text></Pressable> : null}
          {landscape ? <Pressable {...glove} accessibilityRole="button" onPress={() => setGroupOpen(true)} style={{ minHeight: size.target, justifyContent: 'center' }}><Text variant="labelMedium" tone="accent">Group</Text></Pressable> : null}
          <Pressable {...glove} accessibilityRole="button" onPress={() => setDocsOpen(true)} style={{ minHeight: size.target, justifyContent: 'center' }}><Text variant="labelMedium" tone="accent">Documents</Text></Pressable>
          <Pressable {...glove} accessibilityRole="button" onPress={() => setJournalOpen(true)} style={{ minHeight: size.target, justifyContent: 'center' }}><Text variant="labelMedium" tone="accent">Journal</Text></Pressable>
          <IconButton plain tone="accent" size={size.target} icon={Minus} label="Minimise" onPress={() => router.replace('/')} />
        </View>
      </View>
      {/* One tree for both ways up, so turning the phone keeps the map: a second map element would be built from nothing mid-ride.
          Upright the map takes the height between the header and the buttons, with the turn card over its top and the group and numbers over its bottom.
          Turned on its side (a handlebar mount) the turn card and numbers float over its left, and the four big buttons stand in a column on the right where a thumb falls. */}
      <View style={{ flex: 1, flexDirection: 'row', gap: space[3], marginTop: landscape ? 0 : space[2] }}>
        <View style={{ flex: 1 }}>
          <OsmMap height="fill" radius={radius.card} follow pointer debug={mapDebug} covered={{ ...(landscape ? { top: 0, bottom: 0, left: sideW ? sideW + space[3] : 0 } : { top: hudH ? hudH + space[3] : 0, bottom: footH && !quiet ? footH + space[3] : 0 }), topRight: cornerH ? space[3] + cornerH : 0 }} onPicker={setPicking} {...mapData} />
          {landscape ? (
              <View pointerEvents="box-none" onLayout={(e) => { const w = Math.round(e.nativeEvent.layout.width); if (w > 0) setSideW(w); }} style={{ position: 'absolute', top: space[3], bottom: space[3], left: space[3], width: '46%', maxWidth: layout.barMax }}>
                {/* The column scrolls when its notices (lost signal, a lead question) make it taller than the screen, so the numbers are never pushed out of sight. It still spreads to the full height when it fits, and the map is still touched through its empty space. */}
                <ScrollView pointerEvents="box-none" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, justifyContent: 'space-between', gap: space[2] }}>
                  <View pointerEvents="box-none" style={{ gap: space[2] }}>{picking ? null : legCard}{picking ? null : instruction ? <TurnCard instruction={instruction} sun={sun} compact onStop={onStop} stopLabel={stopLabel} prompt={shownPrompt} /> : null}{picking ? null : resume}{picking ? null : leadCards}{picking ? null : status}</View>
                  {quiet ? null : <View pointerEvents="box-none" style={{ gap: space[2] }}>{groupRail}{stats}</View>}
                </ScrollView>
              </View>
          ) : (
            <>
              <View pointerEvents="box-none" onLayout={(e) => { const h = Math.round(e.nativeEvent.layout.height); if (h > 0) setHudH(h); }} style={{ position: 'absolute', top: space[3], left: space[3], right: space[3] + size.compact + space[2], gap: space[2] }}>
                {picking ? null : legCard}
                {picking ? null : instruction ? <TurnCard instruction={instruction} sun={sun} onStop={onStop} stopLabel={stopLabel} prompt={shownPrompt} /> : null}
                {picking ? null : resume}
                {picking ? null : leadCards}
                {picking ? null : status}
              </View>
              {quiet ? null : (
                <View pointerEvents="box-none" onLayout={(e) => { const h = Math.round(e.nativeEvent.layout.height); if (h > 0) setFootH(h); }} style={{ position: 'absolute', left: space[3], right: space[3], bottom: space[3], gap: space[2] }}>
                  {groupRail}
                  {stats}
                </View>
              )}
            </>
          )}
          {quietBtn}
        </View>
        {landscape ? <View style={{ width: size.ride + space[8], gap: space[3] }}>{pauseBtn(size.button)}{waypointBtn(size.button)}{holdStop(size.button)}{sosBtn(size.button)}</View> : null}
      </View>
    </Screen>
  );
}
