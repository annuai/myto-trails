package expo.modules.nowplaying

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.view.KeyEvent
import android.os.Looper
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.util.Base64
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream

/** Present only so Android lets this app read media sessions (see AndroidManifest.xml). It does nothing itself. */
class NowPlayingListenerService : NotificationListenerService()

private const val ART_MAX_PX = 256
private const val ART_QUALITY = 80

/**
 * What any music or video app on the phone is playing, and its transport controls, for the ride screen's media panel.
 * Event driven: nothing runs until JS calls `start` (the panel is open) and everything stops at `stop`, so it costs no battery while closed.
 */
class NowPlayingModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private var manager: MediaSessionManager? = null
  private var controller: MediaController? = null
  private var sessionsListener: MediaSessionManager.OnActiveSessionsChangedListener? = null
  /** The cover is re-encoded only when the track changes, not on every play/pause. */
  private var artKey: String? = null
  private var artData: String? = null

  private val context: Context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val listenerName: ComponentName get() = ComponentName(context, NowPlayingListenerService::class.java)

  private val callback = object : MediaController.Callback() {
    override fun onMetadataChanged(metadata: MediaMetadata?) = push()
    override fun onPlaybackStateChanged(state: PlaybackState?) = push()
    override fun onSessionDestroyed() = choose()
  }

  private fun hasAccess(): Boolean {
    val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: return false
    return enabled.split(":").any { ComponentName.unflattenFromString(it)?.packageName == context.packageName }
  }

  /** The session that is playing, else the most recently active one. */
  private fun pick(list: List<MediaController>?): MediaController? =
    list?.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING } ?: list?.firstOrNull()

  private fun attach(next: MediaController?) {
    controller?.unregisterCallback(callback)
    controller = next
    next?.registerCallback(callback, handler)
  }

  private fun choose() {
    val list = try { manager?.getActiveSessions(listenerName) } catch (e: SecurityException) { null }
    attach(pick(list))
    push()
  }

  private fun cover(m: MediaMetadata, key: String): String? {
    if (key == artKey) return artData
    val bitmap = m.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART) ?: m.getBitmap(MediaMetadata.METADATA_KEY_ART) ?: m.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON)
    artKey = key
    artData = bitmap?.let {
      val scale = ART_MAX_PX.toFloat() / maxOf(it.width, it.height)
      val small = if (scale < 1f) Bitmap.createScaledBitmap(it, (it.width * scale).toInt().coerceAtLeast(1), (it.height * scale).toInt().coerceAtLeast(1), true) else it
      val out = ByteArrayOutputStream()
      small.compress(Bitmap.CompressFormat.JPEG, ART_QUALITY, out)
      "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }
    return artData
  }

  private fun snapshot(): Map<String, Any?> {
    val c = controller ?: return mapOf("active" to false)
    val m = c.metadata ?: return mapOf("active" to false)
    val title = m.getString(MediaMetadata.METADATA_KEY_TITLE) ?: m.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE) ?: return mapOf("active" to false)
    val artist = m.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: m.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST) ?: m.getString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE)
    val album = m.getString(MediaMetadata.METADATA_KEY_ALBUM)
    return mapOf(
      "active" to true,
      "title" to title,
      "artist" to artist,
      "album" to album,
      "art" to cover(m, "$title|$artist|$album"),
      "playing" to (c.playbackState?.state == PlaybackState.STATE_PLAYING),
    )
  }

  private fun push() = sendEvent("onChange", snapshot())

  override fun definition() = ModuleDefinition {
    Name("NowPlaying")
    Events("onChange")

    /** Whether the rider has turned on notification access for this app. Without it Android shows no other app's media. */
    Function("hasAccess") { hasAccess() }

    Function("openAccessSettings") {
      context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** Starts watching; sends `onChange` from now on. Returns what is playing at this moment. */
    Function("start") {
      if (!hasAccess()) return@Function mapOf("active" to false)
      val m = context.getSystemService(Context.MEDIA_SESSION_SERVICE) as MediaSessionManager
      manager = m
      val listener = MediaSessionManager.OnActiveSessionsChangedListener { choose() }
      sessionsListener = listener
      try { m.addOnActiveSessionsChangedListener(listener, listenerName, handler) } catch (e: SecurityException) { return@Function mapOf("active" to false) }
      choose()
      snapshot()
    }

    Function("stop") {
      sessionsListener?.let { manager?.removeOnActiveSessionsChangedListener(it) }
      sessionsListener = null
      attach(null)
    }

    Function("command") { name: String ->
      val t = controller?.transportControls ?: return@Function
      when (name) {
        "play" -> t.play()
        "pause" -> t.pause()
        "next" -> t.skipToNext()
        "previous" -> t.skipToPrevious()
        "toggle" -> if (controller?.playbackState?.state == PlaybackState.STATE_PLAYING) t.pause() else t.play()
      }
    }

    /**
     * Starts a music app without opening it: a play key press addressed to its package, which its media button receiver answers (Spotify, YouTube Music and Apple Music have one).
     * Returns false when the app is not installed, so JS can tell the rider instead of doing nothing.
     */
    Function("startApp") { pkg: String ->
      if (context.packageManager.getLaunchIntentForPackage(pkg) == null) return@Function false
      for (action in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
        context.sendBroadcast(Intent(Intent.ACTION_MEDIA_BUTTON).setPackage(pkg).putExtra(Intent.EXTRA_KEY_EVENT, KeyEvent(action, KeyEvent.KEYCODE_MEDIA_PLAY)))
      }
      true
    }
  }
}
