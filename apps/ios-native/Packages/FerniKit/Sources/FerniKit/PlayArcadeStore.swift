import Foundation
import Observation

/// A game available to play with Ferni, matching `GET /api/games` and the web catalog.
public struct PlayGame: Identifiable, Equatable, Codable, Sendable {
    public enum Category: String, CaseIterable, Codable, Sendable {
        case music, text, reflection, library
        public var title: String {
            switch self {
            case .music: "Music"
            case .text: "Word & Play"
            case .reflection: "Reflection"
            case .library: "Library"
            }
        }
    }

    public let id: String
    public let name: String
    public let description: String
    public let category: Category
    public let difficulty: String?
    public let duration: String?
    public let requiresSpotify: Bool?
    public let isNew: Bool?

    public init(
        id: String, name: String, description: String, category: Category,
        difficulty: String? = nil, duration: String? = nil,
        requiresSpotify: Bool? = nil, isNew: Bool? = nil
    ) {
        self.id = id; self.name = name; self.description = description; self.category = category
        self.difficulty = difficulty; self.duration = duration
        self.requiresSpotify = requiresSpotify; self.isNew = isNew
    }

    /// Mirrors `game-picker.ui.ts`: text and reflection games send `text_game_start_request`.
    public var isTextGame: Bool { category == .text || category == .reflection }

    /// Curated 19-game offline fallback matching the web game picker catalog.
    public static let curatedCatalog: [PlayGame] = [
        PlayGame(id: "name-that-tune", name: "Name That Tune", description: "Guess the track from quick melodic clues.", category: .music, difficulty: "Medium", duration: "5 min", requiresSpotify: true),
        PlayGame(id: "one-word-song", name: "One Word Song", description: "Pick a single word and trade songs it sparks.", category: .music, difficulty: "Easy", duration: "5 min"),
        PlayGame(id: "desert-island-discs", name: "Desert Island Discs", description: "Build your five-song soundtrack with Ferni.", category: .music, difficulty: "Easy", duration: "8 min"),
        PlayGame(id: "this-or-that", name: "This or That", description: "Rapid-fire music picks to map your taste.", category: .music, difficulty: "Easy", duration: "4 min"),
        PlayGame(id: "mood-dj-challenge", name: "Mood DJ Challenge", description: "Co-create a playlist for right now.", category: .music, difficulty: "Easy", duration: "6 min", requiresSpotify: true),
        PlayGame(id: "finish-the-lyric", name: "Finish the Lyric", description: "Complete iconic chorus lines together.", category: .music, difficulty: "Medium", duration: "5 min"),
        PlayGame(id: "decade-challenge", name: "Decade Challenge", description: "Travel through eras of favorite songs.", category: .music, difficulty: "Medium", duration: "6 min"),
        PlayGame(id: "tic-tac-toe", name: "Tic-Tac-Toe", description: "Classic quick-fire strategy by voice.", category: .text, difficulty: "Easy", duration: "3 min"),
        PlayGame(id: "20-questions", name: "20 Questions", description: "Think of anything and see if Ferni finds it.", category: .text, difficulty: "Medium", duration: "6 min"),
        PlayGame(id: "word-association", name: "Word Association", description: "Bounce ideas back and forth at your pace.", category: .text, difficulty: "Easy", duration: "4 min"),
        PlayGame(id: "would-you-rather", name: "Would You Rather", description: "Playful dilemmas that spark good laughs.", category: .text, difficulty: "Easy", duration: "5 min"),
        PlayGame(id: "story-builder", name: "Story Builder", description: "Take turns inventing a short story together.", category: .text, difficulty: "Easy", duration: "7 min"),
        PlayGame(id: "one-word-checkin", name: "One-Word Check-In", description: "Name today in a single honest word.", category: .reflection, difficulty: "Easy", duration: "2 min"),
        PlayGame(id: "three-word-day", name: "Three-Word Day", description: "Capture the arc of your day in three words.", category: .reflection, difficulty: "Easy", duration: "3 min"),
        PlayGame(id: "tiny-win-tracker", name: "Tiny Win Tracker", description: "Spot one small thing that went right.", category: .reflection, difficulty: "Easy", duration: "3 min"),
        PlayGame(id: "emoji-story", name: "Symbol Story", description: "Turn three feelings into a quick reflection.", category: .reflection, difficulty: "Easy", duration: "4 min"),
        PlayGame(id: "fortune-cookie", name: "Fortune Cookie", description: "Crack open a warm prompt for the day.", category: .reflection, difficulty: "Easy", duration: "2 min"),
        PlayGame(id: "headline-writer", name: "Headline Writer", description: "Write the front-page headline of your week.", category: .reflection, difficulty: "Easy", duration: "4 min"),
        PlayGame(id: "values-card-sort", name: "Values Card Sort", description: "Explore what matters most this season.", category: .reflection, difficulty: "Medium", duration: "6 min"),
    ]
}

