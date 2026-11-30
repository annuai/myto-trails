import { useState } from 'react';
import { FileUp, Route as RouteIcon, X } from 'lucide-react-native';
import { pickGpxStop } from '@/features/trip/pickGpx';
import { chooseTrack, stopFollowing } from '@/features/trip/startTrip';
import { ListCard, Row } from '@/ui/ListCard';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';

/** The ride page's Route row: a trail, a GPX file for this ride only, or stop following one. Render it in the screen's `overlay`. */
export function RouteSheet({ open, onClose, onTrails, following }: { open: boolean; onClose: () => void; onTrails: () => void; /** A route is chosen or being followed, so it can be dropped. */ following: boolean }) {
  const [problem, setProblem] = useState<string>();
  const close = () => { setProblem(undefined); onClose(); };
  const importGpx = async () => {
    setProblem(undefined);
    try {
      const track = await pickGpxStop();
      if (!track) return;
      chooseTrack(track);
      close();
    } catch (e) { setProblem(e instanceof Error ? e.message : 'That file could not be read.'); }
  };
  return (
    <Sheet open={open} title="Route" onClose={close}>
      <ListCard>
        <Row icon={RouteIcon} label="Choose a trail" onPress={() => { close(); onTrails(); }} />
        <Row icon={FileUp} label="Import a GPX file" sub="For this ride only. It is not saved." onPress={() => void importGpx()} />
        {following ? <Row icon={X} label="Stop following" onPress={() => { stopFollowing(); close(); }} chevron={false} /> : null}
      </ListCard>
      {problem ? <Text variant="label" tone="stop">{problem}</Text> : null}
    </Sheet>
  );
}
