import { useState } from 'react';
import { View } from 'react-native';
import { Smartphone } from 'lucide-react-native';
import { sendHandoff, type HandoffKind } from '@/api/handoff';
import { deviceLabel } from '@/lib/deviceLabel';
import { sentWords } from '@/lib/handoff';
import { buzz } from '@/lib/haptics';
import { useAuth } from '@/store/auth';
import { useOtherPhones } from '@/store/otherPhones';
import { useSync } from '@/store/sync';
import { space } from '@/theme/tokens';
import { Button } from '@/ui/Button';
import { Text } from '@/ui/Text';

/**
 * Sends a place to the rider's other phones, which open the ride page on it. Needs the account sign-in (that is what ties the phones together) and at least one other phone seen on it, so it is not shown otherwise. Says what happened in a line under the button.
 */
export function SendToPhoneButton({ place, kind }: { place: { lat: number; lng: number; name: string }; kind: HandoffKind }) {
  const token = useAuth((s) => s.token);
  const others = useOtherPhones((s) => s.count);
  const [state, setState] = useState<{ busy?: boolean; words?: string; failed?: boolean }>({});
  // Only when another phone is signed in to this account: with none, there is nothing to send to.
  if (!token || others < 1) return null;
  const send = async () => {
    if (state.busy) return;
    setState({ busy: true });
    try {
      const { sent } = await sendHandoff(token, { deviceId: useSync.getState().deviceId, label: deviceLabel(), kind, ...place });
      if (sent > 0) buzz.confirm();
      setState({ words: sentWords(sent) });
    } catch {
      setState({ words: 'Could not send. Check the signal and try again.', failed: true });
    }
  };
  return (
    <View style={{ gap: space[2] }}>
      <Button variant="soft" onCard icon={Smartphone} label={state.busy ? 'Sending…' : 'Send to other phone'} disabled={state.busy} onPress={() => void send()} />
      {state.words ? <Text variant="label" tone={state.failed ? 'stop' : 'muted'}>{state.words}</Text> : null}
    </View>
  );
}
