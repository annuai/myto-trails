// Shows the recovery code and asks for its last group back. Until that, nothing is uploaded and the code stays here to come back to.

import { useCallback, useState } from 'react';
import { Share } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Share2 } from 'lucide-react-native';
import { confirmRecoveryCode, discardPending } from '@/lib/sync/setup';
import { useAuth } from '@/store/auth';
import { readPending, type PendingSetup } from '@/store/syncKey';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Field } from '@/ui/Field';
import { PageTitle } from '@/ui/Header';
import { Stack } from '@/ui/layout';
import { Text } from '@/ui/Text';
import { useSyncTask } from './useSyncTask';

/** The body of a screen, for the code that is waiting. Leaves to the sync screen once it is saved or cancelled. */
export function RecoveryCode() {
  const router = useRouter();
  const token = useAuth((s) => s.token);
  /** Undefined while it is being read. */
  const [pending, setPending] = useState<PendingSetup | null>();
  const [typed, setTyped] = useState('');
  const { busy, error, run } = useSyncTask();
  useFocusEffect(useCallback(() => { void readPending().then(setPending); }, [token])); // eslint-disable-line react-hooks/exhaustive-deps -- read again for another sign-in
  const leave = () => (router.canGoBack() ? router.back() : router.navigate('/sync'));

  if (pending === undefined) return null;
  if (!pending) {
    return (
      <Stack gap={3}>
        <Text variant="label" tone="muted">There is no recovery code waiting to be saved.</Text>
        <Button variant="soft" label="Back to sync" onPress={leave} />
      </Stack>
    );
  }
  return (
    <>
      <PageTitle sub="If you forget your passphrase, this is the only other way in. Keep it somewhere that is not this phone.">Save your recovery code</PageTitle>
      <Stack gap={5}>
        <Card><Text variant="data" selectable>{pending.recoveryCode}</Text></Card>
        {/* The share sheet is also how it is copied; the text above can be selected too. */}
        <Button variant="soft" icon={Share2} label="Copy or share the code" onPress={() => void Share.share({ message: pending.recoveryCode }).catch(() => undefined)} />
        <Field label="Type the last 4 characters" value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} autoComplete="off" />
        {error ? <Text variant="label" tone="stop">{error}</Text> : null}
        <Button label={busy ? 'Saving…' : pending.kind === 'new' ? 'I saved it, turn on sync' : 'I saved it, use this code'} disabled={busy || !token || !typed} onPress={() => { if (token) void run(() => confirmRecoveryCode(token, typed), leave); }} />
        {pending.confirmed ? null : <Button variant="soft" label="Cancel" disabled={busy} onPress={() => void run(discardPending, leave)} />}
      </Stack>
    </>
  );
}
