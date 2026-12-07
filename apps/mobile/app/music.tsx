import { Check, Music } from 'lucide-react-native';
import { Platform } from 'react-native';
import { MUSIC_APPS, startMode } from '@/lib/musicApps';
import { space } from '@/theme/tokens';
import { useMusicApp } from '@/store/musicApp';
import { BackHeader, PageTitle } from '@/ui/Header';
import { ListCard, Row } from '@/ui/ListCard';
import { Screen } from '@/ui/Screen';
import { Text } from '@/ui/Text';

/** Which music app the ride screen's play button starts when nothing is playing. */
export default function MusicSettings() {
  const { app, set } = useMusicApp();
  const os = Platform.OS === 'ios' ? 'ios' : 'android';
  return (
    <Screen>
      <BackHeader title="Others" />
      <PageTitle>Music app</PageTitle>
      <ListCard>
        {MUSIC_APPS.map((a) => (
          <Row key={a.id} icon={app === a.id ? Check : Music} label={a.name}
            sub={startMode(os, a.id) === 'background' ? 'Starts from the ride screen without opening it' : 'Opens the app; press play there'}
            value={app === a.id ? 'Selected' : undefined} onPress={() => set(app === a.id ? undefined : a.id)} />
        ))}
      </ListCard>
      <Text variant="label" tone="muted" style={{ marginTop: space[4] }}>
        {os === 'android'
          ? 'Myto Moto sends the app a play press, so music starts without opening it. Tap the selected app again to clear it.'
          : 'iPhone lets Myto Moto start Apple Music in the background. Spotify and YouTube Music can only be opened, not started, from another app.'}
      </Text>
    </Screen>
  );
}
