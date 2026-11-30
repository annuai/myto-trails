import { AppState } from 'react-native';

/** The live screen is what the rider sees: its route is on top and the app is in front (a locked phone shows nothing). */
export function liveShowingNow(path: string, app: string | null | undefined = AppState.currentState): boolean {
  return path === '/ride/live' && app === 'active';
}
