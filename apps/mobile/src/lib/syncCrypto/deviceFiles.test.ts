import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fileSink, withSource } from './deviceFiles';
import { File } from 'expo-file-system';

const disk = vi.hoisted(() => ({ files: new Map<string, number[]>(), closed: 0, failMove: false }));
vi.mock('expo-file-system', () => ({
  FileMode: { ReadOnly: 'r', WriteOnly: 'w' },
  File: class {
    constructor(public uri: string) {}
    get exists() { return disk.files.has(this.uri); }
    create() { disk.files.set(this.uri, []); }
    delete() { disk.files.delete(this.uri); }
    async move(to: { uri: string }) { if (disk.failMove) throw new Error('no space'); disk.files.set(to.uri, disk.files.get(this.uri)!); disk.files.delete(this.uri); this.uri = to.uri; }
    open() {
      let at = 0;
      return { readBytes: async (n: number) => { const b = disk.files.get(this.uri)!.slice(at, at + n); at += b.length; return new Uint8Array(b); }, writeBytes: async (b: Uint8Array) => { disk.files.get(this.uri)!.push(...b); }, close: () => { disk.closed++; } };
    }
  },
}));

beforeEach(() => { disk.files.clear(); disk.closed = 0; disk.failMove = false; });

describe('device files', () => {
  it('shows the destination only after commit', async () => {
    const sink = fileSink(new File('a'));
    await sink.write(new Uint8Array([1, 2]));
    expect(disk.files.has('a')).toBe(false);
    await sink.commit();
    expect([...disk.files]).toEqual([['a', [1, 2]]]);
    expect(disk.closed).toBe(1);
  });
  it('leaves nothing behind on discard, even after a failed commit, and keeps an older file', async () => {
    disk.files.set('a', [9]);
    const sink = fileSink(new File('a'));
    await sink.write(new Uint8Array([1]));
    disk.failMove = true;
    await expect(async () => sink.commit()).rejects.toThrow('no space');
    await sink.discard();
    expect([...disk.files]).toEqual([['a', [9]]]);
    expect(disk.closed).toBe(1);
  });
  it('closes the source even when reading fails', async () => {
    disk.files.set('s', [1, 2, 3]);
    expect(await withSource('s', async (r) => [...(await r.read(2))])).toEqual([1, 2]);
    await expect(withSource('s', async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(disk.closed).toBe(2);
  });
});
