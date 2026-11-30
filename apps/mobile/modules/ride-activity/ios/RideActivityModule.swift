import CoreMotion
import ExpoModulesCore

/** What the motion coprocessor says the phone is doing, passed to JavaScript as it changes and from its history. */
public class RideActivityModule: Module {
  private let manager = CMMotionActivityManager()

  /** Any other status would make the calls below raise the system prompt, which only the app's own explainer may do. */
  private var allowed: Bool {
    CMMotionActivityManager.isActivityAvailable() && CMMotionActivityManager.authorizationStatus() == .authorized
  }

  public func definition() -> ModuleDefinition {
    Name("RideActivity")

    Events("onActivity")

    Function("isAvailable") { () -> Bool in CMMotionActivityManager.isActivityAvailable() }

    Function("start") { () -> Void in
      guard self.allowed else { return }
      self.manager.startActivityUpdates(to: .main) { [weak self] activity in
        guard let activity else { return }
        self?.sendEvent("onActivity", Self.body(activity))
      }
    }

    Function("stop") { () -> Void in
      if self.allowed { self.manager.stopActivityUpdates() }
    }

    AsyncFunction("recent") { (seconds: Double, promise: Promise) in
      guard self.allowed else { return promise.resolve([[String: Any]]()) }
      let now = Date()
      self.manager.queryActivityStarting(from: now.addingTimeInterval(-seconds), to: now, to: .main) { activities, _ in
        // An error reads the same as no history: the live updates carry on without it.
        promise.resolve((activities ?? []).map(Self.body))
      }
    }

    OnDestroy {
      if self.allowed { self.manager.stopActivityUpdates() }
    }
  }

  private static func body(_ a: CMMotionActivity) -> [String: Any] {
    [
      "t": a.startDate.timeIntervalSince1970 * 1000,
      "stationary": a.stationary,
      "walking": a.walking,
      "running": a.running,
      "automotive": a.automotive,
      "cycling": a.cycling,
      "confidence": a.confidence.rawValue,
    ]
  }
}
