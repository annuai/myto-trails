// The You tab: who the rider is, with the way into their journal, marks, documents, backup, fuel, notifications and other settings.

import { useState } from 'react';
import { Linking, Platform, Share, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Award, Bell, Cloud, House, BookOpen, Globe, CalendarDays, ClipboardList, Flame, Fuel, IdCard, LifeBuoy, Link2, LogIn, LogOut, Luggage, ShieldAlert, Stamp, Route as RouteIcon, Share2, TriangleAlert, Wrench, Users, Ellipsis } from 'lucide-react-native';
import Constants from 'expo-constants';
import { CONTACT_EMAIL, MYTO_URL, versionLabel } from '@moto-trails/domain';
import { useMyBike } from '@/features/bike/useMyBike';
import { SharedLinksSheet } from '@/features/privacy/SharedLinksSheet';
import { countryName } from '@/lib/countryNames';
import { signOut, startSignIn } from '@/lib/signIn';
import { chooseStanding } from '@/lib/standingSync';
import { STANDING_CONSENT, STANDING_TITLE } from '@/lib/story/standing';
import { useStandingPref } from '@/store/standingPref';
import { useAuth } from '@/store/auth';
import { asText, distanceKm } from '@/lib/units';
import { yearRecap } from '@/lib/yearRecap';
import { useProfile } from '@/store/profile';
import { useDistanceUnit, useHomeCountry } from '@/store/region';
import { totalKm, useRides } from '@/store/rides';
import { useTodos } from '@/store/todos';
import { MARKS } from '@/lib/marks';
import { useMarks } from '@/store/marks';
import { useJournal } from '@/store/journal';
import { useLegacyLinks } from '@/store/legacySharedLinks';
import { useTrips } from '@/store/trips';
import { Avatar } from '@/ui/Avatar';
import { LegalFooter } from '@/ui/LegalFooter';
import { RiderBanner } from '@/ui/RiderBanner';
import { BikeCard } from '@/ui/BikeCard';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Measure } from '@/ui/Measure';
import { useSync, waitingCount } from '@/store/sync';
import { PageTitle, SectionTitle } from '@/ui/Header';
import { ListCard, Row } from '@/ui/ListCard';
import { Columns } from '@/ui/Columns';
import { Pronunciation } from '@/ui/Pronunciation';
import { Screen } from '@/ui/Screen';
import { SocialLinks } from '@/ui/SocialLinks';
import { Text } from '@/ui/Text';
import { media, space } from '@/theme/tokens';
import { ScalePressable } from '@/ui/motion';

