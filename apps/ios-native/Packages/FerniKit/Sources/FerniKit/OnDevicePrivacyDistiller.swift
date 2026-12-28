import Foundation
import Observation

/// Category assigned locally on-device when distilling a note, thought, or voice memo.
public enum DistilledNoteKind: String, CaseIterable, Codable, Equatable, Sendable {
    case promise
    case rehearsal
    case energy
    case reflection
}

/// Coarse non-clinical emotional valence inferred locally on-device.
public enum CoarseValence: String, Codable, Equatable, Sendable {
    case bright, steady, stretched
}

/// Local distilled summary produced strictly on-device.
/// Strips URLs, email addresses, currency figures, and phone numbers locally and stays
/// strictly on-device (never transmitted off-device in this release).
public struct DistilledContextEnvelope: Identifiable, Codable, Equatable, Sendable {
    public let id: String
    public let kind: DistilledNoteKind
    public let valence: CoarseValence
    public let topicTags: [String]
    public let redactedSnippet: String
    public let createdAtMs: Int64

    public init(
        id: String,
        kind: DistilledNoteKind,
        valence: CoarseValence,
        topicTags: [String],
        redactedSnippet: String,
        createdAtMs: Int64
    ) {
        self.id = id
        self.kind = kind
        self.valence = valence
        self.topicTags = topicTags
        self.redactedSnippet = redactedSnippet
        self.createdAtMs = createdAtMs
    }
}

/// Protocol for on-device private context distillation (implemented deterministically
/// and extensible by an Apple Foundation Models adapter without ever transmitting raw text).
public protocol OnDeviceDistiller: Sendable {
    func distill(rawText: String, id: String, nowMs: Int64) -> DistilledContextEnvelope?
}

/// Deterministic zero-network on-device privacy distiller (`#5383`).
/// Strips emails, phone numbers, URLs, and currency amounts before summarizing,
/// and classifies intent strictly via whole-word matching (never substrings).
public struct DeterministicOnDeviceDistiller: OnDeviceDistiller {
    public static let maxSnippetChars = 160

    private static let promiseWords: Set<String> = [
        "promise", "commit", "committed", "deliver", "deadline", "follow", "remind", "send", "call", "tomorrow", "friday",
    ]
    private static let rehearsalWords: Set<String> = [
        "rehearse", "practice", "conversation", "negotiate", "boundary", "feedback", "salary", "pitch", "apologize", "hard",
    ]
    private static let energyWords: Set<String> = [
        "sleep", "tired", "exhausted", "rest", "walk", "run", "workout", "energy", "focus", "burned", "overwhelmed",
    ]
    private static let brightWords: Set<String> = [
        "excited", "grateful", "proud", "energized", "happy", "glad", "calm", "clear", "ready", "good",
    ]
    private static let stretchedWords: Set<String> = [
        "stressed", "anxious", "exhausted", "overwhelmed", "stuck", "worried", "tense", "nervous", "drained", "tired",
    ]
    private static let topicVocabulary: [String: Set<String>] = [
        "work": ["work", "meeting", "team", "manager", "project", "deadline", "launch", "review"],
        "relationships": ["family", "friend", "partner", "mom", "dad", "sister", "brother", "boundary"],
        "health": ["sleep", "walk", "run", "workout", "rest", "energy", "breath", "water"],
        "decisions": ["decide", "decision", "offer", "choice", "tradeoff", "plan", "commit"],
    ]

    public init() {}

    public func distill(rawText: String, id: String = UUID().uuidString, nowMs: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> DistilledContextEnvelope? {
        let trimmed = rawText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }

        let redacted = Self.redactPII(trimmed)
        let tokens = Self.wholeWords(redacted)
        let kind = Self.classifyKind(tokens: tokens)
        let valence = Self.classifyValence(tokens: tokens)
        let tags = Self.extractTopics(tokens: tokens)
        let compact = Self.collapseWhitespace(redacted)
        let snippet = String(compact.prefix(Self.maxSnippetChars))
        return DistilledContextEnvelope(
            id: id,
            kind: kind,
            valence: valence,
            topicTags: tags,
            redactedSnippet: snippet,
            createdAtMs: nowMs
        )
    }

