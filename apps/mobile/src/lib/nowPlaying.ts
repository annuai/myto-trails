/** What the phone is playing, as the ride screen's media panel shows it. */
export type Track = { title: string; artist?: string; album?: string; /** A small cover as a data: address. */ art?: string; playing: boolean };

/** What the native side sends (see modules/now-playing). */
export type RawNowPlaying = { active?: boolean; title?: string; artist?: string | null; album?: string | null; art?: string | null; playing?: boolean } | undefined;

/** A track from the native answer; nothing when nothing is playing or there is no title to show. */
export function readTrack(e: RawNowPlaying): Track | undefined {
  if (!e?.active || !e.title?.trim()) return undefined;
  return { title: e.title.trim(), artist: e.artist?.trim() || undefined, album: e.album?.trim() || undefined, art: e.art || undefined, playing: !!e.playing };
}

/** The line under the title: the artist and the album, whichever are known. */
export const trackSubtitle = (t: Track): string => [t.artist, t.album].filter(Boolean).join(' · ');
