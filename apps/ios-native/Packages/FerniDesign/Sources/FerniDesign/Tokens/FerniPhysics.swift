// Generated from design-system/tokens/physics.json — do not edit by hand.
// Run: node design-system/generate-native-physics-tokens.js

import SwiftUI

/// Damped-spring physics token synced with `design-system/tokens/physics.json`.
public struct FerniSpringToken: Equatable, Sendable {
    public let tension: Double
    public let friction: Double
    public let mass: Double

    public init(tension: Double, friction: Double, mass: Double) {
        self.tension = tension
        self.friction = friction
        self.mass = mass
    }

    /// SwiftUI interpolating spring derived directly from the shared design token.
    public var animation: Animation {
        .interpolatingSpring(mass: mass, stiffness: tension, damping: friction)
    }
}

/// Canonical emotional spring tokens shared across Web, iOS, and Android.
public enum FerniPhysics {
    public static let snappy = FerniSpringToken(tension: 400, friction: 30, mass: 1)
    public static let gentle = FerniSpringToken(tension: 170, friction: 26, mass: 1)
    public static let bouncy = FerniSpringToken(tension: 300, friction: 10, mass: 1)
    public static let heavy = FerniSpringToken(tension: 120, friction: 40, mass: 2)
    public static let ethereal = FerniSpringToken(tension: 80, friction: 20, mass: 0.5)
    public static let organic = FerniSpringToken(tension: 200, friction: 22, mass: 1.2)
}

/// Living presence breathing & voice-envelope spring invariants.
public enum FerniPresencePhysics {
    public static let breathMinScale: Double = 0.98
    public static let breathMaxScale: Double = 1.02
    public static let breathDurationSeconds: Double = 4
    public static let handoffCrossfadeSeconds: Double = 0.4
    public static let audioScaleDeltaMax: Double = 0.032
    public static let inhaleImpulseVelocity: Double = 0.24

    /// Living presence motion freezes to calm neutral under Reduce Motion or Crisis Hold.
    public static func allowsLivingPresence(reduceMotion: Bool, isCrisisHeld: Bool) -> Bool {
        !reduceMotion && !isCrisisHeld
    }
}
