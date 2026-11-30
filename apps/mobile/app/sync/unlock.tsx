// Opens the cloud copy on this phone, with the passphrase or the recovery code.

import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useSyncTask } from '@/features/sync/useSyncTask';
import { unlockSync } from '@/lib/sync/setup';
import { useAuth } from '@/store/auth';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { BackHeader, PageTitle } from '@/ui/Header';
import { Stack } from '@/ui/layout';
import { PassphraseField } from '@/ui/PassphraseField';
import { Screen } from '@/ui/Screen';
import { Text } from '@/ui/Text';

export default function SyncUnlock() {
  const router = useRouter();
  const token = useAuth((s) => s.token);
  const [byCode, setByCode] = useState(false);
  const [secret, setSecret] = useState('');
  const { busy, percent, error, setError, run } = useSyncTask();

  const go = () => {
    if (!token) return setError('Sign in first.');
    void run(
      (onProgress) => unlockSync(token, byCode ? { recoveryCode: secret } : { passphrase: secret }, onProgress),
      () => (router.canGoBack() ? router.back() : router.navigate('/sync')),
    );
  };
  const swap = () => { setByCode((c) => !c); setSecret(''); setError(undefined); };

  return (
    <Screen footer={<Button label={busy ? `Unlocking… ${percent}%` : 'Unlock'} disabled={busy || !secret} onPress={go} />}>
      <BackHeader title="Sync" />
      <PageTitle sub={byCode ? 'The code starts with MYTO.' : 'The one you chose when you set up sync.'}>Unlock sync</PageTitle>
      <Stack gap={5}>
        {byCode
          ? <Field label="Recovery code" value={secret} onChangeText={setSecret} autoCapitalize="characters" autoCorrect={false} autoComplete="off" />
          : <PassphraseField value={secret} onChange={setSecret} />}
        {error ? <Text variant="label" tone="stop">{error}</Text> : null}
        <Button variant="soft" label={byCode ? 'Use my passphrase' : 'Use my recovery code'} disabled={busy} onPress={swap} />
      </Stack>
    </Screen>
  );
}
