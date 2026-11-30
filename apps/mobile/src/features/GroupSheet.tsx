import { useState } from 'react';
import { useGroupSession } from '@/features/group/useGroupSession';
import { View } from 'react-native';
import { usePathname } from 'expo-router';
import { startSignIn } from '@/lib/signIn';
import { LogOut, MapPin, Share2 } from 'lucide-react-native';
import { ListCard, Row } from '@/ui/ListCard';
import type { LatLng } from '@/lib/geo';
import { distanceToLeaderM, riderTiles, STATUS_LABEL, type GroupStatus, type RiderTile } from '@/lib/groupCore';
import { SIM_GROUP_ID } from '@/lib/groupSim';
import { codeFromInvite } from '@/lib/inviteLink';
import { LeadConfirm, LeadPicker } from '@/features/group/PassTheLead';
import { RiderSheet } from '@/features/group/RiderSheet';
import { useLeadActions } from '@/features/group/useLeadActions';
import { RiderTiles } from '@/features/group/RiderTiles';
import { DestinationSheet } from '@/features/group/DestinationSheet';
import { useCanNavigate } from '@/features/group/useCanNavigate';
import { useTypingUnlock } from '@/lib/useCanType';
import { Button } from '@/ui/Button';
import { ChoiceChip } from '@/ui/Chip';
import { Field } from '@/ui/Field';
import { shortDistanceM, withUnit } from '@/lib/units';
import { Sheet } from '@/ui/Sheet';
import { RideFullNotice } from '@/features/group/UpgradeSheet';
import { Text } from '@/ui/Text';
import { space } from '@/theme/tokens';
import { nowMs } from '@/lib/clock';

const SIGNALS: GroupStatus[] = ['ok', 'wait_up', 'fuel', 'break', 'help'];
/** Long enough to paste a whole invite link into the code field; a link is turned into its code as it lands. */
const MAX_PASTE = 300;
const km = (m: number) => withUnit(shortDistanceM(m));

/**
 * Ride together: one rider starts a group and shares the six-character code, the others join with it. Everyone sees everyone
 * on the map, and a few quick signals ("Wait up", "Fuel stop") replace typing. The leader can drop a regroup pin.
 */
