import Foundation
import Observation

/// Live store for **Your World** (`GET /api/promises`, `GET /api/sky-check/history`, `POST /api/sky-check`).
/// In-app only; cleared on Memory Lock/account change; surfaces errors instead of fake empty states.
@MainActor
@Observable
public final class CompanionWorldStore {
    public struct PromiseItem: Identifiable, Equatable, Decodable, Sendable {
        public let id, kind, text, status: String
        public let dueAt: String?
        public let waitingOnYou: Bool
        public init(id: String, kind: String, text: String, status: String, dueAt: String?, waitingOnYou: Bool) {
            self.id = id; self.kind = kind; self.text = text
            self.status = status; self.dueAt = dueAt; self.waitingOnYou = waitingOnYou
        }
    }

    public enum SkyWeather: String, CaseIterable, Identifiable, Sendable {
        case sunny, partlyCloudy = "partly-cloudy", cloudy, rainy, foggy, rainbow
        public var id: String { rawValue }
        public var label: String {
            switch self {
            case .sunny: "Clear"; case .partlyCloudy: "Partly clear"; case .cloudy: "Overcast"
            case .rainy: "Rainy"; case .foggy: "Foggy"; case .rainbow: "Brightening"
            }
        }
        public var symbol: String {
            switch self {
            case .sunny: "sun.max.fill"; case .partlyCloudy: "cloud.sun.fill"; case .cloudy: "cloud.fill"
            case .rainy: "cloud.rain.fill"; case .foggy: "cloud.fog.fill"; case .rainbow: "rainbow"
            }
        }
    }

    public struct SkyCheckEntry: Identifiable, Equatable, Sendable {
        public let id, date, primary, energy: String
        public init(id: String, date: String, primary: String, energy: String) {
            self.id = id; self.date = date; self.primary = primary; self.energy = energy
        }
    }

    nonisolated static let maxPromises = 12
    nonisolated static let maxSkyHistory = 7
    nonisolated static let maxTextLength = 300

    public private(set) var openPromises: [PromiseItem] = []
    public private(set) var recentPromises: [PromiseItem] = []
    public private(set) var skyHistory: [SkyCheckEntry] = []
    public private(set) var promisesState: CompanionLoadState = .idle
    public private(set) var skyHistoryState: CompanionLoadState = .idle
    public private(set) var isSavingSkyCheck = false
    public private(set) var skyCheckError: String?

    @ObservationIgnored private let api: FerniAPI
    @ObservationIgnored private var generation = 0

    public init(api: FerniAPI) { self.api = api }

    public func refresh() async {
        let asked = generation
        if promisesState == .idle { promisesState = .loading }
        if skyHistoryState == .idle { skyHistoryState = .loading }
        let api = self.api
        async let pRes = Self.load(api, path: "/api/promises")
        async let sRes = Self.load(api, path: "/api/sky-check/history", query: [URLQueryItem(name: "days", value: "7")])
        let (pResult, sResult) = await (pRes, sRes)
        guard asked == generation else { return }

        switch pResult {
        case .success(let data):
            if let parsed = Self.parsePromises(data) {
                openPromises = parsed.open; recentPromises = parsed.recent; promisesState = .loaded
            } else {
                promisesState = .failed
            }
        case .failure(FerniAPIError.status(404)):
            openPromises = []; recentPromises = []; promisesState = .unavailable
        case .failure:
            promisesState = .failed
        }
        if case .success(let data) = sResult, let parsed = Self.parseSkyHistory(data) {
            skyHistory = parsed; skyHistoryState = .loaded
        } else {
            skyHistoryState = .failed
        }
    }

    /// Saves a Sky Check and optimistically prepends it to bypass the 60 s GET cache.
    @discardableResult
    public func recordSkyCheck(primary: SkyWeather, energy: String = "medium", now: Date = Date()) async -> Bool {
        struct Weather: Encodable, Sendable { let primary, energy: String }
        struct Body: Encodable, Sendable { let weather: Weather }
        let asked = generation
        isSavingSkyCheck = true; skyCheckError = nil
        defer { isSavingSkyCheck = false }
        do {
            _ = try await api.data("/api/sky-check", method: "POST", json: Body(weather: Weather(primary: primary.rawValue, energy: energy)))
            guard asked == generation else { return false }
            let iso = ISO8601DateFormatter().string(from: now)
            skyHistory = Array(([SkyCheckEntry(id: "saved-\(iso)", date: iso, primary: primary.rawValue, energy: energy)] + skyHistory).prefix(Self.maxSkyHistory))
            skyHistoryState = .loaded
            return true
        } catch {
            guard asked == generation else { return false }
            skyCheckError = "Couldn't save your check-in right now. Try again in a moment."
            return false
        }
    }

    public func reset() {
        generation += 1
        openPromises = []; recentPromises = []; skyHistory = []
        promisesState = .idle; skyHistoryState = .idle
        isSavingSkyCheck = false; skyCheckError = nil
    }

    nonisolated private static func load(_ api: FerniAPI, path: String, query: [URLQueryItem] = []) async -> Result<Data, Error> {
        do { return .success(try await api.data(path, query: query)) } catch { return .failure(error) }
    }

    nonisolated static func parsePromises(_ data: Data) -> (open: [PromiseItem], recent: [PromiseItem])? {
        struct Wire: Decodable { let open, recent: [PromiseItem]? }
        guard let wire = try? JSONDecoder().decode(Wire.self, from: data) else { return nil }
        func clean(_ items: [PromiseItem]?) -> [PromiseItem] {
            Array((items ?? []).compactMap { row -> PromiseItem? in
                let id = row.id.trimmingCharacters(in: .whitespacesAndNewlines)
                let text = row.text.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !id.isEmpty, !text.isEmpty, text.count <= maxTextLength else { return nil }
                return PromiseItem(id: id, kind: row.kind, text: text, status: row.status, dueAt: row.dueAt, waitingOnYou: row.waitingOnYou)
            }.prefix(maxPromises))
        }
        return (clean(wire.open), clean(wire.recent))
    }

    nonisolated static func parseSkyHistory(_ data: Data) -> [SkyCheckEntry]? {
        struct WeatherWire: Decodable { let primary, energy: String }
        struct RowWire: Decodable { let date: String; let weather: WeatherWire }
        struct Envelope: Decodable { let history: [RowWire]? }
        guard let wire = try? JSONDecoder().decode(Envelope.self, from: data) else { return nil }
        return Array((wire.history ?? []).enumerated().compactMap { idx, row -> SkyCheckEntry? in
            let primary = row.weather.primary.trimmingCharacters(in: .whitespacesAndNewlines)
            let energy = row.weather.energy.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !primary.isEmpty, !energy.isEmpty else { return nil }
            return SkyCheckEntry(id: "\(row.date)-\(idx)", date: row.date, primary: primary, energy: energy)
        }.prefix(maxSkyHistory))
    }
}
