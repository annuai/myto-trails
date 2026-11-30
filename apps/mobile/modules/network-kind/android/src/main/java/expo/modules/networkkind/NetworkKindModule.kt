package expo.modules.networkkind

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The connection right now, for photo sync's "only on Wi-Fi". */
class NetworkKindModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NetworkKind")

    AsyncFunction("current") {
      val manager = appContext.reactContext?.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
      val capabilities = manager?.getNetworkCapabilities(manager.activeNetwork)
      when {
        capabilities == null || !capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) -> "none"
        // "Not metered" is false on cellular and on a hotspot marked as metered.
        (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) &&
          capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) -> "wifi"
        else -> "other"
      }
    }
  }
}
