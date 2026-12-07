import ExpoModulesCore
import MediaPlayer

/// Controls for whatever music app is playing, with no title or cover: iPhone does not let an app read other apps' media.
///
/// Two routes, never both for one press (that would toggle twice):
/// 1. Apple's private MediaRemote, which sends the command to the app that is playing (Spotify, YouTube Music, Apple Music). It is looked
///    up at run time, so a missing or changed symbol only means route 2. It is private API: fine on a developer install, but Apple can
///    reject an App Store build that uses it. Remove `remoteSend` to ship without it.
/// 2. The public system music player, which controls Apple Music only.
public class NowPlayingModule: Module {
  /// MRMediaRemoteCommand values.
  private static let codes: [String: UInt32] = ["play": 0, "pause": 1, "toggle": 2, "next": 4, "previous": 5]

  private typealias Send = @convention(c) (UInt32, CFDictionary?) -> Bool
  private static let remoteSend: Send? = {
    guard let h = dlopen("/System/Library/PrivateFrameworks/MediaRemote.framework/MediaRemote", RTLD_LAZY),
          let sym = dlsym(h, "MRMediaRemoteSendCommand") else { return nil }
    return unsafeBitCast(sym, to: Send.self)
  }()

  public func definition() -> ModuleDefinition {
    Name("NowPlaying")
    Events("onChange")

    // iPhone needs no permission to send these, and cannot show what is playing.
    Function("hasAccess") { true }
    Function("openAccessSettings") {}
    Function("start") { ["active": false] }
    Function("stop") {}

    Function("command") { (name: String) in
      guard let code = Self.codes[name] else { return }
      if let send = Self.remoteSend { _ = send(code, nil); return }
      let p = MPMusicPlayerController.systemMusicPlayer
      switch name {
      case "play": p.play()
      case "pause": p.pause()
      case "next": p.skipToNextItem()
      case "previous": p.skipToPreviousItem()
      default: if p.playbackState == .playing { p.pause() } else { p.play() }
      }
    }

    /// Starts Apple Music's last queue without opening it. Other apps cannot be started this way; JS opens them instead.
    Function("startApp") { (_: String) -> Bool in
      MPMusicPlayerController.systemMusicPlayer.play()
      return true
    }
  }
}
