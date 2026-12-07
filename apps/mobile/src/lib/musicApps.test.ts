import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MUSIC_APPS, musicApp, startMode } from './musicApps';

describe('music apps', () => {
  it('finds an app by id and ignores a missing one', () => {
    expect(musicApp('spotify')?.pkg).toBe('com.spotify.music');
    expect(musicApp(undefined)).toBeUndefined();
    expect(MUSIC_APPS).toHaveLength(3);
  });
  it('starts in the background on Android, and on iPhone only for Apple Music', () => {
    expect(startMode('android', 'spotify')).toBe('background');
    expect(startMode('ios', 'apple')).toBe('background');
    expect(startMode('ios', 'spotify')).toBe('open');
    expect(startMode('ios', 'ytmusic')).toBe('open');
  });
});

describe('iPhone permission text', () => {
  // The native project is hand-made and does not read app.json: without this key iOS kills the app when the music player is touched.
  it('is in the Info.plist the build reads', () => {
    expect(readFileSync(join(__dirname, '../../ios/MytoMoto/Info.plist'), 'utf8')).toContain('<key>NSAppleMusicUsageDescription</key>');
  });
});
