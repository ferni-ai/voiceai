import Foundation

/// Live state for the "Your World" companion surface (#5380):
/// - `GET /api/promises` (open follow-ups & recent completions)
/// - `GET /api/sky-check/history?days=7` & `POST /api/sky-check` (emotional weather)
///
/// In-app only, cleared immediately on Memory Lock or account change.
@MainActor
@Observable
public final class CompanionWorldStore {
    public struct PromiseItem: Identifiable, Equatable, Decodable, Sendable {
        public let id: String
        public let kind: String
        public let text: String
        public let status: String
        public let dueAt: String?
        public let waitingOnYou: Bool

        public init(id: String, kind: String, text: String, status: String, dueAt: String?, waitingOnYou: Bool) {
            self.id = id; self.kind = kind; self.text = text
            self.status = status; self.dueAt = dueAt; self.waitingOnYou = waitingOnYou
        }
    }

    public enum SkyWeather: String, CaseIterable, Identifiable, Codable, Sendable {
        case sunny
        case partlyCloudy = "partly-cloudy"
        case cloudy
        case rainy
        case foggy
        case rainbow

        public var id: String { rawValue }

        public var label: String {
            switch self {
            case .sunny: "Clear"
            case .partlyCloudy: "Partly clear"
            case .cloudy: "Overcast"
            case .rainy: "Rainy"
            case .foggy: "Foggy"
            case .rainbow: "Brightening"
            }
        }

        public var symbol: String {
            switch self {
            case .sunny: "sun.max.fill"
            case .partlyCloudy: "cloud.sun.fill"
            case .cloudy: "cloud.fill"
            case .rainy: "cloud.rain.fill"
            case .foggy: "cloud.fog.fill"
            case .rainbow: "rainbow"
            }
        }
    }

    public struct SkyCheckEntry: Identifiable, Equatable, Sendable {
        public let id: String
        public let date: String
        public let primary: String
        public let energy: String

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
    public private(set) var isSavingSkyCheck = false

    @ObservationIgnored private let api: FerniAPI
    @ObservationIgnored private var generation = 0

    public init(api: FerniAPI) { self.api = api }

    public func refresh() async {
        let asked = generation
        async let promisesData: Data? = try? api.data("/api/promises")
        async let skyData: Data? = try? api.data("/api/sky-check/history", query: [URLQueryItem(name: "days", value: "7")])
        let (pData, sData) = await (promisesData, skyData)
        guard asked == generation else { return }
        let parsedPromises = pData.flatMap(Self.parsePromises) ?? ([], [])
        openPromises = parsedPromises.open
        recentPromises = parsedPromises.recent
        skyHistory = sData.flatMap(Self.parseSkyHistory) ?? []
    }

    @discardableResult
    public func recordSkyCheck(primary: SkyWeather, energy: String = "medium") async -> Bool {
        struct WeatherPayload: Encodable, Sendable { let primary: String; let energy: String }
        struct Body: Encodable, Sendable { let weather: WeatherPayload }
        let asked = generation
        isSavingSkyCheck = true
        defer { isSavingSkyCheck = false }
        do {
            _ = try await api.data("/api/sky-check", method: "POST", json: Body(weather: WeatherPayload(primary: primary.rawValue, energy: energy)))
            guard asked == generation else { return false }
            await refresh()
            return true
        } catch {
            return false
        }
    }

    public func reset() {
        generation += 1
        openPromises = []
        recentPromises = []
        skyHistory = []
        isSavingSkyCheck = false
    }

    nonisolated static func parsePromises(_ data: Data) -> (open: [PromiseItem], recent: [PromiseItem])? {
        struct Wire: Decodable { let open: [PromiseItem]?; let recent: [PromiseItem]? }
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
        struct WeatherWire: Decodable { let primary: String; let energy: String }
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
