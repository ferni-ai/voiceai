import Foundation
import Observation

/// Live store for **Our Story** (`GET /api/relationship/progress`, `/api/conversations`, `/api/journal/growth`).
/// In-app only; cleared on Memory Lock/account change; surfaces errors instead of fake empty states.
@MainActor
@Observable
public final class CompanionStoryStore {
    public struct RelationshipChapter: Equatable, Sendable {
        public let stage: String
        public let progress, totalConversations, currentStreak: Int
        public let requirement: String?
        public init(stage: String, progress: Int, totalConversations: Int, currentStreak: Int, requirement: String?) {
            self.stage = stage; self.progress = progress
            self.totalConversations = totalConversations; self.currentStreak = currentStreak
            self.requirement = requirement
        }
        public var stageLabel: String {
            switch stage {
            case "first-meeting": "First meeting"; case "getting-started": "Getting started"
            case "building-trust": "Building trust"; case "established": "Established"
            case "deep-partnership": "Deep partnership"; default: "Our story"
            }
        }
    }

    public struct ConversationEntry: Identifiable, Equatable, Sendable {
        public let id, date, personaId, personaName: String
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
        public let id, date, title, content, type: String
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
    public private(set) var relationshipState: CompanionLoadState = .idle
    public private(set) var conversationsState: CompanionLoadState = .idle
    public private(set) var growthState: CompanionLoadState = .idle

    @ObservationIgnored private let api: FerniAPI
    @ObservationIgnored private var generation = 0

    public init(api: FerniAPI) { self.api = api }

    public func refresh() async {
        let asked = generation
        if relationshipState == .idle { relationshipState = .loading }
        if conversationsState == .idle { conversationsState = .loading }
        if growthState == .idle { growthState = .loading }
        let api = self.api
        async let rRes = Self.load(api, path: "/api/relationship/progress")
        async let cRes = Self.load(api, path: "/api/conversations", query: [URLQueryItem(name: "limit", value: "15")])
        async let gRes = Self.load(api, path: "/api/journal/growth")
        let (rResult, cResult, gResult) = await (rRes, cRes, gRes)
        guard asked == generation else { return }

        if case .success(let data) = rResult, let parsed = Self.parseRelationship(data) {
            chapter = parsed; relationshipState = .loaded
        } else { relationshipState = .failed }
        if case .success(let data) = cResult, let parsed = Self.parseConversations(data) {
            conversations = parsed; conversationsState = .loaded
        } else { conversationsState = .failed }
        if case .success(let data) = gResult, let parsed = Self.parseGrowth(data) {
            growthEntries = parsed; growthState = .loaded
        } else { growthState = .failed }
    }

    public func reset() {
        generation += 1
        chapter = nil; conversations = []; growthEntries = []
        relationshipState = .idle; conversationsState = .idle; growthState = .idle
    }

    nonisolated private static func load(_ api: FerniAPI, path: String, query: [URLQueryItem] = []) async -> Result<Data, Error> {
        do { return .success(try await api.data(path, query: query)) } catch { return .failure(error) }
    }

    nonisolated static func parseRelationship(_ data: Data) -> RelationshipChapter? {
        struct Metrics: Decodable { let totalConversations, currentStreak: Int? }
        struct Wire: Decodable { let stage: String; let progress: Int?; let requirement: String?; let metrics: Metrics? }
        guard let wire = try? JSONDecoder().decode(Wire.self, from: data) else { return nil }
        let stage = wire.stage.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !stage.isEmpty else { return nil }
        return RelationshipChapter(
            stage: stage, progress: min(100, max(0, wire.progress ?? 0)),
            totalConversations: max(0, wire.metrics?.totalConversations ?? 0),
            currentStreak: max(0, wire.metrics?.currentStreak ?? 0),
            requirement: wire.requirement?.trimmingCharacters(in: .whitespacesAndNewlines)
        )
    }

    nonisolated static func parseConversations(_ data: Data) -> [ConversationEntry]? {
        struct SessionWire: Decodable {
            let id, date, personaId, personaName: String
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
            let topics = Array((s.topicsDiscussed ?? []).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty && $0.count <= 80 }.prefix(4))
            return ConversationEntry(id: id, date: s.date, personaId: s.personaId, personaName: name,
                                     durationMinutes: max(0, Int((s.duration ?? 0).rounded())), summary: summary, topics: topics)
        }.prefix(maxConversations))
    }

    nonisolated static func parseGrowth(_ data: Data) -> [GrowthEntry]? {
        struct EntryWire: Decodable { let id, date, title, content: String; let type: String? }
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
