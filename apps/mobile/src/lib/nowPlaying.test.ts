import { describe, expect, it } from 'vitest';
import { readTrack, trackSubtitle } from './nowPlaying';

describe('readTrack', () => {
  it('reads what is playing', () => {
    expect(readTrack({ active: true, title: ' Kashmir ', artist: 'Led Zeppelin', album: 'Physical Graffiti', art: 'data:image/jpeg;base64,AA', playing: true }))
      .toEqual({ title: 'Kashmir', artist: 'Led Zeppelin', album: 'Physical Graffiti', art: 'data:image/jpeg;base64,AA', playing: true });
  });
  it('drops empty parts', () => { expect(readTrack({ active: true, title: 'X', artist: ' ', album: null, art: null })).toEqual({ title: 'X', artist: undefined, album: undefined, art: undefined, playing: false }); });
  it('is nothing when nothing plays or the title is missing', () => {
    expect(readTrack(undefined)).toBeUndefined();
    expect(readTrack({ active: false })).toBeUndefined();
    expect(readTrack({ active: true, title: '  ' })).toBeUndefined();
  });
});

describe('trackSubtitle', () => {
  it('joins the artist and album, or shows the one it has', () => {
    expect(trackSubtitle({ title: 't', artist: 'A', album: 'B', playing: true })).toBe('A · B');
    expect(trackSubtitle({ title: 't', album: 'B', playing: true })).toBe('B');
    expect(trackSubtitle({ title: 't', playing: true })).toBe('');
  });
});