export default function You() {
  const router = useRouter();
  const home = useHomeCountry();
  const sync = useSync();
  const standingOn = useStandingPref((s) => s.optIn);
  const standingError = useStandingPref((s) => s.error);
  const unit = useDistanceUnit(); // re-draws this page's distances when the unit changes
  const rides = useRides((s) => s.rides);
  const { licence, vehicle, contacts } = useProfile();
  const journalCount = useJournal((s) => s.entries.length);
  const tripCount = useTrips((s) => s.trips.length);
  const openTodos = useTodos((s) => s.todos.filter((t) => !t.done).length);
  const user = useAuth((s) => s.user);
  const token = useAuth((s) => s.token);
  const signedIn = !!token;
  const { bike, me } = useMyBike();
  const [authError, setAuthError] = useState<string>();
  const sharedLinks = useLegacyLinks((s) => s.links.length);
  const [linksOpen, setLinksOpen] = useState(false);
  const marksHeld = useMarks((s) => MARKS.filter((m) => s.held[m.id]).length);
  const real = rides.filter((r) => !r.sample).length;
  const docs = [licence && 'Licence', vehicle && 'Vehicle', contacts.length && `${contacts.length} contact${contacts.length > 1 ? 's' : ''}`].filter(Boolean).join(' · ');

  const reportProblem = () => {
    const body = `\n\n---\nMyto Moto ${versionLabel(Constants.expoConfig?.version)}\n${Platform.OS} ${Platform.Version}`;
    void Linking.openURL(`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Myto Moto: a problem')}&body=${encodeURIComponent(body)}`);
  };

  return (
    <Screen tabs brand fadeTabs endCap={<RiderBanner />} overlay={<SharedLinksSheet open={linksOpen} onClose={() => setLinksOpen(false)} />}>
      <PageTitle>You</PageTitle>
      {/* Portrait reads top to bottom: ridden, your bike, account, then what you keep. Account stays under the bike; landscape puts the settings on the right. */}
      <Columns rightStartsWithSection left={<>
      <Card style={{ padding: space[6], gap: space[2] }}>
        <Text variant="label" tone="muted">Ridden with Myto Moto</Text>
        <Measure parts={distanceKm(totalKm(rides))} size="liveSecondary" />
        <Text variant="label" tone="muted">{real} ride{real === 1 ? '' : 's'} recorded</Text>
      </Card>
      {signedIn ? (
        <>
          <SectionTitle>Your bike</SectionTitle>
          <BikeCard bike={bike} onPress={() => router.push('/bike')} />
        </>
      ) : null}
      <SectionTitle>Account</SectionTitle>
      {signedIn ? (
        // Just who you are: the picture and the name. Opens Profile settings.
        <ScalePressable scaleTo={0.985} accessibilityRole="button" accessibilityLabel="Profile settings" onPress={() => router.push('/profile')}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
            <Avatar name={user?.displayName || 'Rider'} url={me.data?.avatarUrl} own size={media.avatarLg} />
            <Text variant="bodyMedium" style={{ flex: 1 }}>{user?.displayName || 'Rider'}</Text>
          </Card>
        </ScalePressable>
      ) : (
        <Card style={{ gap: space[3] }}>
          <Text variant="label" tone="muted">Sign in with the same email link as moto-trails.com to see your Saved trails and upload rides.</Text>
          <Button icon={LogIn} label="Sign in with email" onPress={() => { setAuthError(undefined); startSignIn().catch((e: Error) => setAuthError(e.message)); }} />
        </Card>
      )}
      {authError ? <Text variant="label" tone="stop" style={{ marginTop: space[2] }}>{authError}</Text> : null}
      <SectionTitle>Keep track</SectionTitle>
      <ListCard>
        <Row icon={RouteIcon} label="Ride log" value={`${rides.length}`} mono onPress={() => router.push('/rides')} />
        <Row icon={Flame} label="Where I ride" sub="A heat map of your own rides" onPress={() => router.push('/rides/heat')} />
        <Row icon={CalendarDays} label="Your year" value={asText(distanceKm(yearRecap(rides, new Date().getFullYear()).distanceKm))} mono onPress={() => router.push('/recap')} />
        <Row icon={Fuel} label="Fuel logs" sub="What your rides cost in petrol" onPress={() => router.push('/fuel')} />
        <Row icon={Stamp} label="Trails ridden" onPress={() => router.push('/passport')} />
        <Row icon={Award} label="Marks" sub="First times and running totals" value={`${marksHeld} of ${MARKS.length}`} mono onPress={() => router.push('/marks')} />
        <Row icon={Luggage} label="Trips" value={`${tripCount}`} mono onPress={() => router.push('/trips')} />
        <Row icon={BookOpen} label="Journal" value={`${journalCount}`} mono onPress={() => router.push('/journal')} />
        <Row icon={ClipboardList} label="To-do list" value={`${openTodos} open`} onPress={() => router.push('/todos')} />
        <Row icon={Wrench} label="Fix it" sub="Repair guides, pre-ride check and toolkit" onPress={() => router.push('/fixit')} />
        <Row icon={IdCard} label="Documents and emergency" sub={docs || 'Licence, vehicle, emergency contacts'} onPress={() => router.push('/documents')} />
      </ListCard>
      </>} right={<>
      <SectionTitle>Settings</SectionTitle>
      <ListCard>
        <Row icon={ShieldAlert} label="Crash detection" sub="Beta. Asks if you are OK after a crash" onPress={() => router.push('/safety')} />
        <Row icon={Globe} label="Country and units" sub={`${home ? countryName(home) : 'Not set'} · ${unit === 'mi' ? 'miles' : 'kilometres'}`} onPress={() => router.push('/region')} />
        <Row icon={House} label="Home and work" sub="Used for the ride home offer and to end a ride when you arrive" onPress={() => router.push('/home-place')} />
        <Row icon={Bell} label="Notifications" sub="Reminders for to-dos and trips" onPress={() => router.push('/notifications/settings')} />
        <Row icon={Ellipsis} label="Others" sub="Haptics, colours, motion, offline maps, improve the map, crash reports and Discord" onPress={() => router.push('/others')} />
        <Row icon={LifeBuoy} label="Report a problem" sub="Opens an email with your app version" onPress={reportProblem} />
      </ListCard>
      <SectionTitle>Privacy</SectionTitle>
      <ListCard>
        <Row icon={Users} label={STANDING_TITLE} sub={STANDING_CONSENT} value={standingOn ? 'On' : 'Off'} onPress={() => void chooseStanding(!standingOn)} />
        {sharedLinks ? <Row icon={Link2} label={`Links you shared (${sharedLinks})`} sub="Stop sharing" onPress={() => setLinksOpen(true)} /> : null}
      </ListCard>
      {standingError ? <Text variant="label" tone="stop" style={{ marginTop: space[2] }}>{standingError}</Text> : null}
      <SectionTitle>Backup</SectionTitle>
      <ListCard>
        <Row icon={Cloud} label="Backup & Sync" sub={sync.enabled ? `Sync is on · ${sync.lastError ?? (!sync.v2 && !sync.migration ? 'Update your sync to encrypt it' : waitingCount(sync) > 0 ? `Waiting to sync: ${waitingCount(sync)}` : 'Up to date')}` : 'Export, import, and sync across phones'} onPress={() => router.push('/backup')} />
      </ListCard>
      <View style={{ marginTop: space[8] }} />
      <ListCard>
        <Row icon={TriangleAlert} tone="stop" label="Danger zone" sub="Erase my data, delete my account" onPress={() => router.push('/danger')} />
      </ListCard>
      </>} />
      {signedIn ? <View style={{ marginTop: space[8] }}><Button variant="soft" icon={LogOut} label="Sign out" onPress={() => void signOut()} /></View> : null}
      <View style={{ marginTop: space[6], gap: space[4] }}>
        <Button variant="soft" icon={Share2} label="Share Myto Moto" onPress={() => void Share.share({ message: `Myto Moto, the motorcycle trails app: ${MYTO_URL}`, url: MYTO_URL })} />
        <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>Your rides, journal and documents stay on this device. Myto Moto does not replace emergency services.</Text>
        <LegalFooter />
        <SocialLinks />
        <Pronunciation />
      </View>
    </Screen>
  );
}
