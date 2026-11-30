import { NetworkKindNative } from '../../../../modules/network-kind';
import type { Network } from './device';

/** The connection right now. `unknown` in a build without the native module: "Wi-Fi only" then moves nothing. */
export async function network(): Promise<Network> {
  if (!NetworkKindNative) return 'unknown';
  try { return await NetworkKindNative.current(); } catch { return 'unknown'; }
}