/// Summary stats from `GET /api/games/stats`.
public struct PlayGameStats: Equatable, Codable, Sendable {
    public let gamesPlayed: Int
    public let totalScore: Int
    public let currentStreak: Int
    public let bestStreak: Int
    public let favoriteGame: String?
    public let lastPlayed: String?

    public init(gamesPlayed: Int = 0, totalScore: Int = 0, currentStreak: Int = 0, bestStreak: Int = 0, favoriteGame: String? = nil, lastPlayed: String? = nil) {
        self.gamesPlayed = gamesPlayed; self.totalScore = totalScore
        self.currentStreak = currentStreak; self.bestStreak = bestStreak
        self.favoriteGame = favoriteGame; self.lastPlayed = lastPlayed
    }
}

/// Canonical daily ritual supported by `POST /api/rituals/:id/complete`.
public struct DailyRitualCard: Identifiable, Equatable, Sendable {
    public let id: String
    public let title: String
    public let subtitle: String
    public var currentStreak: Int
    public var completedToday: Bool

    public init(id: String, title: String, subtitle: String, currentStreak: Int = 0, completedToday: Bool = false) {
        self.id = id; self.title = title; self.subtitle = subtitle
        self.currentStreak = currentStreak; self.completedToday = completedToday
    }

    public static let defaults: [DailyRitualCard] = [
        DailyRitualCard(id: "ferni-sky-check", title: "Sky Check", subtitle: "Notice your inner weather with Ferni"),
        DailyRitualCard(id: "nayan-morning-stillness", title: "Morning Stillness", subtitle: "One quiet minute before the rush"),
        DailyRitualCard(id: "maya-habit-heartbeat", title: "Habit Heartbeat", subtitle: "Check in on one small promise"),
        DailyRitualCard(id: "jordan-todays-chapter", title: "Today's Chapter", subtitle: "Name what matters most today"),
    ]
}

/// Unlocked milestone from `GET /api/milestones`.
public struct PlayMilestone: Identifiable, Equatable, Codable, Sendable {
    public let id: String
    public let unlockedAt: String?
    public let celebrated: Bool?
    public let progress: Double?

    public init(id: String, unlockedAt: String? = nil, celebrated: Bool? = nil, progress: Double? = nil) {
        self.id = id; self.unlockedAt = unlockedAt; self.celebrated = celebrated; self.progress = progress
    }
}

/// Backend-backed store for the iOS Play & Daily Spark Arcade (`#5383`).
/// Uses generation tokens so `reset()` on sign-out or account change drops stale responses.
@MainActor
@Observable
public final class PlayArcadeStore {
    public private(set) var games: [PlayGame] = PlayGame.curatedCatalog
    public private(set) var stats = PlayGameStats()
    public private(set) var rituals: [DailyRitualCard] = DailyRitualCard.defaults
    public private(set) var milestones: [PlayMilestone] = []
    public private(set) var totalRitualDays = 0
    public private(set) var longestRitualStreak = 0
    public private(set) var isLoading = false
    public private(set) var notice: String?

    @ObservationIgnored private let api: FerniAPI
    @ObservationIgnored private let todayISO: @Sendable () -> String
    @ObservationIgnored private var generation = 0

    public init(api: FerniAPI, todayISO: @escaping @Sendable () -> String = { Self.utcDayString(Date()) }) {
        self.api = api
        self.todayISO = todayISO
    }

