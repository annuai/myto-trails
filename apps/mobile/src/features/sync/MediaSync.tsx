// The "Photos and voice notes" part of the Sync screen: this phone's two switches, the cloud space used and what is waiting.

import { useEffect, useState } from 'react';
import { canSyncMedia, type SyncV2Usage } from '@moto-trails/domain';
import { getSyncV2Usage } from '@/api/syncV2';
import { mediaLines, mediaUsageText } from '@/lib/sync/media/mediaView';
import { syncNow } from '@/lib/sync/syncNow';
import { useMediaQueue } from '@/store/mediaQueue';
import { useSync } from '@/store/sync';
import { Checkbox } from '@/ui/Checkbox';
import { SectionTitle } from '@/ui/Header';
import { ListCard, Row } from '@/ui/ListCard';
import { Text } from '@/ui/Text';

export function MediaSync({ token }: { token: string }) {
  const media = useMediaQueue();
  const lastSyncedAt = useSync((s) => s.lastSyncedAt);
  const [usage, setUsage] = useState<SyncV2Usage>();
  useEffect(() => {
    // Extra: without it the switches still work.
    void getSyncV2Usage(token).then(setUsage).catch(() => undefined);
  }, [token, lastSyncedAt, media.status.sent]);

  if (!canSyncMedia()) return null;
  const toggle = (on: boolean) => { media.setEnabled(on); if (on) void syncNow(); };
  const toggleWifi = (on: boolean) => { media.setWifiOnly(on); void syncNow(); };

  return (
    <>
      <SectionTitle>Photos and voice notes</SectionTitle>
      <ListCard>
        <Row label="Sync photos and voice notes" sub="Journal photos, voice notes and document photos. This phone only." chevron={false}
          right={<Checkbox checked={media.enabled} label="Sync photos and voice notes" onChange={toggle} />} />
        {media.enabled ? (
          <Row label="Only on Wi-Fi" sub="Nothing is sent or fetched on mobile data." chevron={false}
            right={<Checkbox checked={media.wifiOnly} label="Sync photos and voice notes only on Wi-Fi" onChange={toggleWifi} />} />
        ) : null}
        {usage ? <Row label="Cloud space for photos" value={mediaUsageText(usage)} chevron={false} /> : null}
      </ListCard>
      {mediaLines(media).map((l) => <Text key={l.text} variant="label" tone={l.tone}>{l.text}</Text>)}
    </>
  );
}
