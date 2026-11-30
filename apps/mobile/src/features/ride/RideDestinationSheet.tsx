import type { LatLng } from '@/lib/geo';
import { DestinationSheet } from '@/features/group/DestinationSheet';
import { useGroupSession } from '@/features/group/useGroupSession';
import { useTypingUnlock } from '@/lib/useCanType';
import { useGuideTarget } from '@/store/guideTarget';

/**
 * Set or change the destination from the ride screen. A group's leader sets the group's, which everyone follows; anyone else sets a place
 * for themselves only, and says so. Searching is shut while the bike moves (as for a note); once the sheet has opened for typing it stays open for it.
 */
export function RideDestinationSheet({ open, onClose, near }: { open: boolean; onClose: () => void; near?: LatLng }) {
  const { leader, group, live, pin } = useGroupSession();
  const to = useGuideTarget((s) => s.to);
  const canType = useTypingUnlock(open);
  if (leader) {
    return <DestinationSheet open={open} onClose={onClose} near={near} current={live.regroup ?? undefined} title="Group destination" hint="Everyone in the group follows it." canType={canType} onSet={async (p, name) => { await pin(p, name); }} onClear={() => void pin(null)} />;
  }
  return <DestinationSheet open={open} onClose={onClose} near={near} current={to} title="Your destination" hint={group ? 'Only for you. The leader sets the group’s.' : undefined} canType={canType} onSet={(p, name) => useGuideTarget.getState().set({ ...p, name })} />;
}
