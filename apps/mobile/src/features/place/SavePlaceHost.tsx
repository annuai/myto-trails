import { useEffect, useState } from 'react';
import { Star } from 'lucide-react-native';
import { MAX_SAVED, useSavePlaceAsk, useSavedDestinations } from '@/store/savedDestinations';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { Sheet } from '@/ui/Sheet';
import { Text } from '@/ui/Text';

/** Names a raw spot gets that are not names: the rider is asked to type one instead of keeping it. */
const NOT_A_NAME = /^(pasted spot|place from google maps|navigate to coordinates)$/i;

/**
 * The sheet that names a place to save it, or renames or removes a saved one. Mounted once at the root, because it opens over the
 * destination sheet and the Google Maps share sheet alike, and a sheet drawn inside another sheet's scroll would be cut off.
 */
export function SavePlaceHost() {
  const ask = useSavePlaceAsk((s) => s.ask);
  const close = useSavePlaceAsk((s) => s.close);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new question starts from its own name, not what was typed for the last one
    setName(ask && !NOT_A_NAME.test(ask.name) ? ask.name : ''); setProblem(undefined);
  }, [ask]);
  const editing = !!ask?.id;
  const save = () => {
    if (!ask) return;
    if (!name.trim()) { setProblem('Give it a name.'); return; }
    if (!useSavedDestinations.getState().save({ ...ask, name })) { setProblem(`You can keep ${MAX_SAVED} saved places. Remove one first.`); return; }
    close();
  };
  return (
    <Sheet open={!!ask} title={editing ? 'Saved place' : 'Save place'} onClose={close}>
      <Field label="Name" value={name} onChangeText={(t) => { setName(t); setProblem(undefined); }} placeholder="Like Ravi's farmhouse" autoFocus returnKeyType="done" onSubmitEditing={save} />
      <Text variant="label" tone={problem ? 'stop' : 'muted'}>{problem ?? (ask ? [ask.detail, `${ask.lat.toFixed(5)}, ${ask.lng.toFixed(5)}`].filter(Boolean).join(' · ') : '')}</Text>
      <Text variant="label" tone="muted">Saved places show first when you search, on all your phones that sync.</Text>
      <Button icon={Star} label={editing ? 'Save name' : 'Save'} onPress={save} />
      {editing ? <Button variant="soft" label="Remove from saved" onPress={() => { useSavedDestinations.getState().remove(ask.id!); close(); }} /> : null}
    </Sheet>
  );
}
