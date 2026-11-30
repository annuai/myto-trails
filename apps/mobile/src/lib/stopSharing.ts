// Stopping a route link shared by an older version.

import { ApiFailure } from '@/api/client';
import { deleteSharedRoute, getSharedRoute } from '@/api/sharedRoutes';
import { useLegacyLinks } from '@/store/legacySharedLinks';

const gone = (e: unknown) => e instanceof ApiFailure && e.status === 404;

/**
 * Deletes the link on the server and takes it off this phone's list. The server answers 404 both for a link already deleted and for
 * another account's, so the link is looked up: forgetting one that still works would leave no way to stop it.
 */
export async function stopSharing(token: string, id: string): Promise<void> {
  try {
    await deleteSharedRoute(token, id);
  } catch (e) {
    if (!gone(e)) throw e;
    const live = await getSharedRoute(id).then(() => true, (x: unknown) => { if (gone(x)) return false; throw x; });
    if (live) throw new ApiFailure(404, 'not_yours', 'This link was shared from another account. Sign in with that one to stop it.');
  }
  useLegacyLinks.getState().remove(id);
}
