// The ride journal and the fuel settings. Photos and voice notes travel only through the media queue (../media), so a record from
// another phone can arrive without its file, and nothing here ever deletes one (the stores are written directly, not through `remove`).

import type { FuelSetting } from '@/lib/fuelCost';
import type { JournalEntry } from '@/lib/journalEntries';
import { useFuel } from '@/store/fuel';
import { useJournal } from '@/store/journal';
import { removalsOf, useSyncLocal } from '@/store/syncLocal';
import { bindList, type Binding } from '../binding';
import { carried, clean, hydrated, keepMedia, mediaRefs, setCarried } from './shared';

export const journalEntryBinding = bindList({
  collection: 'journal_entry', store: useJournal, removals: removalsOf('journal_entry'),
  rows: (s) => s.entries, write: (entries: JournalEntry[]) => ({ entries }), idOf: (e) => e.id,
  toItem: ({ id, ...data }) => ({ id, data: clean(data) }),
  toRow: (id, data, _at, current) => ({ ...keepMedia(data, current), id }) as unknown as JournalEntry,
  refs: mediaRefs,
});

const titleItem = (key: string, title: string) => ({ id: key, data: { ...carried(`journal_title:${key}`), title } });
export const journalTitleBinding: Binding = {
  collection: 'journal_title',
  ...removalsOf('journal_title'),
  ready: hydrated(useJournal, useSyncLocal),
  list: () => Object.entries(useJournal.getState().titles).map(([k, title]) => titleItem(k, title)),
  get: (id) => { const title = useJournal.getState().titles[Number(id)]; return title === undefined ? undefined : titleItem(id, title); },
  apply(ops) {
    const titles = { ...useJournal.getState().titles };
    for (const op of ops) {
      const { title, ...rest } = op.type === 'put' ? op.data : {};
      if (typeof title === 'string' && Number.isFinite(Number(op.id))) titles[Number(op.id)] = title;
      else delete titles[Number(op.id)];
      setCarried(`journal_title:${op.id}`, rest);
    }
    useJournal.setState({ titles });
  },
};

export const fuelBinding = bindList({
  collection: 'fuel', store: useFuel,
  rows: (s) => s.history, write: (history: FuelSetting[]) => ({ history: [...history].sort((a, b) => a.from.localeCompare(b.from)) }), idOf: (f) => f.from,
  toItem: ({ from, ...data }) => ({ id: from, data: clean(data) }),
  toRow: (from, data) => ({ ...data, from }) as unknown as FuelSetting,
});
