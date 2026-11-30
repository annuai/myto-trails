import { beforeEach, describe, expect, it, vi } from 'vitest';

// config.ts reads __DEV__ unless this is set, and `__DEV__` does not exist under vitest.
vi.stubEnv('EXPO_PUBLIC_API_BASE', 'https://api.test/api/v1');

const { withStorageRetry } = await import('./syncV2');

describe('withStorageRetry', () => {
  const wait = vi.fn(async () => {});
  beforeEach(() => wait.mockClear());

  it('tries a storage 503 again and returns the first good answer', async () => {
    const send = vi.fn().mockResolvedValueOnce({ status: 503 }).mockResolvedValueOnce({ status: 200 });
    expect((await withStorageRetry(send, wait)).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('gives up after three tries', async () => {
    const send = vi.fn().mockResolvedValue({ status: 503 });
    expect((await withStorageRetry(send, wait)).status).toBe(503);
    expect(send).toHaveBeenCalledTimes(3);
  });
  it('does not repeat a refusal that a retry cannot fix', async () => {
    const send = vi.fn().mockResolvedValue({ status: 403 });
    await withStorageRetry(send, wait);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
