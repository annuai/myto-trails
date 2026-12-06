// One trail: its details, access, map and the ways to save it offline, plan it or ride it.

import { useEffect, useMemo, useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AlertTriangle, Bookmark, CalendarPlus, CloudOff, Download, Stamp, Trash2 } from 'lucide-react-native';
import { accessOf, conditionOf, dur, headline, verificationOf } from '@/api/status';
import { toLatLng } from '@/api/types';
import { setSaved, useSaved, useTrail } from '@/api/useApi';
import { useTrailCommentsSection } from '@/features/community/useTrailCommentsSection';
import { PlanTripSheet } from '@/features/trip/PlanTripSheet';
import { uid } from '@/lib/id';
import { trailStartPoint } from '@/lib/trailStart';
import { trailStop } from '@/lib/tripStops';
import { RideStartActions } from '@/features/trip/RideStartActions';
import { recordNow, rideLoneTrail } from '@/features/trip/startTrip';
import { TrailCarry } from '@/features/trail/TrailCarry';
import { WomenSafe } from '@/features/trail/WomenSafe';
import { RiderReports } from '@/features/RiderReports';
import { markRidden, unmarkRidden } from '@/api/ridden';
import { useRidden } from '@/features/passport/useRidden';
import { ElevationChart } from '@/ui/ElevationChart';
import { RouteCheck } from '@/features/RouteCheck';
import { listInstalled } from '@/lib/offlineRegions/store';
import { regionAt } from '@/lib/offlineRegions/style';
import { deleteTiles, downloadTiles, hasTiles, tilesAvailable } from '@/lib/offlineTiles';
import { formatDate } from '@/lib/dates';
import { asText, distanceKm, elevationM } from '@/lib/units';
import { useAuth } from '@/store/auth';
import { useTrailStore } from '@/store/trails';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Columns } from '@/ui/Columns';
import { useLayout } from '@/ui/useLayout';
import { StatusChip } from '@/ui/Chip';
import { BackHeader, SectionTitle } from '@/ui/Header';
import { Icon } from '@/ui/Icon';
import { ListCard, Row } from '@/ui/ListCard';
import { OsmMap } from '@/ui/map/OsmMap';
import { RouteArt } from '@/ui/RouteArt';
import { Screen } from '@/ui/Screen';
import { Text } from '@/ui/Text';
import { space, media, radius } from '@/theme/tokens';
import { nowMs } from '@/lib/clock';
import { track } from '@/lib/analytics';

const label = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const mb = (bytes: number) => `${Math.max(0.1, bytes / 1_000_000).toFixed(1)} MB`;

