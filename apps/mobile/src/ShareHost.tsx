import { useEffect, useState } from 'react';
import { useShareIntent } from 'expo-share-intent';
import { openSharedPlace } from '@/lib/openSharedPlace';
import { shareText } from '@/lib/shareText';
import { useNavigateChoice } from '@/store/navigateChoice';
import { Button } from '@/ui/Button';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';

/**
 * Receives a place shared to Myto from Google Maps (Share, then Myto Moto): follows the link, finds the spot and opens the "how to get there" sheet on it.
 * A share that holds a name but no coordinates is looked up in our own place search (never Google's place data); one that is not a place says so.
 * Mounted once at the root, because a cold start from a share must be read wherever the app opens.
 */
export function ShareHost() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent();
  /** Set when a share came to nothing; `searched` is what our place search looked for when the link itself was read. */
  const [failed, setFailed] = useState<{ searched?: string }>();
  useEffect(() => {
    if (!hasShareIntent) return;
    const text = shareText(shareIntent);
    // Cleared at once: an unread share must not run again when the app comes back to the front. Clearing re-runs this effect, so the work is
    // not cancelled with it (that dropped every share); openSharedPlace lets only the newest share answer.
    resetShareIntent();
    void openSharedPlace(text, { ask: useNavigateChoice.getState().ask }).then((r) => { if (r.result === 'failed') setFailed({ searched: r.searched }); });
  }, [hasShareIntent, shareIntent, resetShareIntent]);
  return (
    <Sheet open={!!failed} title="Could not find that place" onClose={() => setFailed(undefined)}>
      <Text variant="label" tone="muted">{failed?.searched
        ? `Searched for “${failed.searched}” and its area, and found no place.`
        : 'Myto could not read a place from that link. Check the signal and share it again.'}</Text>
      <Text variant="label" tone="muted">For the exact spot: in Google Maps, press and hold on the map to drop a pin there, then share the pin. Its link carries the coordinates.</Text>
      <Button variant="soft" label="OK" onPress={() => setFailed(undefined)} />
    </Sheet>
  );
}
