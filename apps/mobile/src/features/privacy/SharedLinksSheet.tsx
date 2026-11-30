import { startSignIn } from '@/lib/signIn';
import { stopSharing } from '@/lib/stopSharing';
import { useAction } from '@/lib/useAction';
import { useAuth } from '@/store/auth';
import { useLegacyLinks } from '@/store/legacySharedLinks';
import { Button } from '@/ui/Button';
import { ListCard, Row } from '@/ui/ListCard';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';

/** The route links the rider shared while the app still made them: tapping one stops it working. */
export function SharedLinksSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const token = useAuth((s) => s.token);
  const links = useLegacyLinks((s) => s.links);
  const { busy, problem, run, clear } = useAction();
  return (
    <Sheet open={open} title="Links you shared" onClose={() => { clear(); onClose(); }}>
      <Text variant="label" tone="muted">{links.length ? 'Anyone with one of these links can see that route. Stopping a link cannot be undone.' : 'No shared links are left.'}</Text>
      {links.length ? (
        <ListCard>
          {links.map((l) => <Row key={l.id} label={l.name} sub={l.url} value={token ? 'Stop sharing' : undefined} chevron={false} onPress={token && !busy ? () => void run(() => stopSharing(token, l.id)) : undefined} />)}
        </ListCard>
      ) : null}
      {!token && links.length ? <Button label="Sign in to stop sharing" onPress={() => void startSignIn().catch(() => undefined)} /> : null}
      {problem ? <Text variant="label" tone="stop">{problem}</Text> : null}
    </Sheet>
  );
}
