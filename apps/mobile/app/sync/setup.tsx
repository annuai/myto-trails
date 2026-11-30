// Chooses the passphrase for a new cloud copy (also how a rider on the old sync updates it). Nothing is sent from this screen.

import { useState } from 'react';
import { RecoveryCode } from '@/features/sync/RecoveryCode';
import { useSyncTask } from '@/features/sync/useSyncTask';
import { MIN_PASSPHRASE_LENGTH } from '@/lib/backup/format';
import { prepareNewCopy } from '@/lib/sync/setup';
import { isPassphraseLongEnough } from '@/lib/syncCrypto';
import { useAuth } from '@/store/auth';
import { Banner } from '@/ui/Banner';
import { Button } from '@/ui/Button';
import { BackHeader, PageTitle } from '@/ui/Header';
import { Stack } from '@/ui/layout';
import { PassphraseField, passphraseHint } from '@/ui/PassphraseField';
import { Screen } from '@/ui/Screen';
import { Text } from '@/ui/Text';

export default function SyncSetup() {
  const token = useAuth((s) => s.token);
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [made, setMade] = useState(false);
  const { busy, percent, error, setError, run } = useSyncTask();

  const go = () => {
    if (!token) return setError('Sign in first.');
    if (!isPassphraseLongEnough(pass)) return setError(`Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`);
    if (pass !== again) return setError('The two passphrases are not the same.');
    void run((onProgress) => prepareNewCopy(token, pass, onProgress), () => setMade(true));
  };

  // The same screen goes on to the code, so Back does not return to a form that would make a second key.
  if (made) {
    return (
      <Screen>
        <BackHeader title="Sync" />
        <RecoveryCode />
      </Screen>
    );
  }
  return (
    <Screen footer={<Button label={busy ? `Making your key… ${percent}%` : 'Continue'} disabled={busy} onPress={go} />}>
      <BackHeader title="Sync" />
      <PageTitle sub="It locks your cloud copy. You will need it on your other phones.">Choose a passphrase</PageTitle>
      <Stack gap={5}>
        <Banner eyebrow="We cannot reset it" title="Lose both the passphrase and the recovery code and the cloud copy cannot be opened, not even by us." />
        <PassphraseField value={pass} onChange={setPass} hint={passphraseHint} />
        <PassphraseField label="Passphrase again" value={again} onChange={setAgain} />
        {error ? <Text variant="label" tone="stop">{error}</Text> : null}
      </Stack>
    </Screen>
  );
}
