import Foundation
import Observation

/// Post-call "What shifted today" reflection cards and monthly "Who you are
/// becoming" narrative letters, from `GET /api/keepsakes`.
///
/// In-app only, behind sign-in and Memory Lock. When the route is off (404) or
/// fails, `payload` clears cleanly so Home shows nothing.
@MainActor
@Observable
public final class KeepsakesStore {
    public struct WhatShiftedCard: Identifiable, Decodable, Equatable, Sendable {
        public let sessionId, dateIso, title, whatWeNamed, whatShifted: String
        public let oneTinyStep: String?
        public var id: String { sessionId }
        public init(sessionId: String, dateIso: String, title: String, whatWeNamed: String, whatShifted: String, oneTinyStep: String? = nil) {
            self.sessionId = sessionId; self.dateIso = dateIso; self.title = title
            self.whatWeNamed = whatWeNamed; self.whatShifted = whatShifted; self.oneTinyStep = oneTinyStep
        }
    }

    public struct MonthlyBecomingLetter: Identifiable, Decodable, Equatable, Sendable {
        public let userId, monthLabel, title: String
        public let paragraphs: [String]
        public let evidenceCount: Int
        public var id: String { monthLabel }
        public init(userId: String, monthLabel: String, title: String, paragraphs: [String], evidenceCount: Int) {
            self.userId = userId; self.monthLabel = monthLabel; self.title = title
            self.paragraphs = paragraphs; self.evidenceCount = evidenceCount
        }
    }

    public struct Payload: Decodable, Equatable, Sendable {
        public let cards: [WhatShiftedCard]
        public let letters: [MonthlyBecomingLetter]
        public var isEmpty: Bool { cards.isEmpty && letters.isEmpty }
        public init(cards: [WhatShiftedCard], letters: [MonthlyBecomingLetter]) {
            self.cards = cards; self.letters = letters
        }
    }

    nonisolated static let maxCards = 6
    nonisolated static let maxLetters = 3
    nonisolated static let maxFieldLength = 400
    nonisolated static let maxParagraphLength = 1_200

    public private(set) var payload: Payload?
    @ObservationIgnored private let api: FerniAPI
    /// Bumped on every reset: an answer for the previous person is dropped.
    @ObservationIgnored private var generation = 0

    public init(api: FerniAPI) { self.api = api }

    /// Fetches keepsakes; a 404 or failure clears what was shown.
    public func refresh() async {
        let asked = generation
        let next: Payload?
        do {
            next = Self.parse(try await api.data("/api/keepsakes"))
        } catch {
            next = nil
        }
        guard asked == generation else { return }
        payload = next
    }

    /// The person signed out, switched accounts, or locked Memory Lock.
    public func reset() {
        generation += 1
        payload = nil
    }

    nonisolated static func parse(_ data: Data) -> Payload? {
        struct Wire: Decodable { let cards: [WhatShiftedCard]?; let letters: [MonthlyBecomingLetter]? }
        guard let wire = try? JSONDecoder().decode(Wire.self, from: data) else { return nil }
        func clean(_ s: String, max: Int = maxFieldLength) -> String? {
            let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
            return (!t.isEmpty && t.count <= max) ? t : nil
        }
        let cards = Array((wire.cards ?? []).compactMap { c -> WhatShiftedCard? in
            guard let id = clean(c.sessionId), let title = clean(c.title),
                  let named = clean(c.whatWeNamed), let shifted = clean(c.whatShifted) else { return nil }
            return WhatShiftedCard(sessionId: id, dateIso: c.dateIso.trimmingCharacters(in: .whitespacesAndNewlines),
                                   title: title, whatWeNamed: named, whatShifted: shifted,
                                   oneTinyStep: c.oneTinyStep.flatMap { clean($0) })
        }.prefix(maxCards))
        let letters = Array((wire.letters ?? []).compactMap { l -> MonthlyBecomingLetter? in
            guard let month = clean(l.monthLabel), let title = clean(l.title) else { return nil }
            let paragraphs = l.paragraphs.compactMap { clean($0, max: maxParagraphLength) }
            guard !paragraphs.isEmpty else { return nil }
            return MonthlyBecomingLetter(userId: l.userId, monthLabel: month, title: title,
                                         paragraphs: paragraphs, evidenceCount: max(0, l.evidenceCount))
        }.prefix(maxLetters))
        let payload = Payload(cards: cards, letters: letters)
        return payload.isEmpty ? nil : payload
    }
}
