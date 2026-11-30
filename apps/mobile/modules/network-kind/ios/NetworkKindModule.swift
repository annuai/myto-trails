import ExpoModulesCore
import Network

/** The connection right now, for photo sync's "only on Wi-Fi". */
public class NetworkKindModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NetworkKind")

    AsyncFunction("current") { (promise: Promise) in
      let monitor = NWPathMonitor()
      let queue = DispatchQueue(label: "myto.networkkind")
      var answered = false
      // The first update is the current path. Only it is wanted; the queue is serial, so the flag needs no lock.
      monitor.pathUpdateHandler = { path in
        if answered { return }
        answered = true
        monitor.cancel()
        if path.status != .satisfied { promise.resolve("none"); return }
        // "Expensive" is cellular or a phone's hotspot; "constrained" is Low Data Mode.
        let unmetered = (path.usesInterfaceType(.wifi) || path.usesInterfaceType(.wiredEthernet)) && !path.isExpensive && !path.isConstrained
        promise.resolve(unmetered ? "wifi" : "other")
      }
      monitor.start(queue: queue)
    }
  }
}
