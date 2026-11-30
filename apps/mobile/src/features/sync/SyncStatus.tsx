// How sync is going: when it last ran, what waits, how full the cloud copy is and anything that needs the rider.

import { useEffect, useState } from 'react';
import { SYNC_LIMITS, specOf, type SyncV2Usage } from '@moto-trails/domain';
import { getSyncUsage, type SyncUsage } from '@/api/sync';
import { getSyncV2Usage } from '@/api/syncV2';
import { syncProblems } from '@/lib/sync/syncView';
import { useSync, waitingCount } from '@/store/sync';
import { SectionTitle } from '@/ui/Header';
import { ListCard, Row } from '@/ui/ListCard';
import { Text } from '@/ui/Text';

const MB = 1024 * 1024;
const mb = (bytes: number) => (bytes / MB).toFixed(1);

function ago(at: number | null, now = Date.now()): string {
  if (!at) return 'Not yet';
  const m = Math.round((now - at) / 60_000);
  return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
}

/** Everything the rider should know about, one line each. */
export function SyncProblems() {
  const sync = useSync();
  return <>{syncProblems(sync).map((p) => <Text key={p.text} variant="label" tone={p.tone}>{p.text}</Text>)}</>;
}

/** `old`: the rider is still on the plaintext sync of earlier versions, which counts its own usage. */
export function SyncStatus({ token, old }: { token: string; old?: boolean }) {
  const sync = useSync();
  const [usage, setUsage] = useState<SyncV2Usage>();
  const [oldUsage, setOldUsage] = useState<SyncUsage>();
  useEffect(() => {
    // The counts are extra: without them the rest of the status still shows.
    if (old) void getSyncUsage(token).then(setOldUsage).catch(() => undefined);
    else void getSyncV2Usage(token).then(setUsage).catch(() => undefined);
  }, [token, old, sync.lastSyncedAt]);

  return (
    <>
      <SectionTitle first>Status</SectionTitle>
      <ListCard>
        <Row label="Last synced" value={ago(sync.lastSyncedAt)} chevron={false} />
        <Row label="Waiting to sync" value={String(waitingCount(sync))} chevron={false} />
        {old && oldUsage ? <Row label="Rides in the cloud" value={`${oldUsage.rides} of ${oldUsage.maxRides}`} sub={`${mb(oldUsage.trackBytes)} of ${SYNC_LIMITS.maxTrackTotalBytes / MB} MB of routes`} chevron={false} /> : null}
        {!old && usage ? <Row label="Rides in the cloud" value={`${usage.counts.ride ?? 0} of ${specOf('ride').quota}`} sub={`${mb(usage.bytes.track)} of ${usage.maxBytes.track / MB} MB of routes`} chevron={false} /> : null}
        {!old && usage ? <Row label="Trips in the cloud" value={`${usage.counts.trip ?? 0} of ${specOf('trip').quota}`} chevron={false} /> : null}
        {!old && usage ? <Row label="To-dos in the cloud" value={`${usage.counts.todo ?? 0} of ${specOf('todo').quota}`} chevron={false} /> : null}
      </ListCard>
    </>
  );
}
