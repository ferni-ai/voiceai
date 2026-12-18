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

/// Privacy-safe summary produced strictly on-device.
/// Never carries raw calendar/journal text, email addresses, phone numbers, URLs, or currency figures.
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

    public func clear() {
        defaults.removeObject(forKey: Self.storageKey)
    }

    private var defaults: UserDefaults {
        if let suiteName, let suite = UserDefaults(suiteName: suiteName) { return suite }
        return .standard
    }
}

/// Offline-first voice-memo / thought triage queue (`#5383`).
/// Stores ONLY privacy-distilled envelopes in memory scoped to an authenticated `activeUid`,
/// caps queue depth at 25, and fail-closes immediately when signed out or in crisis.
@MainActor
@Observable
public final class OfflineMemoTriageStore {
    public static let shared = OfflineMemoTriageStore()
    public static let maxQueuedItems = 25

    public private(set) var items: [DistilledContextEnvelope] = []
    public private(set) var activeUid: String?

    @ObservationIgnored private let distiller: any OnDeviceDistiller
    @ObservationIgnored private let nowMs: @Sendable () -> Int64

    public init(
        distiller: any OnDeviceDistiller = DeterministicOnDeviceDistiller(),
        nowMs: @escaping @Sendable () -> Int64 = { Int64(Date().timeIntervalSince1970 * 1000) }
    ) {
        self.distiller = distiller
        self.nowMs = nowMs
    }

    public func useAccount(_ uid: String?) {
        let clean = uid?.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalized = (clean?.isEmpty == false) ? clean : nil
        if normalized != activeUid {
            items = []
            activeUid = normalized
        }
    }

    @discardableResult
    public func capture(rawText: String, hadCrisis: Bool) -> DistilledContextEnvelope? {
        if hadCrisis || activeUid == nil {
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
        return envelope
    }

    public func drainForSync(forUid uid: String?, hadCrisis: Bool) -> [DistilledContextEnvelope] {
        if hadCrisis {
            clear()
            return []
        }
        let clean = uid?.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let activeUid, let clean, !clean.isEmpty, clean == activeUid else {
            return []
        }
        let batch = items
        items = []
        return batch
    }

    public func clear() {
        items = []
    }
}
