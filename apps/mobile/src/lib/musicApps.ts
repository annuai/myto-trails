export type MusicAppId = 'apple' | 'spotify' | 'ytmusic';

export type MusicApp = { id: MusicAppId; name: string; /** Android package, which a play key press is addressed to. */ pkg: string; /** What iPhone opens when it must open the app (it cannot start these in the background). */ url: string };

export const MUSIC_APPS: MusicApp[] = [
  { id: 'apple', name: 'Apple Music', pkg: 'com.apple.android.music', url: 'music://' },
  { id: 'spotify', name: 'Spotify', pkg: 'com.spotify.music', url: 'spotify://' },
  { id: 'ytmusic', name: 'YouTube Music', pkg: 'com.google.android.apps.youtube.music', url: 'youtubemusic://' },
];

export const musicApp = (id: MusicAppId | undefined): MusicApp | undefined => MUSIC_APPS.find((a) => a.id === id);

/**
 * How pressing "play" starts the chosen app. Android sends it a play key press, so it starts without opening. iPhone can do that only for
 * Apple Music (the system player); Spotify and YouTube Music have no way in but opening the app, so the rider finishes in their app.
 */
export function startMode(os: 'ios' | 'android', id: MusicAppId): 'background' | 'open' {
  return os === 'android' || id === 'apple' ? 'background' : 'open';
}
