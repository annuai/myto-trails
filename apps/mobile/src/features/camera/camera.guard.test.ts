import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(join(__dirname, f), 'utf8');

describe('in-app camera', () => {
  // Sentry MYTO-MOBILE-6: an output made outside the Modal was moved to a new session on every reopen, and the old session aborted the app when freed.
  it('the photo output lives and dies with the viewfinder, not with the screen around it', () => {
    expect(read('CameraCapture.tsx')).not.toMatch(/usePhotoOutput|<SkiaCamera/);
    expect(read('LiveCamera.tsx')).toMatch(/usePhotoOutput\([\s\S]*<SkiaCamera/);
    expect(read('CameraCapture.tsx')).toMatch(/<Modal[\s\S]*<LiveCamera[\s\S]*<\/Modal>/);
  });
  it('no output is disposed by hand, which the session still holding it would not survive', () => {
    expect(read('LiveCamera.tsx')).not.toMatch(/photoOutput\.dispose\(/);
  });
});
