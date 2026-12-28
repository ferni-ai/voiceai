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
    case httpFailure(statusCode: Int)
}

public protocol W7HealthTransport: Sendable {
    func postDailyBatch(_ batch: W7DailyBatchRequest) async throws
    func deleteAllSyncedSummaries() async throws
}

/// Concrete URLSession transport targeting `/api/ambient-mode/sensors/w7-health`.
public final class URLSessionW7HealthTransport: W7HealthTransport, Sendable {
    private let baseURL: URL
    private let tokenProvider: @Sendable () async -> String?
    private let session: URLSession

    public init(
        baseURL: URL,
        tokenProvider: @escaping @Sendable () async -> String?,
        session: URLSession = .shared
    ) {
        self.baseURL = baseURL
        self.tokenProvider = tokenProvider
        self.session = session
    }

    public func postDailyBatch(_ batch: W7DailyBatchRequest) async throws {
        var req = URLRequest(url: baseURL.appendingPathComponent("api/ambient-mode/sensors/w7-health"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token = await tokenProvider() {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        req.httpBody = try JSONEncoder().encode(batch)
        let (_, response) = try await session.data(for: req)
        if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            throw W7HealthBridgeError.httpFailure(statusCode: http.statusCode)
        }
    }

    public func deleteAllSyncedSummaries() async throws {
        var req = URLRequest(url: baseURL.appendingPathComponent("api/ambient-mode/sensors/w7-health"))
        req.httpMethod = "DELETE"
        if let token = await tokenProvider() {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        let (_, response) = try await session.data(for: req)
        if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            throw W7HealthBridgeError.httpFailure(statusCode: http.statusCode)
        }
    }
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

    /// Aggregates rolling daily totals from HealthKit via `HKStatisticsCollectionQuery`.
    public func collectDailyTotals(days: Int = 7, now: Date = Date()) async throws -> [W7DailyTotalPayload] {
        guard SensorPackGate.isSensorPackEnabled(bundle: bundle) else {
            throw W7HealthBridgeError.featureDisabled
        }
        guard days > 0, days <= Self.maxWindowDays else {
            throw W7HealthBridgeError.windowExceeded(maxDays: Self.maxWindowDays)
        }
        guard let store = healthStore else {
            throw W7HealthBridgeError.healthDataUnavailable
        }

        let calendar = Calendar.current
        let endDay = calendar.startOfDay(for: now)
        guard let startDay = calendar.date(byAdding: .day, value: -(days - 1), to: endDay) else {
            return []
        }

        async let stepsMap = queryDailyStats(store: store, id: .stepCount, unit: .count(), option: .cumulativeSum, start: startDay, end: now)
        async let energyMap = queryDailyStats(store: store, id: .activeEnergyBurned, unit: .kilocalorie(), option: .cumulativeSum, start: startDay, end: now)
        async let exerciseMap = queryDailyStats(store: store, id: .appleExerciseTime, unit: .minute(), option: .cumulativeSum, start: startDay, end: now)
        async let rhrMap = queryDailyStats(store: store, id: .restingHeartRate, unit: HKUnit(from: "count/min"), option: .discreteAverage, start: startDay, end: now)
        async let hrvMap = queryDailyStats(store: store, id: .heartRateVariabilitySDNN, unit: .secondUnit(with: .milli), option: .discreteAverage, start: startDay, end: now)
        async let sleepMap = queryDailyCategoryMinutes(store: store, id: .sleepAnalysis, start: startDay, end: now)
        async let mindfulMap = queryDailyCategoryMinutes(store: store, id: .mindfulSession, start: startDay, end: now)

        let (steps, energy, exercise, rhr, hrv, sleep, mindful) = await (
            stepsMap, energyMap, exerciseMap, rhrMap, hrvMap, sleepMap, mindfulMap
        )

        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withFullDate]
        var result: [W7DailyTotalPayload] = []
        for offset in 0..<days {
            guard let day = calendar.date(byAdding: .day, value: offset, to: startDay) else { continue }
            let key = formatter.string(from: day)
            result.append(
                W7DailyTotalPayload(
                    date: key,
                    stepCount: steps[key],
                    sleepMinutes: sleep[key],
                    activeEnergyKcal: energy[key],
                    exerciseMinutes: exercise[key],
                    restingHeartRateBpm: rhr[key],
                    hrvSdnnMs: hrv[key],
                    mindfulMinutes: mindful[key]
                )
            )
        }
        return result
    }

    /// Collects rolling daily aggregates from HealthKit and uploads them via `transport`.
    public func syncFromHealthKit(
        days: Int = 7,
        via transport: any W7HealthTransport
    ) async throws {
        let totals = try await collectDailyTotals(days: days)
        try await syncDailyTotals(totals, via: transport)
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

    private func queryDailyStats(
        store: HKHealthStore,
        id: HKQuantityTypeIdentifier,
        unit: HKUnit,
        option: HKStatisticsOptions,
        start: Date,
        end: Date
    ) async -> [String: Double] {
        guard let qType = HKQuantityType.quantityType(forIdentifier: id) else { return [:] }
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate)
        let interval = DateComponents(day: 1)

        return await withCheckedContinuation { continuation in
            let query = HKStatisticsCollectionQuery(
                quantityType: qType,
                quantitySamplePredicate: predicate,
                options: option,
                anchorDate: start,
                intervalComponents: interval
            )
            query.initialResultsHandler = { _, collection, _ in
                let formatter = ISO8601DateFormatter()
                formatter.formatOptions = [.withFullDate]
                var out: [String: Double] = [:]
                collection?.enumerateStatistics(from: start, to: end) { stats, _ in
                    let qty = option == .cumulativeSum ? stats.sumQuantity() : stats.averageQuantity()
                    if let val = qty?.doubleValue(for: unit) {
                        out[formatter.string(from: stats.startDate)] = val
                    }
                }
                continuation.resume(returning: out)
            }
            store.execute(query)
        }
    }

    private func queryDailyCategoryMinutes(
        store: HKHealthStore,
        id: HKCategoryTypeIdentifier,
        start: Date,
        end: Date
    ) async -> [String: Double] {
        guard let cType = HKCategoryType.categoryType(forIdentifier: id) else { return [:] }
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate)
        let calendar = Calendar.current

        return await withCheckedContinuation { continuation in
            let query = HKSampleQuery(
                sampleType: cType,
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: nil
            ) { _, samples, _ in
                let formatter = ISO8601DateFormatter()
                formatter.formatOptions = [.withFullDate]
                var out: [String: Double] = [:]
                for sample in (samples as? [HKCategorySample]) ?? [] {
                    let minutes = sample.endDate.timeIntervalSince(sample.startDate) / 60.0
                    guard minutes > 0 else { continue }
                    let key = formatter.string(from: calendar.startOfDay(for: sample.startDate))
                    out[key, default: 0] += minutes
                }
                continuation.resume(returning: out)
            }
            store.execute(query)
        }
    }
}
#endif
