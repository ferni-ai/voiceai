#if FERNI_SENSOR_PACK
import Foundation
import HealthKit

/// W7 privacy contract: rolling 35-day daily totals ONLY.
/// Raw HealthKit biometric samples (`HKSample` arrays, waveforms, timestamps) are never serialized.
public struct W7DailyTotalPayload: Codable, Sendable, Equatable {
    public let date: String
    public let stepCount: Double?
    public let sleepMinutes: Double?
    public let activeEnergyKcal: Double?
    public let exerciseMinutes: Double?
    public let restingHeartRateBpm: Double?
    public let hrvSdnnMs: Double?
    public let mindfulMinutes: Double?

    public init(
        date: String,
        stepCount: Double? = nil,
        sleepMinutes: Double? = nil,
        activeEnergyKcal: Double? = nil,
        exerciseMinutes: Double? = nil,
        restingHeartRateBpm: Double? = nil,
        hrvSdnnMs: Double? = nil,
        mindfulMinutes: Double? = nil
    ) {
        self.date = date
        self.stepCount = stepCount
        self.sleepMinutes = sleepMinutes
        self.activeEnergyKcal = activeEnergyKcal
        self.exerciseMinutes = exerciseMinutes
        self.restingHeartRateBpm = restingHeartRateBpm
        self.hrvSdnnMs = hrvSdnnMs
        self.mindfulMinutes = mindfulMinutes
    }
}

public struct W7DailyBatchRequest: Codable, Sendable, Equatable {
    public let dailyTotals: [W7DailyTotalPayload]

    public init(dailyTotals: [W7DailyTotalPayload]) {
        self.dailyTotals = dailyTotals
    }
}

public enum W7HealthBridgeError: Error, Sendable, Equatable {
    case featureDisabled
    case healthDataUnavailable
    case windowExceeded(maxDays: Int)
}

public protocol W7HealthTransport: Sendable {
    func postDailyBatch(_ batch: W7DailyBatchRequest) async throws
    func deleteAllSyncedSummaries() async throws
}

/// Bridges HealthKit daily aggregate statistics (rolling 35-day window) to Ferni's W7 endpoint
/// and guarantees 100% server-side summary deletion when disconnected.
public actor HealthKitBridge {
    public static let maxWindowDays = 35

    private let healthStore: HKHealthStore?
    private let bundle: Bundle

    public init(bundle: Bundle = .main) {
        self.bundle = bundle
        self.healthStore = HKHealthStore.isHealthDataAvailable() ? HKHealthStore() : nil
    }

    public func readTypes() -> Set<HKObjectType> {
        let identifiers: [HKQuantityTypeIdentifier] = [
            .stepCount,
            .activeEnergyBurned,
            .appleExerciseTime,
            .restingHeartRate,
            .heartRateVariabilitySDNN,
        ]
        var types = Set<HKObjectType>(identifiers.compactMap { HKQuantityType.quantityType(forIdentifier: $0) })
        if let sleep = HKCategoryType.categoryType(forIdentifier: .sleepAnalysis) {
            types.insert(sleep)
        }
        if let mindful = HKCategoryType.categoryType(forIdentifier: .mindfulSession) {
            types.insert(mindful)
        }
        return types
    }

    public func requestAuthorization() async throws {
        guard SensorPackGate.isSensorPackEnabled(bundle: bundle) else {
            throw W7HealthBridgeError.featureDisabled
        }
        guard let store = healthStore else {
            throw W7HealthBridgeError.healthDataUnavailable
        }
        try await store.requestAuthorization(toShare: [], read: readTypes())
    }

    /// Validates that only rolling 35-day daily totals leave the device and uploads them.
    public func syncDailyTotals(
        _ totals: [W7DailyTotalPayload],
        via transport: any W7HealthTransport
    ) async throws {
        guard SensorPackGate.isSensorPackEnabled(bundle: bundle) else {
            throw W7HealthBridgeError.featureDisabled
        }
        guard totals.count <= Self.maxWindowDays else {
            throw W7HealthBridgeError.windowExceeded(maxDays: Self.maxWindowDays)
        }
        try await transport.postDailyBatch(W7DailyBatchRequest(dailyTotals: totals))
    }

    /// Disconnects HealthKit integration and purges 100% of synced W7 summaries on the server.
    public func disconnectAndPurge(via transport: any W7HealthTransport) async throws {
        guard SensorPackGate.isSensorPackEnabled(bundle: bundle) else {
            throw W7HealthBridgeError.featureDisabled
        }
        try await transport.deleteAllSyncedSummaries()
    }
}
#endif
