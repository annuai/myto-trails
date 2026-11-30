import { describe, expect, it } from 'vitest';
import { mediaLines, mediaUsageText } from './mediaView';

const base = { enabled: true, waiting: null, status: { send: 0, fetch: 0, tooLarge: 0, sent: 0 }, fullUntil: 0, notice: null };
const said = (o: Partial<Parameters<typeof mediaLines>[0]>) => mediaLines({ ...base, ...o }, 1000).map((l) => l.text).join(' ');

describe('what the Sync screen says about photos', () => {
  it('shows usage in MB of the limit', () => {
    expect(mediaUsageText({ counts: {}, bytes: { track: 0, media: 12.34 * 1024 * 1024 }, maxBytes: { track: 1, media: 100 * 1024 * 1024 } })).toBe('12.3 of 100 MB');
  });
  it('says that off leaves cloud files where they are', () => expect(said({ enabled: false })).toContain('stay there until you delete the cloud copy'));
  it('says what waits, why, and when the space is full', () => {
    const text = said({ waiting: 'wifi', status: { send: 2, fetch: 1, tooLarge: 1, sent: 0 }, fullUntil: 2000 });
    for (const part of ['Waiting for Wi-Fi', '2 files to send, 1 file to fetch', 'is full', '1 file is too large']) expect(text).toContain(part);
    expect(said({})).not.toContain('full');
  });
});
