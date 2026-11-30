package expo.modules.rideactivity

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.google.android.gms.location.ActivityRecognitionResult
import com.google.android.gms.location.DetectedActivity
import java.lang.ref.WeakReference

/** Receives Play services' activity updates and hands the most probable one to the module, while the app is running. */
class RideActivityReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (!ActivityRecognitionResult.hasResult(intent)) return
    val activity = ActivityRecognitionResult.extractResult(intent)?.mostProbableActivity ?: return
    listener?.get()?.report(nameOf(activity.type), activity.confidence)
  }

  private fun nameOf(type: Int) = when (type) {
    DetectedActivity.IN_VEHICLE -> "IN_VEHICLE"
    DetectedActivity.ON_BICYCLE -> "ON_BICYCLE"
    DetectedActivity.ON_FOOT -> "ON_FOOT"
    DetectedActivity.WALKING -> "WALKING"
    DetectedActivity.RUNNING -> "RUNNING"
    DetectedActivity.STILL -> "STILL"
    DetectedActivity.TILTING -> "TILTING"
    else -> "UNKNOWN"
  }

  companion object {
    /** Weak, so a module React Native has dropped is not kept alive. */
    @Volatile var listener: WeakReference<RideActivityModule>? = null
  }
}
