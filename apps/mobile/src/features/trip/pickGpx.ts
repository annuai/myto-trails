import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { gpxStop } from '@/lib/gpxStop';
import { uid } from '@/lib/id';
import type { TripStop } from '@/lib/tripStops';

/** Asks for a GPX file and makes it a place at its start. Undefined when the rider backs out; throws in plain words on a file with no route. */
export async function pickGpxStop(): Promise<TripStop | undefined> {
  const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (picked.canceled) return undefined;
  const a = picked.assets[0]!;
  const xml = Platform.OS === 'web' ? await a.file!.text() : await new File(a.uri).text();
  return gpxStop(xml, a.name, uid());
}
