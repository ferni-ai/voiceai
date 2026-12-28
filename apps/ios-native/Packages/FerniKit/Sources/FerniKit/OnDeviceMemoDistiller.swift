import Foundation
#if canImport(FoundationModels)
import FoundationModels
#endif

public enum MemoActionKind: String, CaseIterable, Codable, Equatable, Sendable {
    case reminder, followUp, errand, reflection
}

public enum MemoFollowUpWindow: String, CaseIterable, Codable, Equatable, Sendable {
    case today, tomorrow, thisWeek, anytime
}

/// Strictly on-device, zero-network distilled memo brief safe for local routing and UI preview.
public struct DistilledMemoBrief: Codable, Equatable, Sendable {
    public let headline: String
    public let actionKind: MemoActionKind
    public let followUpWindow: MemoFollowUpWindow
    public let redactedCount: Int
    public let usedFoundationModels: Bool
    public let zeroNetwork: Bool

    public init(headline: String, actionKind: MemoActionKind, followUpWindow: MemoFollowUpWindow, redactedCount: Int, usedFoundationModels: Bool, zeroNetwork: Bool = true) {
        self.headline = headline; self.actionKind = actionKind; self.followUpWindow = followUpWindow
        self.redactedCount = redactedCount; self.usedFoundationModels = usedFoundationModels; self.zeroNetwork = zeroNetwork
    }
}

/// Local-only language backend protocol (zero network calls).
public protocol LocalFoundationLanguageBackend: Sendable {
    var isAvailable: Bool { get }
    func distillHeadline(from redactedText: String) async throws -> String
}

public enum LocalFoundationBackendError: Error, Equatable, Sendable { case unavailable }

public struct UnavailableFoundationBackend: LocalFoundationLanguageBackend {
    public var isAvailable: Bool { false }
    public init() {}
    public func distillHeadline(from redactedText: String) async throws -> String {
        throw LocalFoundationBackendError.unavailable
    }
}

#if canImport(FoundationModels)
/// Compile-safe iOS 26+ wrapper around Apple's on-device `SystemLanguageModel.default`.
@available(iOS 26.0, *)
public struct AppleFoundationModelsBackend: LocalFoundationLanguageBackend {
    public init() {}
    public var isAvailable: Bool { SystemLanguageModel.default.availability == .available }
    public func distillHeadline(from redactedText: String) async throws -> String {
        guard isAvailable else { throw LocalFoundationBackendError.unavailable }
        let session = LanguageModelSession(
            model: SystemLanguageModel.default,
            instructions: "Distill this redacted voice note into one calm plain-text sentence under 160 characters."
        )
        return try await session.respond(to: redactedText).content
    }
}
#endif

/// Zero-network on-device Action Button memo distiller with iOS 26 `FoundationModels`
/// acceleration and deterministic local rule-based fallback. Fails closed on safety hold.
public struct OnDeviceMemoDistiller: Sendable {
    public static let maxInputChars = 2_000
    public static let maxHeadlineChars = 160

    private static let errandWords: Set<String> = ["book", "schedule", "order", "buy", "pick", "errand", "appointment", "reserve"]
    private static let followUpWords: Set<String> = ["call", "text", "email", "reply", "follow", "check", "ask", "ping"]
    private static let reminderWords: Set<String> = ["remind", "remember", "deadline", "submit", "pay", "bring", "send"]
    private static let todayWords: Set<String> = ["today", "tonight", "now", "afternoon", "evening"]
    private static let weekWords: Set<String> = ["week", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    private static let redactionRules: [(String, String)] = [
        (#"(?:https?://\S+|www\.\S+)"#, "[link]"),
        (#"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"#, "[email]"),
        (#"(?:[$€£¥]\s?\d[\d,.]*(?:\s?[kKmMbB])?|\b(?:USD|EUR|GBP|CAD|AUD)\s?\d[\d,.]*|\b\d[\d,.]*\s?(?:USD|EUR|GBP|CAD|AUD)\b)"#, "[amount]"),
        (#"(?:\(\d{3}\)\s?\d{3}[\s.-]?\d{4}|\+?\d[\d\s().-]{5,}\d(?:\s*(?:ext\.?|x)\s*\d{1,6})?|\b\d{6,}\b)"#, "[number]"),
    ]

    private let backend: any LocalFoundationLanguageBackend

    public init(backend: (any LocalFoundationLanguageBackend)? = nil) {
        if let backend {
            self.backend = backend
        } else {
            #if canImport(FoundationModels)
            if #available(iOS 26.0, *) {
                self.backend = AppleFoundationModelsBackend()
                return
            }
            #endif
            self.backend = UnavailableFoundationBackend()
        }
    }

    public func distill(rawMemo: String, safetyHold: Bool = false) async -> DistilledMemoBrief? {
        guard !safetyHold else { return nil }
        let trimmed = rawMemo.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        let (redacted, redactedCount) = Self.redactSensitive(String(trimmed.prefix(Self.maxInputChars)))
        let compact = Self.collapseWhitespace(redacted)
        guard !compact.isEmpty else { return nil }
        let tokens = Set(compact.lowercased().split { !($0.isLetter || $0.isNumber) }.map(String.init))
        let kind = Self.classifyAction(tokens), window = Self.classifyWindow(tokens)

        if backend.isAvailable,
           let rawOut = try? await backend.distillHeadline(from: compact),
           let cleanOut = Self.sanitizeModelOutput(rawOut) {
            return DistilledMemoBrief(headline: cleanOut, actionKind: kind, followUpWindow: window, redactedCount: redactedCount, usedFoundationModels: true)
        }
        return DistilledMemoBrief(headline: String(compact.prefix(Self.maxHeadlineChars)), actionKind: kind, followUpWindow: window, redactedCount: redactedCount, usedFoundationModels: false)
    }

    /// Strips URLs, emails, currency amounts, and phone/account numbers locally before distillation.
    public static func redactSensitive(_ text: String) -> (text: String, count: Int) {
        var output = text, total = 0
        for (pattern, replacement) in redactionRules {
            guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { continue }
            let range = NSRange(output.startIndex..., in: output)
            total += regex.numberOfMatches(in: output, options: [], range: range)
            output = regex.stringByReplacingMatches(in: output, options: [], range: range, withTemplate: replacement)
        }
        return (output, total)
    }

    private static func sanitizeModelOutput(_ raw: String) -> String? {
        if raw.unicodeScalars.contains(where: { $0.value < 0x20 && $0 != "\n" && $0 != "\r" && $0 != "\t" }) { return nil }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty || trimmed.contains("```") || (trimmed.hasPrefix("{") && trimmed.hasSuffix("}")) { return nil }
        let compact = collapseWhitespace(redactSensitive(trimmed).text)
        return compact.isEmpty ? nil : String(compact.prefix(maxHeadlineChars))
    }

    private static func classifyAction(_ t: Set<String>) -> MemoActionKind {
        if !t.isDisjoint(with: errandWords) { return .errand }
        if !t.isDisjoint(with: followUpWords) { return .followUp }
        return !t.isDisjoint(with: reminderWords) ? .reminder : .reflection
    }

    private static func classifyWindow(_ t: Set<String>) -> MemoFollowUpWindow {
        if !t.isDisjoint(with: todayWords) { return .today }
        if t.contains("tomorrow") { return .tomorrow }
        return !t.isDisjoint(with: weekWords) ? .thisWeek : .anytime
    }

    private static func collapseWhitespace(_ text: String) -> String {
        text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }
}