    /// Loads games, stats, rituals, and milestones independently so a partial error keeps loaded sections usable.
    public func refresh() async {
        let token = generation
        isLoading = true
        notice = nil
        defer { if generation == token { isLoading = false } }

        async let gamesRes = fetchGames()
        async let statsRes = fetchStats()
        async let ritualsRes = fetchRituals()
        async let milestonesRes = fetchMilestones()
        let (loadedGames, loadedStats, loadedRituals, loadedMilestones) = await (gamesRes, statsRes, ritualsRes, milestonesRes)
        guard generation == token else { return }

        if let loadedGames, !loadedGames.isEmpty { games = Self.mergeWithCurated(loadedGames) }
        if let loadedStats { stats = loadedStats }
        if let loadedRituals { applyRituals(loadedRituals) }
        if let loadedMilestones { milestones = loadedMilestones }
    }

    /// Completes a known daily ritual via `POST /api/rituals/:id/complete` and updates local state.
    @discardableResult
    public func completeRitual(id: String) async -> Bool {
        let trimmed = id.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              let encoded = trimmed.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else { return false }
        let token = generation
        struct EmptyBody: Encodable, Sendable {}
        struct CompleteResponse: Decodable { let success: Bool?; let streak: Int? }
        do {
            let data = try await api.data("api/rituals/\(encoded)/complete", method: "POST", json: EmptyBody())
            guard generation == token else { return false }
            let decoded = try? JSONDecoder().decode(CompleteResponse.self, from: data)
            if let idx = rituals.firstIndex(where: { $0.id == trimmed }) {
                rituals[idx].completedToday = true
                rituals[idx].currentStreak = decoded?.streak.map { max(rituals[idx].currentStreak, $0) } ?? (rituals[idx].currentStreak + 1)
            }
            notice = nil
            return decoded?.success ?? true
        } catch {
            if generation == token { notice = "Couldn't save that check-in just now." }
            return false
        }
    }

    /// Clears all per-user data and invalidates any in-flight requests (sign-out / account switch).
    public func reset() {
        generation += 1
        games = PlayGame.curatedCatalog
        stats = PlayGameStats()
        rituals = DailyRitualCard.defaults
        milestones = []
        totalRitualDays = 0
        longestRitualStreak = 0
        isLoading = false
        notice = nil
    }

    private func fetchGames() async -> [PlayGame]? {
        struct Res: Decodable { let games: [PlayGame]? }
        return (try? await api.data("api/games")).flatMap { try? JSONDecoder().decode(Res.self, from: $0).games }
    }

    private func fetchStats() async -> PlayGameStats? {
        struct Res: Decodable { let stats: PlayGameStats? }
        return (try? await api.data("api/games/stats")).flatMap { try? JSONDecoder().decode(Res.self, from: $0).stats }
    }

    private struct RitualsResponse: Decodable {
        struct StreakItem: Decodable { let ritualId: String; let currentStreak: Int?; let lastCompletedAt: String? }
        struct RitualStats: Decodable { let totalRitualDays: Int?; let longestOverallStreak: Int? }
        let streaks: [StreakItem]?
        let stats: RitualStats?
    }

    private func fetchRituals() async -> RitualsResponse? {
        (try? await api.data("api/rituals")).flatMap { try? JSONDecoder().decode(RitualsResponse.self, from: $0) }
    }

    private func fetchMilestones() async -> [PlayMilestone]? {
        struct Res: Decodable { let milestones: [PlayMilestone]? }
        return (try? await api.data("api/milestones")).flatMap { try? JSONDecoder().decode(Res.self, from: $0).milestones }
    }

    private func applyRituals(_ response: RitualsResponse) {
        let today = todayISO()
        let byID = Dictionary(uniqueKeysWithValues: (response.streaks ?? []).map { ($0.ritualId, $0) })
        rituals = DailyRitualCard.defaults.map { card in
            var copy = card
            if let item = byID[card.id] {
                copy.currentStreak = max(0, item.currentStreak ?? 0)
                if let completed = item.lastCompletedAt, completed.count >= 10 {
                    copy.completedToday = String(completed.prefix(10)) == today
                }
            }
            return copy
        }
        totalRitualDays = max(0, response.stats?.totalRitualDays ?? 0)
        longestRitualStreak = max(0, response.stats?.longestOverallStreak ?? 0)
    }

    private static func mergeWithCurated(_ serverGames: [PlayGame]) -> [PlayGame] {
        var seen = Set(serverGames.map(\.id))
        return serverGames + PlayGame.curatedCatalog.filter { seen.insert($0.id).inserted }
    }

    private static func utcDayString(_ date: Date) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withFullDate]
        f.timeZone = TimeZone(secondsFromGMT: 0)
        return f.string(from: date)
    }
}
