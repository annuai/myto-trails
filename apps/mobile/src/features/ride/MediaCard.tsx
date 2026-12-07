import { Image, View } from 'react-native';
import { Music, Pause, Play, SkipBack, SkipForward } from 'lucide-react-native';
import { trackSubtitle, type Track } from '@/lib/nowPlaying';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, size, space } from '@/theme/tokens';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Icon } from '@/ui/Icon';
import { IconButton } from '@/ui/IconButton';
import { Marquee } from '@/ui/Marquee';
import { ScalePressable } from '@/ui/motion';
import { Text } from '@/ui/Text';
import { musicApp } from '@/lib/musicApps';
import { useMusicApp } from '@/store/musicApp';
import type { MediaCommand, NowPlayingStatus } from './useNowPlaying';

type Props = { status: NowPlayingStatus; track?: Track; onCommand: (name: MediaCommand) => void; onAllow: () => void; onStart: () => void };

/**
 * The ride's media panel: it takes the place of the numbers in their own card, same fill and edge, so showing it moves nothing else on the screen.
 * The cover, the title and artist (the title rolls when long), then previous, play or pause, and next. Without notification access it asks once.
 */
export function MediaCard({ status, track, onCommand, onAllow, onStart }: Props) {
  const { c } = useTheme();
  const chosen = musicApp(useMusicApp((s) => s.app));
  const tile = size.target;
  const cover = (
    <View style={{ width: tile, height: tile, borderRadius: radius.control, overflow: 'hidden', backgroundColor: c.line, alignItems: 'center', justifyContent: 'center' }}>
      {track?.art ? <Image source={{ uri: track.art }} accessibilityIgnoresInvertColors style={{ width: tile, height: tile }} /> : <Icon icon={Music} size={22} tone="muted" />}
    </View>
  );
  return (
    <Card padded={false} fill={c.hudFill} style={{ paddingHorizontal: space[3], paddingVertical: space[2], minHeight: size.button + space[2] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: size.button }}>
        {status === 'controls' && chosen ? <ScalePressable accessibilityRole="button" accessibilityLabel={`Open ${chosen.name}`} onPress={onStart}>{cover}</ScalePressable> : cover}
        {status === 'needs-access' ? (
          <>
            <View style={{ flex: 1, gap: space.half }}>
              <Text variant="bodyMedium" numberOfLines={1}>See what is playing</Text>
              <Text variant="caption" tone="muted" numberOfLines={2}>Allow notification access to Myto Moto once.</Text>
            </View>
            <Button variant="soft" label="Allow" onPress={onAllow} />
          </>
        ) : status === 'ready' && track ? (
          <>
            <View style={{ flex: 1, gap: space.half }}>
              <Marquee variant="bodyMedium">{track.title}</Marquee>
              {trackSubtitle(track) ? <Text variant="caption" tone="muted" numberOfLines={1}>{trackSubtitle(track)}</Text> : null}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
              <IconButton plain size={size.compact} icon={SkipBack} label="Previous song" onPress={() => onCommand('previous')} />
              <ScalePressable accessibilityRole="button" accessibilityLabel={track.playing ? 'Pause music' : 'Play music'} onPress={() => onCommand(track.playing ? 'pause' : 'play')}
                style={{ width: size.target, height: size.target, borderRadius: radius.chip, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
                <Icon icon={track.playing ? Pause : Play} size={22} color={c.accentInk} />
              </ScalePressable>
              <IconButton plain size={size.compact} icon={SkipForward} label="Next song" onPress={() => onCommand('next')} />
            </View>
          </>
        ) : status === 'controls' ? (
          <>
            <View style={{ flex: 1, gap: space.half }}>
              <Text variant="bodyMedium" numberOfLines={1}>{chosen ? chosen.name : 'Music'}</Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>{chosen ? 'Tap the note to open it' : 'Pick a music app in Others'}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
              <IconButton plain size={size.compact} icon={SkipBack} label="Previous song" onPress={() => onCommand('previous')} />
              <ScalePressable accessibilityRole="button" accessibilityLabel="Play or pause music" onPress={() => onCommand('toggle')}
                style={{ width: size.target, height: size.target, borderRadius: radius.chip, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
                <Icon icon={Play} size={22} color={c.accentInk} />
              </ScalePressable>
              <IconButton plain size={size.compact} icon={SkipForward} label="Next song" onPress={() => onCommand('next')} />
            </View>
          </>
        ) : (
          <>
            <View style={{ flex: 1, gap: space.half }}>
              <Text variant="bodyMedium" numberOfLines={1}>Nothing playing</Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>{chosen ? 'Start it from here.' : 'Pick a music app in Others.'}</Text>
            </View>
            {chosen ? <Button variant="soft" label={`Play ${chosen.name}`} onPress={onStart} /> : null}
          </>
        )}
      </View>
    </Card>
  );
}