    /// Strips URLs, emails, currency amounts, and phone numbers (including extensions and 7-digit local numbers)
    /// before any snippet is kept on-device. Currency runs before phone matching so large figures become `[amount]`.
    public static func redactPII(_ text: String) -> String {
        let patterns: [(String, String)] = [
            (#"(?:https?://\S+|www\.\S+)"#, "[link]"),
            (#"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"#, "[email]"),
            (#"(?:[$€£¥]\s?\d[\d,.]*(?:\s?[kKmMbB])?|\b(?:USD|EUR|GBP|CAD|AUD)\s?\d[\d,.]*(?:\s?[kKmMbB])?|\b\d[\d,.]*\s?(?:USD|EUR|GBP|CAD|AUD)\b)"#, "[amount]"),
            (#"(?:\(\d{3}\)\s?\d{3}[\s.-]?\d{4}|\+?\d[\d\s().-]{5,}\d)(?:\s*(?:ext\.?|x)\s*\d{1,6})?"#, "[number]"),
        ]
        var output = text
        for (pattern, replacement) in patterns {
            if let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) {
                let range = NSRange(output.startIndex..., in: output)
                output = regex.stringByReplacingMatches(in: output, options: [], range: range, withTemplate: replacement)
            }
        }
        return output
    }

    public static func wholeWords(_ text: String) -> Set<String> {
        let lowered = text.lowercased()
        let parts = lowered.split { !($0.isLetter || $0.isNumber) }
        return Set(parts.map(String.init).filter { !$0.isEmpty })
    }

    private static func classifyKind(tokens: Set<String>) -> DistilledNoteKind {
        let rehearsalScore = tokens.intersection(rehearsalWords).count
        let promiseScore = tokens.intersection(promiseWords).count
        let energyScore = tokens.intersection(energyWords).count
        if rehearsalScore > 0 && rehearsalScore >= promiseScore && rehearsalScore >= energyScore { return .rehearsal }
        if promiseScore > 0 && promiseScore >= energyScore { return .promise }
        if energyScore > 0 { return .energy }
        return .reflection
    }

    private static func classifyValence(tokens: Set<String>) -> CoarseValence {
        let stretched = tokens.intersection(stretchedWords).count
        let bright = tokens.intersection(brightWords).count
        if stretched > bright { return .stretched }
        if bright > stretched { return .bright }
        return .steady
    }

    private static func extractTopics(tokens: Set<String>) -> [String] {
        topicVocabulary.keys.sorted().filter { key in
            guard let words = topicVocabulary[key] else { return false }
            return !tokens.isDisjoint(with: words)
        }
    }

    private static func collapseWhitespace(_ text: String) -> String {
        text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }
}

/// Focus mode posture adapted via iOS `SetFocusFilterIntent` (`#5383`).
public enum FerniFocusPosture: String, CaseIterable, Codable, Equatable, Sendable {
    case personal
    case work
    case sleep
    case quiet

    public var allowsPlayfulCues: Bool {
        self == .personal
    }

    public var prefersBriefReplies: Bool {
        self == .work || self == .sleep || self == .quiet
    }

    public var summaryLabel: String {
        switch self {
        case .personal: "Warm and open"
        case .work: "Focused and concise"
        case .sleep: "Quiet wind-down"
        case .quiet: "Calm and minimal"
        }
    }

    /// Always forces `.quiet` during or right after a crisis regardless of Focus setting.
    public func effective(hadCrisis: Bool) -> FerniFocusPosture {
        hadCrisis ? .quiet : self
    }
}

/// Non-PII Focus Filter posture store backed by `UserDefaults`.
public struct FocusFilterPostureStore: Sendable {
    public static let storageKey = "ferni.focus.posture.v1"
    private let suiteName: String?

    public init(suiteName: String? = nil) {
        self.suiteName = suiteName
    }

    public func save(_ posture: FerniFocusPosture, hadCrisis: Bool) {
        let effective = posture.effective(hadCrisis: hadCrisis)
        defaults.set(effective.rawValue, forKey: Self.storageKey)
    }

    public func load(hadCrisis: Bool) -> FerniFocusPosture {
        if hadCrisis { return .quiet }
        guard let raw = defaults.string(forKey: Self.storageKey),
              let parsed = FerniFocusPosture(rawValue: raw) else {
            return .personal
        }
        return parsed
    }

    /// Resolves whether playful cues (avatar quirks, playful prompts) should run under the active Focus posture.
    public func playfulCuesAllowed(playDelightEnabled: Bool, hadCrisis: Bool) -> Bool {
        guard playDelightEnabled, !hadCrisis else { return false }
        return load(hadCrisis: hadCrisis).allowsPlayfulCues
    }

    public func clear() {
        defaults.removeObject(forKey: Self.storageKey)
    }

    private var defaults: UserDefaults {
        if let suiteName, let suite = UserDefaults(suiteName: suiteName) { return suite }
        return .standard
    }
}

/// Offline-first voice-memo / thought triage queue (`#5383`).
/// Persists ONLY locally-distilled envelopes per account in `UserDefaults`,
/// caps queue depth at 25, and clears persisted data on drain, sign-out/forget, or crisis.
@MainActor
@Observable
public final class OfflineMemoTriageStore {
    public static let shared = OfflineMemoTriageStore()
    public static let maxQueuedItems = 25
    public nonisolated static let storageKeyPrefix = "ferni.offline.triage.v1."

    public private(set) var items: [DistilledContextEnvelope] = []
    public private(set) var activeUid: String?

    @ObservationIgnored private let distiller: any OnDeviceDistiller
    @ObservationIgnored private let nowMs: @Sendable () -> Int64
    @ObservationIgnored private let suiteName: String?

    public init(
        distiller: any OnDeviceDistiller = DeterministicOnDeviceDistiller(),
        nowMs: @escaping @Sendable () -> Int64 = { Int64(Date().timeIntervalSince1970 * 1000) },
        suiteName: String? = nil
    ) {
        self.distiller = distiller
        self.nowMs = nowMs
        self.suiteName = suiteName
    }

    public func useAccount(_ uid: String?) {
        let clean = uid?.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalized = (clean?.isEmpty == false) ? clean : nil
        if normalized != activeUid {
            activeUid = normalized
            items = normalized.map { Self.loadPersisted(forUid: $0, suiteName: suiteName) } ?? []
        }
    }

    @discardableResult
    public func capture(rawText: String, hadCrisis: Bool) -> DistilledContextEnvelope? {
        if hadCrisis {
            wipeAllPersisted()
            return nil
        }
        guard let uid = activeUid else {
            clear()
            return nil
        }
        guard let envelope = distiller.distill(rawText: rawText, id: UUID().uuidString, nowMs: nowMs()) else {
            return nil
        }
        items.append(envelope)
        if items.count > Self.maxQueuedItems {
            items.removeFirst(items.count - Self.maxQueuedItems)
        }
        persist(items, forUid: uid)
        return envelope
    }

    public func drainForSync(forUid uid: String?, hadCrisis: Bool) -> [DistilledContextEnvelope] {
        let clean = uid?.trimmingCharacters(in: .whitespacesAndNewlines)
        if hadCrisis {
            wipeAllPersisted()
            return []
        }
        guard let activeUid, let clean, !clean.isEmpty, clean == activeUid else {
            return []
        }
        let batch = items
        items = []
        Self.forgetPersisted(uid: activeUid, suiteName: suiteName)
        return batch
    }

    public func clear() {
        items = []
        if let activeUid {
            Self.forgetPersisted(uid: activeUid, suiteName: suiteName)
        }
    }

    /// Clears in-memory items/account binding and wipes every persisted per-account queue on disk,
    /// including after a cold restart when `activeUid == nil`.
    public func wipeAllPersisted() {
        items = []
        activeUid = nil
        Self.clearAllPersisted(suiteName: suiteName)
    }

    public func forget(uid: String) {
        let clean = uid.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return }
        Self.forgetPersisted(uid: clean, suiteName: suiteName)
        if activeUid == clean {
            items = []
            activeUid = nil
        }
    }

    /// Synchronous per-account wipe safe to call from sign-out / account-deletion cleanup paths.
    public nonisolated static func forgetPersisted(uid: String, suiteName: String? = nil) {
        let clean = uid.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return }
        defaults(for: suiteName).removeObject(forKey: storageKeyPrefix + clean)
    }

    /// Synchronous wipe of every persisted per-account triage queue on disk,
    /// even when no account is currently bound in memory.
    public nonisolated static func clearAllPersisted(suiteName: String? = nil) {
        let store = defaults(for: suiteName)
        for key in store.dictionaryRepresentation().keys where key.hasPrefix(storageKeyPrefix) {
            store.removeObject(forKey: key)
        }
    }

    private func persist(_ envelopes: [DistilledContextEnvelope], forUid uid: String) {
        let store = Self.defaults(for: suiteName)
        if envelopes.isEmpty {
            store.removeObject(forKey: Self.storageKeyPrefix + uid)
            return
        }
        if let data = try? JSONEncoder().encode(envelopes) {
            store.set(data, forKey: Self.storageKeyPrefix + uid)
        }
    }

    private static func loadPersisted(forUid uid: String, suiteName: String?) -> [DistilledContextEnvelope] {
        guard let data = defaults(for: suiteName).data(forKey: storageKeyPrefix + uid),
              let decoded = try? JSONDecoder().decode([DistilledContextEnvelope].self, from: data) else {
            return []
        }
        return Array(decoded.suffix(maxQueuedItems))
    }

    private nonisolated static func defaults(for suiteName: String?) -> UserDefaults {
        if let suiteName, let suite = UserDefaults(suiteName: suiteName) { return suite }
        return .standard
    }
}