/** `defaultName` pre-fills the name of a new ride, for one made from a trip. */
export function GroupSheet({ open, onClose, position, defaultName, onRider }: { open: boolean; onClose: () => void; position?: LatLng; defaultName?: string; /** Called with a rider's id when their tile is tapped; the page then shows where they are. */ onRider?: (id: string) => void }) {
  // Sign-in starts the email-link round trip and comes back to this screen. (`/auth` is only where that trip ends.)
  const here = usePathname();
  const [signInProblem, setSignInProblem] = useState<string>();
  const session = useGroupSession(defaultName);
  const { token, group, live, leader, name, setName, code, setCode, typedCode, busy, problem, start, join, invite, signal, leave, pin } = session;
  const [pickedId, setPickedId] = useState<string>();
  const [destOpen, setDestOpen] = useState(false);
  /** A leader leaving: choosing who gets the lead, then confirming, in this same sheet. */
  const [exit, setExit] = useState<'pick' | 'confirm' | undefined>();
  const [heir, setHeir] = useState<RiderTile>();
  const [passing, setPassing] = useState(false);
  const lead = useLeadActions();
  const canNavigate = useCanNavigate();
  const canSearch = useTypingUnlock(open && destOpen);

  const me = live.me;
  const now = nowMs();
  const toLeader = me ? distanceToLeaderM(live.riders, me) : null;
  const tiles = riderTiles(live.riders, me, position, now);
  /** Without a screen of its own to open a rider on, the card opens from here. */
  const picked = tiles.find((t) => t.id === pickedId);

  return (
    <>
    <Sheet open={open} title={exit === 'confirm' && heir ? `Pass the lead to ${heir.name}?` : exit === 'pick' ? 'Pass the lead' : group ? group.name : 'Group ride'} onClose={() => { setExit(undefined); onClose(); }}>
      {exit === 'pick' ? (
        <>
          <Text variant="label" tone="muted">You lead this group, so you pass the lead to a rider before you leave. Choose who.</Text>
          <LeadPicker tiles={tiles} successorId={live.successor} onPick={(t) => { setHeir(t); setExit('confirm'); }} />
          <Button variant="soft" label="Cancel" onPress={() => setExit(undefined)} />
        </>
      ) : exit === 'confirm' && heir ? (
        <LeadConfirm name={heir.name} leaving moving={!canNavigate} busy={passing} onBack={() => setExit('pick')} onConfirm={() => { setPassing(true); void lead.passAndLeave(heir.id).then((ok) => { setPassing(false); if (ok) { setExit(undefined); onClose(); } }); }} />
      ) : (<>
      {!token && group?.id !== SIM_GROUP_ID ? (
        <>
          <Text variant="label" tone="muted">Sign in to ride with a group. Your position is shared with the group only while the ride is on.</Text>
          <Button label="Sign in" onPress={() => { setSignInProblem(undefined); startSignIn(here).catch((e: Error) => setSignInProblem(e.message)); }} />
          {signInProblem ? <Text variant="label" tone="stop">{signInProblem}</Text> : null}
        </>
      ) : !group ? (
        <>
          <Field label="Name your ride" value={name} onChangeText={setName} placeholder="Sunday to Nandi Hills" maxLength={60} />
          <Button label="Start a group ride" disabled={busy} onPress={() => void start()} />
          <Field label="Or join with a code or invite link" value={code} onChangeText={(t) => setCode(codeFromInvite(t) ?? t.toUpperCase())} placeholder="ABC234" autoCapitalize="characters" autoCorrect={false} maxLength={MAX_PASTE} />
          <Button variant="soft" label="Join" disabled={busy || !typedCode} onPress={() => void join()} />
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text variant="dataLarge">{group.code}</Text>
            <Button variant="soft" icon={Share2} label="Invite" onPress={() => void invite()} />
          </View>
          {leader && live.capacity && live.capacity.used >= live.capacity.limit ? <RideFullNotice capacity={live.capacity} /> : null}
          {toLeader !== null ? <Text variant="label" tone="muted">{km(toLeader)} from the leader</Text> : null}
          <Text variant="labelMedium">Tell the group</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {SIGNALS.map((s) => <ChoiceChip key={s} label={STATUS_LABEL[s]} selected={live.myStatus === s} onPress={() => signal(s)} />)}
          </View>
          {live.riders.length ? <RiderTiles tiles={tiles} canNavigate={canNavigate} onSelect={(t) => { if (onRider) onRider(t.id); else { setPickedId(t.id); onClose(); } }} /> : null}
          {leader ? (
            <>
              <ListCard><Row icon={MapPin} label="Destination" value={live.regroup ? live.regroup.note ?? 'A spot on the map' : 'Not set'} onPress={() => setDestOpen(true)} /></ListCard>
            </>
          ) : live.regroup ? <Text variant="label" tone="muted">{`Group destination: ${live.regroup.note ?? 'a spot on the map'}. Everyone sees the road to it.`}</Text> : null}
          {leader && tiles.some((t) => !t.isMe) ? <Button icon={LogOut} label="Pass the lead and leave" disabled={busy} onPress={() => setExit('pick')} /> : null}
          <Button variant="danger" icon={LogOut} label={leader ? 'End the group ride for everyone' : 'Leave the group'} disabled={busy} onPress={() => void leave(onClose)} />
          {live.error ? <Text variant="label" tone="caution">{live.error}</Text> : null}
        </>
      )}
      {problem ? <Text variant="label" tone="stop">{problem}</Text> : null}
      </>)}
    </Sheet>
    <DestinationSheet open={open && destOpen} canType={canSearch} onClose={() => setDestOpen(false)} near={position} current={live.regroup ?? undefined} onSet={async (p, name) => { await pin(p, name); }} onClear={() => void pin(null)} title="Group destination" />
    {picked && !onRider ? <RiderSheet tile={picked} me={position} canNavigate={canNavigate} onClose={() => setPickedId(undefined)} /> : null}
    </>
  );
}
