package expo.modules.rideactivity

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.os.bundleOf
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.location.ActivityRecognition
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference

private const val INTERVAL_MS = 5_000L

/**
 * Activity recognition on Android, from Google Play services. Sampled updates rather than the transition API: transitions carry no
 * confidence and arrive late. Also reads the phone's auto-rotate setting, which the live ride screen obeys.
 */
class RideActivityModule : Module() {
  private val context: Context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private var updates: PendingIntent? = null
  private var rotationObserver: ContentObserver? = null

  private fun autoRotate() = Settings.System.getInt(context.contentResolver, Settings.System.ACCELEROMETER_ROTATION, 0) == 1

  // An observer, not a re-read on resume: the quick settings switch does not pause the activity, so nothing else would tell the app.
  private fun watchRotation() {
    unwatchRotation()
    val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
      override fun onChange(selfChange: Boolean) {
        // A change already queued when React shuts down must not crash the app.
        if (appContext.reactContext != null) sendEvent("onAutoRotate", bundleOf("on" to autoRotate()))
      }
    }
    context.contentResolver.registerContentObserver(Settings.System.getUriFor(Settings.System.ACCELEROMETER_ROTATION), false, observer)
    rotationObserver = observer
  }

  private fun unwatchRotation() {
    val observer = rotationObserver ?: return
    rotationObserver = null
    appContext.reactContext?.contentResolver?.unregisterContentObserver(observer)
  }

  private val allowed: Boolean
    get() = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
      context.checkSelfPermission(android.Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED

  // Play services fills the result into the intent, so from Android 12 it must be mutable. It names the receiver outright.
  private fun pending(): PendingIntent {
    val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    return PendingIntent.getBroadcast(context, 0, Intent(context, RideActivityReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or mutable)
  }

  fun report(type: String, confidence: Int) {
    sendEvent("onActivity", bundleOf("t" to System.currentTimeMillis().toDouble(), "type" to type, "confidence" to confidence))
  }

  @SuppressLint("MissingPermission") // `allowed` is checked first; the app asks for the permission, never this module
  private fun start() {
    if (!allowed) return
    RideActivityReceiver.listener = WeakReference(this)
    val intent = pending()
    updates = intent
    ActivityRecognition.getClient(context).requestActivityUpdates(INTERVAL_MS, intent)
  }

  @SuppressLint("MissingPermission") // removing updates that were allowed to start; a permission since withdrawn only fails the task
  private fun stop() {
    RideActivityReceiver.listener = null
    val intent = updates ?: return
    updates = null
    ActivityRecognition.getClient(context).removeActivityUpdates(intent)
    intent.cancel()
  }

  override fun definition() = ModuleDefinition {
    Name("RideActivity")

    Events("onActivity", "onAutoRotate")

    Function("isAvailable") { GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context) == ConnectionResult.SUCCESS }

    Function("start") { start() }

    Function("stop") { stop() }

    // Android keeps no activity history.
    AsyncFunction("recent") { _: Double -> emptyList<Map<String, Any>>() }

    Function("autoRotate") { autoRotate() }

    OnStartObserving("onAutoRotate") { watchRotation() }

    OnStopObserving("onAutoRotate") { unwatchRotation() }

    OnDestroy {
      unwatchRotation()
      if (appContext.reactContext != null) stop()
    }
  }
}
