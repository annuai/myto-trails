import { useState } from 'react';
import { useRouter } from 'expo-router';
import { MediaSync } from '@/features/sync/MediaSync';
import { SyncProblems, SyncStatus } from '@/features/sync/SyncStatus';
import { useSyncStatus } from '@/features/sync/useSyncStatus';
import { useSyncTask } from '@/features/sync/useSyncTask';
import { deleteCloudCopy, discardPending, turnOffSync, turnOnSync } from '@/lib/sync/setup';
import { syncNow } from '@/lib/sync/syncNow';
import { startSignIn } from '@/lib/signIn';
import { useMediaQueue } from '@/store/mediaQueue';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { BackHeader, PageTitle, SectionTitle } from '@/ui/Header';
import { Stack } from '@/ui/layout';
import { ListCard, Row } from '@/ui/ListCard';
import { Screen } from '@/ui/Screen';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';

/** The two ways of throwing the cloud copy away: both are confirmed first. `fresh` goes on to set up a new one. */
type Confirm = 'delete' | 'fresh';

/** Sync across phones: off until the rider sets it up, encrypted on the phone before anything leaves it. */
export default function SyncScreen() {
  const router = useRouter();
  const { token, sync, view, pending, error, setError, reload } = useSyncStatus();
  const task = useSyncTask();
  const [confirm, setConfirm] = useState<Confirm>();

  const act = (work: () => Promise<unknown>, then?: () => void) => {
    setError(undefined);
    void task.run(work, () => { then?.(); void reload(); });
  };
  const setUp = () => router.push('/sync/setup');
  const throwAway = () => {
    const fresh = confirm === 'fresh';
    setConfirm(undefined);
    act(deleteCloudCopy, fresh ? setUp : undefined);
  };

  const turnOff = <Button variant="soft" label="Turn off sync on this phone" disabled={task.busy} onPress={() => act(turnOffSync)} />;
  const deleteCopy = <Button variant="danger" label="Delete my cloud copy" disabled={task.busy} onPress={() => setConfirm('delete')} />;
  // Asked for by hand: files that were waiting after a failure or a full cloud are tried again.
  const syncButton = <Button variant="soft" label={task.busy ? 'Working…' : 'Sync now'} disabled={task.busy} onPress={() => { useMediaQueue.getState().retry(); act(syncNow); }} />;
  const kept = <Text variant="label" tone="muted">Your phones keep their own data either way.</Text>;

  return (
    <Screen overlay={
      <Sheet open={!!confirm} title={confirm === 'fresh' ? 'Start a new cloud copy?' : 'Delete your cloud copy?'} onClose={() => setConfirm(undefined)}>
        <Text variant="body" tone="muted">
          {confirm === 'fresh'
            ? 'Use this only if you have lost both your passphrase and your recovery code. The old cloud copy is deleted for good, with anything that is only in it. What is on your phones stays, and your other phones must unlock the new copy.'
            : 'It is deleted from our servers for good. Your phones keep their own data, and stop syncing.'}
        </Text>
        <Button variant="danger" label={confirm === 'fresh' ? 'Delete it and start new' : 'Delete cloud copy'} onPress={throwAway} />
        <Button variant="soft" label="Keep it" onPress={() => setConfirm(undefined)} />
      </Sheet>
    }>
      <BackHeader title="You" />
      <PageTitle sub="The same things on every phone you sign in on, and safe if you lose one.">Sync</PageTitle>

      {/* One column with a gap, so a note never touches the card or button next to it. */}
      <Stack gap={3}>
        {view === 'signed-out' ? (
          <>
            <Text variant="label" tone="muted">Sign in to sync. Your account is how Myto Moto knows which phones are yours.</Text>
            <Button label="Sign in" onPress={() => void startSignIn('/sync')} />
          </>
        ) : null}

        {view === 'loading' ? <Text variant="label" tone="muted">Checking your cloud copy…</Text> : null}

        {view === 'unknown' ? (
          <>
            <Button label="Try again" onPress={() => { setError(undefined); void reload(); }} />
            {sync.enabled ? turnOff : null}
          </>
        ) : null}

        {view === 'finish-setup' ? (
          <>
            <Card><Text variant="label">{pending?.kind === 'code' ? 'Your new recovery code is not saved yet. Your old one still works.' : 'Sync is almost set up. Save your recovery code to finish. Nothing has been sent yet.'}</Text></Card>
            <Button label="Show recovery code" onPress={() => router.push('/sync/recovery')} />
            <Button variant="soft" label="Cancel this setup" disabled={task.busy} onPress={() => act(discardPending)} />
          </>
        ) : null}

        {view === 'no-copy' ? (
          <>
            <SyncProblems />
            <Card>
              <Stack gap={3}>
                <Text variant="label">Only you can read it</Text>
                <Text variant="label" tone="muted">Everything is encrypted on this phone with a passphrase you choose. We cannot read it.</Text>
                <Text variant="label">What syncs</Text>
                <Text variant="label" tone="muted">Rides, trips, to-dos, journal notes, your bike, document and emergency details, and settings.</Text>
                <Text variant="label">What stays on this phone</Text>
                <Text variant="label" tone="muted">Backups. Photos, voice notes and document photos too, unless you switch them on after setting up.</Text>
              </Stack>
            </Card>
            <Button label="Set up sync" disabled={task.busy} onPress={setUp} />
          </>
        ) : null}

        {view === 'update-old' && token ? (
          <>
            <Card>
              <Stack gap={3}>
                <Text variant="bodyMedium">Update your sync</Text>
                <Text variant="label" tone="muted">Your synced rides, trips and to-dos are not encrypted yet. Choose a passphrase so only you can read them. Sync keeps working until you do.</Text>
                <Text variant="label" tone="muted">Your other phones will then ask for that passphrase.</Text>
              </Stack>
            </Card>
            <Button label="Update your sync" disabled={task.busy} onPress={setUp} />
            <SyncStatus token={token} old />
            <SyncProblems />
            {syncButton}
            <SectionTitle>Turn off</SectionTitle>
            {turnOff}
            {deleteCopy}
            {kept}
          </>
        ) : null}

        {view === 'locked' ? (
          <>
            <Card><Text variant="label">Your cloud copy is locked on this phone. Unlock it with your passphrase or recovery code.</Text></Card>
            <SyncProblems />
            <Button label="Unlock" disabled={task.busy} onPress={() => router.push('/sync/unlock')} />
            {sync.enabled ? turnOff : null}
            <SectionTitle>Lost both?</SectionTitle>
            <Button variant="danger" label="Start a new cloud copy" disabled={task.busy} onPress={() => setConfirm('fresh')} />
          </>
        ) : null}

        {view === 'off' ? (
          <>
            <Text variant="label" tone="muted">Sync is off on this phone. Your cloud copy is still there.</Text>
            <SyncProblems />
            <Button label="Turn on sync" disabled={task.busy} onPress={() => act(turnOnSync)} />
            <SectionTitle>Delete</SectionTitle>
            {deleteCopy}
            {kept}
          </>
        ) : null}

        {view === 'on' && token ? (
          <>
            <SyncStatus token={token} />
            <SyncProblems />
            {pending?.kind === 'code' ? <Text variant="label" tone="muted">Your new recovery code is not active yet. Keep the old one until it is.</Text> : null}
            {syncButton}
            <SectionTitle>Your key</SectionTitle>
            <ListCard>
              <Row label="Passphrase and recovery code" sub="Change either one" onPress={() => router.push('/sync/change')} />
            </ListCard>
            <MediaSync token={token} />
            <SectionTitle>Turn off</SectionTitle>
            {turnOff}
            {deleteCopy}
            {kept}
          </>
        ) : null}

        {task.error ?? error ? <Text variant="label" tone="stop">{task.error ?? error}</Text> : null}
      </Stack>
    </Screen>
  );
}