export default function TrailDetail() {
  const { id: slug } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { landscape } = useLayout();
  const t = useTrail(slug);
  useEffect(() => { if (slug) track('trail_viewed', { trail: slug }); }, [slug]);
  const token = useAuth((s) => s.token);
  const saved = useSaved();
  const { offline, downloading, download, removeDownload, planTrip } = useTrailStore();
  const [planning, setPlanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const comments = useTrailCommentsSection(slug);
  const ridden = useRidden();
  const iRode = !!ridden.items?.some((r) => r.slug === slug);
  const toggleRidden = async () => {
    if (!token) return router.push('/you');
    setBusy(true); setProblem(undefined);
    try { await (iRode ? unmarkRidden(token, slug) : markRidden(token, slug)); ridden.reload(); } catch (e) { setProblem(e instanceof Error ? e.message : 'Could not update your list.'); } finally { setBusy(false); }
  };
  /** Map tiles saved for this trail: a percentage while they download, true once saved. */
  const [tiles, setTiles] = useState<number | true>();
  useEffect(() => { void hasTiles(slug).then((v) => v && setTiles(true)).catch(() => undefined); }, [slug]);
  const routeDto = t.data?.route;
  const line = useMemo(() => (routeDto ? toLatLng(routeDto.line) : undefined), [routeDto]);
  /** A downloaded region that holds the trail's start already has its map, so the trail skips its own tiles. */
  const [regions, setRegions] = useState<Awaited<ReturnType<typeof listInstalled>>>([]);
  useEffect(() => { void listInstalled().then(setRegions).catch(() => undefined); }, []);
  const start = line?.[0];
  const inRegion = !!start && !!regionAt(start, regions);

  if (!t.data) {
    return <Screen><BackHeader title="Trails" /><Text variant="body" tone={t.error ? 'stop' : 'muted'}>{t.error ?? 'Loading…'}</Text>{t.error ? <View style={{ marginTop: space[4] }}><Button variant="soft" label="Try again" onPress={t.reload} /></View> : null}</Screen>;
  }
  const { detail, route } = t.data;
  const isSaved = !!saved.data?.some((i) => i.trail?.slug === slug);
  const pack = offline[slug];
  const h = headline(detail);
  const needsCare = h.status !== 'good';
  const photos = detail.media ?? [];
  const hero = photos.find((m) => m.role === 'cover') ?? photos[0];
  const heroUri = hero?.variants['1200'] ?? hero?.variants['800'] ?? detail.cover?.variants['800'];
  const gallery = photos.filter((m) => m !== hero);


  const toggleSave = async () => {
    if (!token) return router.push('/you');
    setBusy(true); setProblem(undefined);
    try { await setSaved(slug, !isSaved, token); saved.reload(); } catch (e) { setProblem(e instanceof Error ? e.message : 'Could not update Saved.'); } finally { setBusy(false); }
  };
  const getPack = async () => {
    setProblem(undefined);
    try {
      await download(slug);
      // The map itself, when the project has a tile provider that allows saving tiles (the public OpenStreetMap servers do not).
      const saved = useTrailStore.getState().offline[slug]?.route;
      if (tilesAvailable && saved && !inRegion) { setTiles(0); await downloadTiles(slug, toLatLng(saved.line), setTiles); setTiles(true); }
    } catch (e) { setTiles(undefined); setProblem(e instanceof Error ? e.message : 'Download failed.'); }
  };
  const dropPack = () => { removeDownload(slug); void deleteTiles(slug).catch(() => undefined); setTiles(undefined); };

  const topEl = (<>
      <Card padded={false}>
        {heroUri ? <Image source={{ uri: heroUri }} accessibilityLabel={hero?.altText ?? detail.cover?.altText} style={{ width: '100%', aspectRatio: 16 / 10 }} resizeMode="cover" /> : <RouteArt seed={0} height={180} />}
      </Card>
      {hero?.credit ? <Text variant="caption" tone="muted" style={{ marginTop: space[2] }}>Photo: {hero.credit}</Text> : null}
      <View style={{ marginTop: space[6], gap: space[2] }}>
        <Text variant="title">{detail.name}</Text>
        <Text variant="label" tone="muted">{detail.nearestTown}, {detail.state.name}</Text>
        <Text variant="data" tone="muted">{[detail.distanceKm != null && asText(distanceKm(detail.distanceKm)), detail.estDurationMin != null && dur(detail.estDurationMin), label(detail.difficulty), detail.elevationGainM != null && `${asText(elevationM(detail.elevationGainM))} climb`].filter(Boolean).join(' · ')}</Text>
      </View>
      {needsCare ? (
        <Card style={{ marginTop: space[5], flexDirection: 'row', gap: space[4], alignItems: 'flex-start' }}>
          <Icon icon={AlertTriangle} tone="caution" />
          <Text variant="label" style={{ flex: 1 }}>{h.label}. Check access before you ride. Myto Moto never calls an unverified or restricted trail open.</Text>
        </Card>
      ) : null}
      <SectionTitle>Can I ride it</SectionTitle>
      <ListCard>
        <Row label="Access" right={<StatusChip status={accessOf(detail.accessClass).status} label={accessOf(detail.accessClass).label} />} />
        <Row label="Condition" right={<StatusChip status={conditionOf(detail.condition).status} label={conditionOf(detail.condition).label} />} />
        <Row label="Verification" right={<StatusChip status={verificationOf(detail.verification.level).status} label={verificationOf(detail.verification.level).label} />} />
        {detail.verifiedAt ? <Row label="Verified" value={formatDate(detail.verifiedAt.slice(0, 10))} mono /> : null}
      </ListCard>
      <RiderReports slug={slug} />
      {detail.permissionInstructions ? <><SectionTitle>Getting permission</SectionTitle><Card><Text variant="body">{detail.permissionInstructions}</Text></Card></> : null}
  </>);
  const routeEl = (<>
      <SectionTitle>Route</SectionTitle>
      {line ? <OsmMap height={260} line={line} radius={24} /> : <Card><Text variant="label" tone="muted">The route line is not published for this trail.</Text></Card>}
      {route ? <Text variant="data" tone="muted" style={{ marginTop: space[3] }}>{asText(distanceKm(route.distanceKm))} · +{asText(elevationM(route.elevGainM))} / −{asText(elevationM(route.elevLossM))} · {route.minElevM}–{asText(elevationM(route.maxElevM))}</Text> : null}
      {route?.profile?.length ? <View style={{ marginTop: space[4] }}><ElevationChart samples={route.profile} /></View> : null}
      {line ? <View style={{ marginTop: space[4] }}><RouteCheck line={line} /></View> : null}
      {detail.hazards.length || detail.safetyNotes ? (
        <>
          <SectionTitle>Safety</SectionTitle>
          <Card style={{ gap: space[3] }}>
            {detail.hazards.length ? <Text variant="labelMedium">{detail.hazards.map(label).join(' · ')}</Text> : null}
            {detail.safetyNotes ? <Text variant="body">{detail.safetyNotes}</Text> : null}
          </Card>
        </>
      ) : null}
      <WomenSafe slug={slug} marks={t.fromOffline ? undefined : detail.womenSafe} token={token} reload={t.reload} />
      <TrailCarry carry={detail.carry} />
      {gallery.length ? (
        <>
          <SectionTitle>Photos</SectionTitle>
          {/* flexGrow 0: a horizontal ScrollView grows by default, and on Android this strip stretched about 2,000 px tall, a blank page that also took the vertical swipes (2026-12-03). */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[3], paddingRight: space[5] }} style={[{ flexGrow: 0 }, landscape ? undefined : { marginHorizontal: -space[5], paddingLeft: space[5] }]}>
            {gallery.map((m) => (
              <View key={m.position} style={{ width: media.trailPhotoW, gap: space[2] }}>
                <Image source={{ uri: m.variants['800'] ?? m.variants['400'] }} accessibilityLabel={m.altText} style={{ width: media.trailPhotoW, height: media.trailPhotoH, borderRadius: radius.card }} resizeMode="cover" />
                {m.caption || m.credit ? <Text variant="caption" tone="muted">{[m.caption, m.credit && `Photo: ${m.credit}`].filter(Boolean).join(' · ')}</Text> : null}
              </View>
            ))}
          </ScrollView>
        </>
      ) : null}
      {detail.description ? <><SectionTitle>About</SectionTitle><Text variant="body">{detail.description}</Text></> : <View style={{ marginTop: space[4] }}><Text variant="body">{detail.summary}</Text></View>}
  </>);
  const actionsEl = (<>
      <View style={{ marginTop: space[8], gap: space[3] }}>
        <RideStartActions trail={{ slug, name: detail.name, status: h.status, statusLabel: h.label }} label="Start ride" onNavigate={() => planTrip(detail)} onStart={() => { planTrip(detail); rideLoneTrail({ slug, name: detail.name, status: h.status, statusLabel: h.label }, trailStartPoint(detail)); recordNow(router); }} />
        {pack ? (
          <Button variant="soft" icon={Trash2} label="Remove offline copy" trailing={mb(pack.bytes)} onPress={dropPack} />
        ) : (
          <Button variant="soft" icon={Download} label={downloading[slug] ? 'Saving…' : typeof tiles === 'number' ? `Saving map ${tiles}%` : 'Save for offline'} disabled={!!downloading[slug] || typeof tiles === 'number'} onPress={getPack} />
        )}
        <Button variant="soft" icon={Bookmark} label={isSaved ? 'Saved. Tap to remove' : token ? 'Save this trail' : 'Sign in to save'} disabled={busy} onPress={toggleSave} />
        <Button variant="soft" icon={Stamp} label={iRode ? "Ridden. Tap to undo" : token ? "I've ridden this" : 'Sign in to mark as ridden'} disabled={busy} onPress={() => void toggleRidden()} />
        <Button variant="soft" icon={CalendarPlus} label="Plan a trip" arrow onPress={() => setPlanning(true)} />
      </View>
      {problem ? <Text variant="label" tone="stop" style={{ marginTop: space[4] }}>{problem}</Text> : null}
  </>);

  return (
    <Screen overlay={<>
      <PlanTripSheet open={planning} onClose={() => setPlanning(false)} name={detail.name} stop={trailStop({ slug, name: detail.name, status: h.status, statusLabel: h.label }, trailStartPoint(detail), uid())} onCreated={(tripId) => router.push(`/trips/${tripId}`)} />
      {comments.overlay}
    </>}>
      <BackHeader title="Trails" />
      {t.fromOffline ? <Card style={{ marginBottom: space[3], flexDirection: 'row', gap: space[3], alignItems: 'center' }}><Icon icon={CloudOff} tone="muted" /><Text variant="label" tone="muted" style={{ flex: 1 }}>Showing your downloaded copy, saved {formatDate(new Date(pack?.savedAt ?? nowMs()).toISOString().slice(0, 10))}. Access may have changed.</Text></Card> : null}
      <Columns rightStartsWithSection left={<>{topEl}{routeEl}</>} right={<>{actionsEl}{comments.body}</>} />
      <Text variant="caption" tone="muted" style={{ textAlign: 'center', marginTop: space[5] }}>{tiles === true ? 'Offline saves the details, access, route and map.' : inRegion ? 'Offline saves the details, access and route. The map is already saved with your offline region.' : 'Offline saves the details, access and route. Map tiles still need a connection.'}</Text>
    </Screen>
  );
}
