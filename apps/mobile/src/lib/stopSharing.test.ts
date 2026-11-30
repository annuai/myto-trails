import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiFailure } from '@/api/client';

const api = vi.hoisted(() => ({ del: vi.fn(), get: vi.fn() }));
vi.mock('@/api/client', () => ({ ApiFailure: class extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message); } } }));
vi.mock('@/api/sharedRoutes', () => ({ deleteSharedRoute: api.del, getSharedRoute: api.get }));
vi.mock('@/store/persist', async () => {
  const { createJSONStorage } = await import('zustand/middleware');
  return { storage: createJSONStorage(() => ({ getItem: () => null, setItem: () => {}, removeItem: () => {} })) };
});

import { useLegacyLinks } from '@/store/legacySharedLinks';
import { stopSharing } from './stopSharing';

const missing = () => new ApiFailure(404, 'not_found', 'No such route.');
const listed = () => useLegacyLinks.getState().links.map((l) => l.id);

describe('stopping a shared link', () => {
  beforeEach(() => { vi.resetAllMocks(); useLegacyLinks.setState({ links: [{ id: 'a', url: 'https://x.test/route/a', name: 'A' }] }); });

  it('forgets the link once the server has deleted it', async () => {
    await stopSharing('tok', 'a');
    expect(api.del).toHaveBeenCalledWith('tok', 'a');
    expect(listed()).toEqual([]);
  });
  it('keeps the link when the server cannot be reached', async () => {
    api.del.mockRejectedValue(new ApiFailure(0, 'offline', 'No connection.'));
    await expect(stopSharing('tok', 'a')).rejects.toThrow('No connection.');
    expect(listed()).toEqual(['a']);
  });
  it('forgets a link that is already gone', async () => {
    api.del.mockRejectedValue(missing()); api.get.mockRejectedValue(missing());
    await stopSharing('tok', 'a');
    expect(listed()).toEqual([]);
  });
  it('keeps a link that still works but belongs to another account', async () => {
    api.del.mockRejectedValue(missing()); api.get.mockResolvedValue({});
    await expect(stopSharing('tok', 'a')).rejects.toThrow('another account');
    expect(listed()).toEqual(['a']);
  });
});
