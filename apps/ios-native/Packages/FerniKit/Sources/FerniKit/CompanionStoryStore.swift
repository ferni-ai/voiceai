import Foundation

/// Live state for the "Our Story" companion surface (#5380):
/// - `GET /api/relationship/progress` (relationship chapter & streak)
/// - `GET /api/conversations?limit=15` (The Chronicle)
/// - `GET /api/journal/growth` (auto-detected growth moments)
///
/// In-app only, cleared immediately on Memory Lock or account change.
@MainActor
@Observable
public final class CompanionStoryStore {
    public struct RelationshipChapter: Equatable, Sendable {
        public let stage: String
        public let progress: Int
        public let totalConversations: Int
        public let currentStreak: Int
        public let requirement: String?

        public init(stage: String, progress: Int, totalConversations: Int, currentStreak: Int, requirement: String?) {
            self.stage = stage; self.progress = progress
            self.totalConversations = totalConversations; self.currentStreak = currentStreak
            self.requirement = requirement
        }

        public var stageLabel: String {
            switch stage {
            case "first-meeting": "First meeting"
            case "getting-started": "Getting started"
            case "building-trust": "Building trust"
            case "established": "Established"
            case "deep-partnership": "Deep partnership"
            default: "Our story"
            }
        }
    }

    public struct ConversationEntry: Identifiable, Equatable, Sendable {
        public let id: String
        public let date: String
        public let personaId: String
        public let personaName: String
        public let durationMinutes: Int
        public let summary: String?
        public let topics: [String]

        public init(id: String, date: String, personaId: String, personaName: String,
                    durationMinutes: Int, summary: String?, topics: [String]) {
            self.id = id; self.date = date; self.personaId = personaId; self.personaName = personaName
            self.durationMinutes = durationMinutes; self.summary = summary; self.topics = topics
        }
    }

    public struct GrowthEntry: Identifiable, Equatable, Sendable {
        public let id: String
        public let date: String
        public let title: String
        public let content: String
        public let type: String

        public init(id: String, date: String, title: String, content: String, type: String) {
            self.id = id; self.date = date; self.title = title; self.content = content; self.type = type
        }
    }

    nonisolated static let maxConversations = 15
    nonisolated static let maxGrowthEntries = 10
    nonisolated static let maxTextLength = 500

    public private(set) var chapter: RelationshipChapter?
    public private(set) var conversations: [ConversationEntry] = []
    public private(set) var growthEntries: [GrowthEntry] = []

    @ObservationIgnored private let api: FerniAPI
    @ObservationIgnored private var generation = 0

    public init(api: FerniAPI) { self.api = api }

    public func refresh() async {
        let asked = generation
        async let relData: Data? = try? api.data("/api/relationship/progress")
        async let convData: Data? = try? api.data("/api/conversations", query: [URLQueryItem(name: "limit", value: "15")])
        async let growthData: Data? = try? api.data("/api/journal/growth")
        let (rData, cData, gData) = await (relData, convData, growthData)
        guard asked == generation else { return }
        chapter = rData.flatMap(Self.parseRelationship)
        conversations = cData.flatMap(Self.parseConversations) ?? []
        growthEntries = gData.flatMap(Self.parseGrowth) ?? []
    }

    public func reset() {
        generation += 1
        chapter = nil
        conversations = []
        growthEntries = []
    }

    nonisolated static func parseRelationship(_ data: Data) -> RelationshipChapter? {
        struct Metrics: Decodable { let totalConversations: Int?; let currentStreak: Int? }
        struct Wire: Decodable { let stage: String; let progress: Int?; let requirement: String?; let metrics: Metrics? }
        guard let wire = try? JSONDecoder().decode(Wire.self, from: data) else { return nil }
        let stage = wire.stage.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !stage.isEmpty else { return nil }
        return RelationshipChapter(
            stage: stage,
            progress: min(100, max(0, wire.progress ?? 0)),
            totalConversations: max(0, wire.metrics?.totalConversations ?? 0),
            currentStreak: max(0, wire.metrics?.currentStreak ?? 0),
            requirement: wire.requirement?.trimmingCharacters(in: .whitespacesAndNewlines)
        )
    }

    nonisolated static func parseConversations(_ data: Data) -> [ConversationEntry]? {
        struct SessionWire: Decodable {
            let id: String; let date: String; let personaId: String; let personaName: String
            let duration: Double?; let summary: String?; let topicsDiscussed: [String]?
        }
        struct Wire: Decodable { let sessions: [SessionWire]? }
        guard let wire = try? JSONDecoder().decode(Wire.self, from: data) else { return nil }
        return Array((wire.sessions ?? []).compactMap { s -> ConversationEntry? in
            let id = s.id.trimmingCharacters(in: .whitespacesAndNewlines)
            let name = s.personaName.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !id.isEmpty, !name.isEmpty else { return nil }
            let summary = s.summary.flatMap { raw -> String? in
                let t = raw.trimmingCharacters(in: .whitespacesAndNewlines)
                return (!t.isEmpty && t.count <= maxTextLength) ? t : nil
            }
            let topics = Array((s.topicsDiscussed ?? [])
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty && $0.count <= 80 }
                .prefix(4))
            return ConversationEntry(
                id: id, date: s.date, personaId: s.personaId, personaName: name,
                durationMinutes: max(0, Int((s.duration ?? 0).rounded())),
                summary: summary, topics: topics
            )
        }.prefix(maxConversations))
    }

    nonisolated static func parseGrowth(_ data: Data) -> [GrowthEntry]? {
        struct EntryWire: Decodable { let id: String; let date: String; let title: String; let content: String; let type: String? }
        struct Wire: Decodable { let entries: [EntryWire]? }
        guard let wire = try? JSONDecoder().decode(Wire.self, from: data) else { return nil }
        return Array((wire.entries ?? []).compactMap { e -> GrowthEntry? in
            let id = e.id.trimmingCharacters(in: .whitespacesAndNewlines)
            let title = e.title.trimmingCharacters(in: .whitespacesAndNewlines)
            let content = e.content.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !id.isEmpty, !title.isEmpty, !content.isEmpty, content.count <= maxTextLength else { return nil }
            return GrowthEntry(id: id, date: e.date, title: title, content: content, type: e.type ?? "insight")
        }.prefix(maxGrowthEntries))
    }
}
