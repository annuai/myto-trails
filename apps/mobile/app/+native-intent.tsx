/**
 * A share from another app (Google Maps' Share) opens Myto at `myto://dataUrl=mytoShareKey`, which is not a screen. Without this redirect Expo Router
 * shows "Unmatched route" before `ShareHost` can read the share. The text itself is read by `useShareIntent`, not from this path.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return path.includes('dataUrl=') ? '/' : path;
}
