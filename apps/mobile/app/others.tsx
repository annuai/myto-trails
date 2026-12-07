import { Linking, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { Activity, Bug, ChartColumn, Contrast, Gauge, Map as MapIcon, MapPinned, MessagesSquare, Music, Palette, Route, Sparkles, Vibrate } from 'lucide-react-native';
import { DISCORD_URL } from '@moto-trails/domain';
import { setUsageStats } from '@/lib/analytics';
import { useAppearance } from '@/store/appearance';
import { themeById } from '@/theme/themes';
import { useOsm } from '@/store/osm';
import { useActivityPermission } from '@/lib/useActivityPermission';
import { BackHeader, PageTitle } from '@/ui/Header';
import { ListCard, Row } from '@/ui/ListCard';
import { Screen } from '@/ui/Screen';

/** The small settings that do not belong with anything else: how the app feels and looks, crash reports and usage statistics, and where to chat with other riders. */
export default function Others() {
  const router = useRouter();
  const inverted = useAppearance((s) => s.inverted);
  const style = themeById(useAppearance((s) => s.style));
  const haptics = useAppearance((s) => s.haptics);
  const speedTicks = useAppearance((s) => s.speedTicks);
  const crashReports = useAppearance((s) => s.crashReports);
  const usageStats = useAppearance((s) => s.usageStats);
  const osmOn = useOsm((s) => s.asked && s.enabled);
  const set = useAppearance.getState();
  const motion = useActivityPermission();
  return (
    <Screen>
      <BackHeader title="You" />
      <PageTitle>Others</PageTitle>
      <ListCard>
        <Row icon={Vibrate} label="Haptics" sub="Taps and vibration for checks, finished tasks and marks" value={haptics ? 'On' : 'Off'} onPress={() => set.setHaptics(!haptics)} />
        {haptics ? <Row icon={Gauge} label="Speed ticks" sub="A soft tick each time your speed passes a multiple of 10, and as numbers roll" value={speedTicks ? 'On' : 'Off'} onPress={() => set.setSpeedTicks(!speedTicks)} /> : null}
        <Row icon={Palette} label="Style" sub="How the app looks and moves" value={style.name} onPress={() => router.push('/style')} />
        <Row icon={Contrast} label="Inverted colours" sub="Light riding screen, dark everywhere else" value={inverted ? 'On' : 'Off'} onPress={() => set.setInverted(!inverted)} />
        <Row icon={Sparkles} label="Motion preview" sub="Replay the new animations and feel each haptic" onPress={() => router.push('/dev/motion')} />
        {motion === 'unsupported' ? null : <Row icon={Activity} label={Platform.OS === 'android' ? 'Physical activity' : 'Motion & Fitness'}
          sub={motion === 'denied' ? 'Off. Turn it on in Settings so notes and search open sooner when you stop' : motion === 'granted' ? 'Tells a red light from riding. It stays on this phone' : 'Asked before your next ride'}
          value={motion === 'granted' ? 'On' : 'Off'} onPress={motion === 'denied' ? () => void Linking.openSettings() : undefined} />}
        <Row icon={Music} label="Music app" sub="Which app the ride screen's play button starts" onPress={() => router.push('/music')} />
        <Row icon={Route} label="Routes" sub="Spoken directions, and roads to avoid or prefer" onPress={() => router.push('/routing')} />
        <Row icon={MapPinned} label="Offline maps" sub="Keep a region's map, place search and directions on your phone" onPress={() => router.push('/offline-maps')} />
        <Row icon={MapIcon} label="Improve the map" sub="Share rides with OpenStreetMap" value={osmOn ? 'On' : 'Off'} onPress={() => router.push('/osm')} />
        <Row icon={Bug} label="Crash reports" sub="Sends the error when the app crashes. No rides, routes or contacts; it can show roughly which city you are in" value={crashReports ? 'On' : 'Off'} onPress={() => set.setCrashReports(!crashReports)} />
        <Row icon={ChartColumn} label="Usage statistics" sub="Counts which screens are used, without your name, rides, routes or location" value={usageStats ? 'On' : 'Off'} onPress={() => setUsageStats(!usageStats)} />
        <Row icon={MessagesSquare} label="Join our Discord" sub="Suggest improvements and chat with other riders" onPress={() => void Linking.openURL(DISCORD_URL)} />
      </ListCard>
    </Screen>
  );
}
