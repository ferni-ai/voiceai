#if FERNI_SENSOR_PACK
import CoreLocation
import Foundation

/// Closed set of named places supported for R2 `place_arrival` cues (no raw GPS coordinates leave device).
public enum NamedPlaceLabel: String, Codable, Sendable, CaseIterable {
    case home
    case work
    case gym
}

public struct NamedPlaceGeofence: Sendable, Equatable {
    public let label: NamedPlaceLabel
    public let latitude: Double
    public let longitude: Double
    public let radiusMeters: Double

    public init(label: NamedPlaceLabel, latitude: Double, longitude: Double, radiusMeters: Double = 150) {
        self.label = label
        self.latitude = latitude
        self.longitude = longitude
        self.radiusMeters = max(50, min(radiusMeters, 500))
    }
}

public struct R2PlaceArrivalCue: Codable, Sendable, Equatable {
    public let event: String
    public let place: NamedPlaceLabel
    public let arrivedAtIso: String
    public let routingTarget: String

    public init(place: NamedPlaceLabel, arrivedAt: Date = Date()) {
        self.event = "place_arrival"
        self.place = place
        self.arrivedAtIso = ISO8601DateFormatter().string(from: arrivedAt)
        self.routingTarget = "R2"
    }
}

/// Manages CoreLocation named-place geofences (`home`/`work`/`gym`) and emits strictly
/// coordinate-free `place_arrival` cues to R2 when `IOS_SENSOR_PACK` is enabled.
@MainActor
public final class GeofenceR2Bridge: NSObject {
    private let locationManager = CLLocationManager()
    private let bundle: Bundle
    private var onArrival: (@Sendable (R2PlaceArrivalCue) -> Void)?

    public init(bundle: Bundle = .main) {
        self.bundle = bundle
        super.init()
        locationManager.delegate = self
    }

    public func registerNamedPlaces(
        _ geofences: [NamedPlaceGeofence],
        onArrival: @escaping @Sendable (R2PlaceArrivalCue) -> Void
    ) {
        guard SensorPackGate.isSensorPackEnabled(bundle: bundle) else { return }
        self.onArrival = onArrival
        for region in locationManager.monitoredRegions {
            locationManager.stopMonitoring(for: region)
        }
        for fence in geofences {
            let center = CLLocationCoordinate2D(latitude: fence.latitude, longitude: fence.longitude)
            let region = CLCircularRegion(
                center: center,
                radius: fence.radiusMeters,
                identifier: "ferni.r2.\(fence.label.rawValue)"
            )
            region.notifyOnEntry = true
            region.notifyOnExit = false
            locationManager.startMonitoring(for: region)
        }
    }

    public func stopAllMonitoring() {
        for region in locationManager.monitoredRegions {
            locationManager.stopMonitoring(for: region)
        }
        onArrival = nil
    }

    fileprivate func emitArrival(forRegionIdentifier identifier: String) {
        guard SensorPackGate.isSensorPackEnabled(bundle: bundle) else { return }
        let suffix = identifier.replacingOccurrences(of: "ferni.r2.", with: "")
        guard let label = NamedPlaceLabel(rawValue: suffix) else { return }
        onArrival?(R2PlaceArrivalCue(place: label))
    }
}

extension GeofenceR2Bridge: CLLocationManagerDelegate {
    nonisolated public func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) {
        let identifier = region.identifier
        Task { @MainActor in
            self.emitArrival(forRegionIdentifier: identifier)
        }
    }
}
#endif
