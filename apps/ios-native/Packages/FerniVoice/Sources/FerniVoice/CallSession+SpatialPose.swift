import FerniKit
import Foundation
import os

/// Dedicated off-by-default feature flag for AirPods head-yaw spatial audio bridging (`IOS_SPATIAL_POSE`).
/// Reads `FerniSpatialPose` from `Info.plist` so visual polish flags (like `FerniLivingCraft`)
/// never implicitly enable head-motion streaming.
public enum SpatialPoseFlag {
    public static let infoKey = "FerniSpatialPose"

    public static func isOn(info: [String: Any]? = Bundle.main.infoDictionary) -> Bool {
        guard let raw = info?[infoKey] else { return false }
        if let flag = raw as? Bool { return flag }
        if let str = raw as? String {
            switch str.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
            case "yes", "true", "1", "on": return true
            default: return false
            }
        }
        return false
    }
}

@MainActor
private enum SpatialPoseSessionStore {
    #if canImport(CoreMotion) && os(iOS)
    static var monitors: [ObjectIdentifier: HeadphoneMotionMonitor] = [:]
    #endif
}

public extension CallSession {
    /// Lossy LiveKit data-channel topic for AirPods head-yaw spatial audio recentering.
    /// Parsed by `src/agents/multi-agent/spatial-yaw-bridge.ts` (`type: "head_yaw"`).
    static let spatialPoseTopic = "ferni.spatial_pose"

    /// Verifies `NSMotionUsageDescription` is declared before touching `CMHeadphoneMotionManager`
    /// so opt-in builds without the motion plist key never hit a TCC crash.
    static func hasMotionUsageDescription(bundle: Bundle = .main) -> Bool {
        guard let desc = bundle.object(forInfoDictionaryKey: "NSMotionUsageDescription") as? String else {
            return false
        }
        return !desc.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// Sends one quantized, PII-free `HeadYawPacket` (`-90...90` deg) over the active LiveKit room.
    /// Fails closed when flag off, during/after crisis, or when the call is not `.live`.
    @discardableResult
    func sendSpatialHeadYaw(_ packet: HeadYawPacket, enabled: Bool) async -> Bool {
        guard enabled,
              !CrisisMarker.thisCall,
              !CrisisMarker.latestCallHadCrisis,
              phase == .live,
              let activeRoom = room else {
            return false
        }
        guard let encoded = try? JSONEncoder().encode(packet) else { return false }
        do {
            try await activeRoom.sendLossy(encoded, topic: Self.spatialPoseTopic)
            return true
        } catch {
            Logger(subsystem: "com.sethdford.ferni", category: "call")
                .error("Spatial head-yaw packet not sent: \(error.localizedDescription, privacy: .public)")
            return false
        }
    }

    /// Stops AirPods head tracking and snaps the backend binaural mixer back to `0°` center.
    /// Safe to call on crisis entry so spatial panning never persists during crisis guidance.
    @discardableResult
    func recenterSpatialPose(
        enabled: Bool,
        nowSec: Double = Date().timeIntervalSince1970
    ) async -> Bool {
        stopAirPodsSpatialPose()
        guard enabled, phase == .live, let activeRoom = room else { return false }
        let ts = Int((max(0.0, nowSec) * 1000.0).rounded())
        let center = HeadYawPacket(yawDeg: 0, ts: ts)
        guard let encoded = try? JSONEncoder().encode(center) else { return false }
        do {
            try await activeRoom.sendLossy(encoded, topic: Self.spatialPoseTopic)
            return true
        } catch {
            return false
        }
    }

    /// Starts opt-in AirPods / Beats head-yaw streaming when `enabled`, call is `.live`,
    /// no crisis is active, and `NSMotionUsageDescription` is present in `bundle`.
    @discardableResult
    func startAirPodsSpatialPose(enabled: Bool, bundle: Bundle = .main) -> Bool {
        guard enabled,
              !CrisisMarker.thisCall,
              !CrisisMarker.latestCallHadCrisis,
              phase == .live,
              Self.hasMotionUsageDescription(bundle: bundle) else {
            stopAirPodsSpatialPose()
            return false
        }
        #if canImport(CoreMotion) && os(iOS)
        let key = ObjectIdentifier(self)
        let monitor = SpatialPoseSessionStore.monitors[key] ?? HeadphoneMotionMonitor()
        guard monitor.isAvailable else { return false }
        SpatialPoseSessionStore.monitors[key] = monitor
        monitor.start(
            onReading: { _ in },
            onYawPacket: { [weak self] packet in
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    _ = await self.sendSpatialHeadYaw(packet, enabled: enabled)
                }
            }
        )
        return true
        #else
        return false
        #endif
    }

    /// Stops any active AirPods head-yaw monitor for this call session.
    func stopAirPodsSpatialPose() {
        #if canImport(CoreMotion) && os(iOS)
        let key = ObjectIdentifier(self)
        SpatialPoseSessionStore.monitors[key]?.stop()
        SpatialPoseSessionStore.monitors[key] = nil
        #endif
    }
}
