import { useState } from 'react';
import { View } from 'react-native';
import { Binoculars, Droplets, Mountain, TreePine, Umbrella, Waves, type LucideIcon } from 'lucide-react-native';
import { RANDOM_WARNING, REACHES, TERRAINS, type Reach, type TerrainId } from '@/lib/getLost/terrains';
import { useRideDraft } from '@/store/rideDraft';
import { ChoiceChip } from '@/ui/Chip';
import { SegmentedTabs } from '@/ui/SegmentedTabs';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';
import { space } from '@/theme/tokens';

const ICONS: Record<TerrainId, LucideIcon> = { hills: Mountain, lakes: Droplets, forest: TreePine, coast: Umbrella, river: Waves, waterfall: Droplets, viewpoint: Binoculars };

/**
 * Get lost: choose a kind of terrain and how far, and a random place of that kind is picked and set as the ride's destination. Choosing a
 * terrain starts the search at once; the sheet closes when a place is set, and stays (with the reason) when none could be found.
 * `ask` is useGetLost's; it returns the problem to show, or nothing when a place was set.
 */
export function GetLostSheet({ open, onClose, ask }: { open: boolean; onClose: () => void; ask: (terrain: TerrainId, reach: Reach) => Promise<string | undefined> }) {
  const [reach, setReach] = useState<Reach>(useRideDraft.getState().lost?.reach ?? 'half');
  const [busy, setBusy] = useState<TerrainId>();
  const [problem, setProblem] = useState<string>();
  const choose = async (terrain: TerrainId) => {
    if (busy) return;
    setBusy(terrain); setProblem(undefined);
    const p = await ask(terrain, reach);
    setBusy(undefined);
    if (p) setProblem(p); else onClose();
  };
  return (
    <Sheet open={open} title="Get lost" onClose={onClose}>
      <Text variant="label" tone="muted">{RANDOM_WARNING}</Text>
      <SegmentedTabs label="How far" value={reach} onChange={setReach} tabs={REACHES.map((r) => ({ key: r.id, label: r.label }))} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {TERRAINS.map((t) => <ChoiceChip key={t.id} icon={ICONS[t.id]} label={busy === t.id ? 'Finding…' : t.label} selected={busy === t.id} onPress={() => void choose(t.id)} />)}
      </View>
      {problem ? <Text variant="label" tone="stop">{problem}</Text> : null}
    </Sheet>
  );
}
