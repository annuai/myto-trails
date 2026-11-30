import { View } from 'react-native';
import { X } from 'lucide-react-native';
import { useEffect } from 'react';
import { cardWords, placeRows, showPlacesButton } from '@/lib/legCard';
import { nowMs } from '@/lib/clock';
import { useLegs, useLegView } from '@/store/legs';
import { shadow, space } from '@/theme/tokens';
import { buzz } from '@/lib/haptics';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { ListCard, Row } from '@/ui/ListCard';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';

/**
 * The leg question over the top of the map: "Off to X?", the route at a line's start, "Skip X?" and Undo. Every one answers itself, so
 * it never needs a tap while moving. The countdown moves because the live screen, which draws this, redraws every second. "Another
 * place" is offered only when `canChoose` (stopped or paused, the rule for navigation): picking from a list is not for a moving bike.
 * With no question, a standing rider still gets "Day's places", to head somewhere else or stop being guided.
 */
export function LegPromptCard({ compact, canChoose, onAnother }: { /** Sideways, where height is short. */ compact?: boolean; canChoose: boolean; onAnother: () => void }) {
  const prompt = useLegs((s) => s.prompt);
  const { active, stops, ahead } = useLegView();
  const guiding = useLegs((s) => !!s.currentId);
  const name = prompt.kind === 'idle' ? undefined : stops.find((s) => s.id === prompt.stopId)?.name;
  const card = name === undefined ? null : cardWords(prompt, name, nowMs());
  if (!card) {
    if (!showPlacesButton({ card: false, active, canChoose, ahead: ahead.length, guiding })) return null;
    return (
      <Card padded={false} style={{ padding: space[2], overflow: 'visible', ...shadow.ride }}>
        <Button onCard variant="soft" label="Day's places" onPress={onAnother} />
      </Card>
    );
  }
  const answer = useLegs.getState().answer;
  return (
    <Card padded={false} style={{ padding: space[3], gap: space[3], overflow: 'visible', ...shadow.ride }}>
      <View style={{ gap: space.half }}>
        <Text variant="section" numberOfLines={2} accessibilityLiveRegion="polite">{card.title}</Text>
        <Text variant="data" tone="muted" numberOfLines={1}>{card.note}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        {card.actions.map((a, i) => <Button key={a.answer} flex big={!compact} onCard variant={i ? 'soft' : 'accent'} label={a.label} onPress={() => { buzz.confirm(); answer(a.answer); }} />)}
      </View>
      {prompt.kind !== 'offTo' ? null : canChoose
        ? <Button onCard variant="soft" label="Another place" onPress={() => { answer('another'); onAnother(); }} />
        : <Text variant="caption" tone="muted">Stop to choose another place.</Text>}
    </Card>
  );
}

/**
 * The places of the day, to head to one, or to stop being guided. Render it in the screen's `overlay`. It closes when the bike moves,
 * and stays closed: it must not spring open again at the next stop.
 */
export function LegPlacesSheet({ open, canChoose, onClose }: { open: boolean; canChoose: boolean; onClose: () => void }) {
  const choosing = useLegs((s) => s.prompt.kind === 'offTo' && s.prompt.choosing);
  const guiding = useLegs((s) => !!s.currentId);
  const { stops, progress } = useLegView();
  useEffect(() => { if (open && !canChoose) onClose(); }, [open, canChoose, onClose]);
  return (
    <Sheet open={open && canChoose} title={choosing ? 'Another place' : "Day's places"} onClose={onClose}>
      <ListCard>
        {placeRows(stops, progress).map((p) => <Row key={p.id} label={p.name} sub={p.sub} chevron={false} onPress={() => { useLegs.getState().pick(p.id); onClose(); }} />)}
        {guiding ? <Row icon={X} label="Stop guiding" sub="Pick a place here to start again" chevron={false} onPress={() => { useLegs.getState().stopLeg(); onClose(); }} /> : null}
      </ListCard>
    </Sheet>
  );
}
