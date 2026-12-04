// The web test build has no camera: react-native-vision-camera reaches for native modules as soon as it is imported, which stopped the
// whole web build from loading. On the web the in-app camera is simply never shown (the photo library is still offered where it was).
import type { FilmLook } from '@/lib/filmLook';

export function CameraCapture(_props: { open: boolean; onPhoto: (uri: string, look: FilmLook) => void; onClose: () => void }) {
  return null;
}
