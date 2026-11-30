import { useRouter } from 'expo-router';
import { BookOpen, Plus } from 'lucide-react-native';
import { groupByRide, summarise } from '@/lib/journalEntries';
import { journalDate, journalTitle } from '@/lib/journalTitle';
import { useJournal } from '@/store/journal';
import { useRides } from '@/store/rides';
import { EmptyState } from '@/ui/EmptyState';
import { Button } from '@/ui/Button';
import { BackHeader, PageTitle } from '@/ui/Header';
import { IconButton } from '@/ui/IconButton';
import { ListCard, Row } from '@/ui/ListCard';
import { Screen } from '@/ui/Screen';

/** Every journal, most recently written first. A journal can belong to a ride or stand on its own. */
export default function Journals() {
  const router = useRouter();
  const entries = useJournal((s) => s.entries);
  const rides = useRides((s) => s.rides);
  const titles = useJournal((s) => s.titles);
  const start = () => router.push(`/journal/${Date.now()}`);
  const groups = groupByRide(entries);
  return (
    <Screen footer={<Button icon={Plus} label="Start a journal" onPress={start} />}>
      <BackHeader title="You" right={<IconButton icon={Plus} label="Start a journal" onPress={start} />} />
      <PageTitle sub="Notes, voice and photos, on a ride or on their own. Kept on this phone, and synced only if you turn that on.">Journal</PageTitle>
      {groups.length ? (
        <ListCard>
          {groups.map((g) => (
            <Row key={g.rideKey} icon={BookOpen} label={journalTitle(g.rideKey, rides, titles)} sub={`${journalDate(g.rideKey)} · ${summarise(g.entries)}`} onPress={() => router.push(`/journal/${g.rideKey}`)} />
          ))}
        </ListCard>
      ) : <EmptyState icon={BookOpen} title="Start your ride journal" body="Keep notes, voice memos and photos from the road. You can add them while you ride too." />}
    </Screen>
  );
}
