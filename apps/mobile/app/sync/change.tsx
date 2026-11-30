// A new passphrase or a new recovery code for the same cloud copy. Nothing in the copy is encrypted again.

import { useState } from 'react';
import { RecoveryCode } from '@/features/sync/RecoveryCode';
import { useSyncTask } from '@/features/sync/useSyncTask';
import { MIN_PASSPHRASE_LENGTH } from '@/lib/backup/format';
import { changeSyncPassphrase, prepareNewCode } from '@/lib/sync/setup';
import { isPassphraseLongEnough } from '@/lib/syncCrypto';
import { useAuth } from '@/store/auth';
import { Button } from '@/ui/Button';
import { BackHeader, PageTitle, SectionTitle } from '@/ui/Header';
import { Stack } from '@/ui/layout';
import { PassphraseField, passphraseHint } from '@/ui/PassphraseField';
import { Screen } from '@/ui/Screen';
import { Text } from '@/ui/Text';

export default function SyncChangeKey() {
  const token = useAuth((s) => s.token);
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [changed, setChanged] = useState(false);
  const [made, setMade] = useState(false);
  const passphrase = useSyncTask();
  const code = useSyncTask();
  const busy = passphrase.busy || code.busy;

  const change = () => {
    setChanged(false);
    if (!token) return passphrase.setError('Sign in first.');
    if (!isPassphraseLongEnough(pass)) return passphrase.setError(`Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`);
    if (pass !== again) return passphrase.setError('The two passphrases are not the same.');
    void passphrase.run((onProgress) => changeSyncPassphrase(token, pass, onProgress), () => { setPass(''); setAgain(''); setChanged(true); });
  };

  if (made) {
    return (
      <Screen>
        <BackHeader title="Sync" />
        <RecoveryCode />
      </Screen>
    );
  }
  return (
    <Screen>
      <BackHeader title="Sync" />
      <PageTitle sub="Your cloud copy and your other phones carry on as they are.">Passphrase and code</PageTitle>
      <Stack gap={3}>
        <SectionTitle first>New passphrase</SectionTitle>
        <PassphraseField label="New passphrase" value={pass} onChange={setPass} hint={passphraseHint} />
        <PassphraseField label="New passphrase again" value={again} onChange={setAgain} />
        {passphrase.error ? <Text variant="label" tone="stop">{passphrase.error}</Text> : null}
        {changed ? <Text variant="label" tone="good">Passphrase changed.</Text> : null}
        <Button label={passphrase.busy ? `Changing… ${passphrase.percent}%` : 'Change passphrase'} disabled={busy} onPress={change} />
        <SectionTitle>New recovery code</SectionTitle>
        <Text variant="label" tone="muted">Use this if you lost your code or someone saw it. The old one stops working once you save the new one.</Text>
        {code.error ? <Text variant="label" tone="stop">{code.error}</Text> : null}
        <Button variant="soft" label={code.busy ? 'Making a code…' : 'Make a new recovery code'} disabled={busy || !token} onPress={() => { if (token) void code.run(() => prepareNewCode(token), () => setMade(true)); }} />
      </Stack>
    </Screen>
  );
}
