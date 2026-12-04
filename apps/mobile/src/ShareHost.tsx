import { useEffect, useState } from 'react';
import { useShareIntent } from 'expo-share-intent';
import { resolveSharedPlace } from '@/lib/sharedPlace';
import { shareText } from '@/lib/shareText';
import { searchPlaces } from '@/lib/placeSearch';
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
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!hasShareIntent) return;
    const text = shareText(shareIntent);
    // Cleared at once: an unread share must not run again when the app comes back to the front.
    resetShareIntent();
    let live = true;
    void (async () => {
      try {
        const r = text ? await resolveSharedPlace(text) : undefined;
        if (!live) return;
        if (r && 'point' in r) { useNavigateChoice.getState().ask(r.point, r.name); return; }
        const top = r ? (await searchPlaces(r.search, { scope: 'everywhere' })).places[0] : undefined;
        if (!live) return;
        if (top) useNavigateChoice.getState().ask(top.point, top.name); else setFailed(true);
      } catch { if (live) setFailed(true); }
    })();
    return () => { live = false; };
  }, [hasShareIntent, shareIntent, resetShareIntent]);
  return (
    <Sheet open={failed} title="Could not find that place" onClose={() => setFailed(false)}>
      <Text variant="label" tone="muted">Myto could not read a spot from what was shared. Check the signal and share it again, or paste the coordinates in a place search.</Text>
      <Button variant="soft" label="OK" onPress={() => setFailed(false)} />
    </Sheet>
  );
}
