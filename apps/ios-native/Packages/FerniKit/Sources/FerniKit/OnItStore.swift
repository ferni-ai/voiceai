import Foundation
import Observation

/// What Ferni is holding, doing, and finished for this person, from
/// `GET /api/on-it` (`src/api/on-it-route.ts`).
///
/// In-app only, behind sign-in and Memory Lock: never feed this store's text to
/// pushes, widgets, Live Activities, or Spotlight. When `FERNI_ON_IT` is off
/// (404) or any request fails, `current` clears cleanly rather than keeping stale data.
@MainActor
@Observable
public final class OnItStore {
    public struct OwnerReportRow: Identifiable, Decodable, Equatable, Sendable {
        public let key, source, headline, at: String
        public let told: String?
        public var id: String { key }
        public init(key: String, source: String, headline: String, at: String, told: String? = nil) {
            self.key = key; self.source = source; self.headline = headline; self.at = at; self.told = told
        }
    }

    public struct OwnerReportsSummary: Decodable, Equatable, Sendable {
        public let doneToday, needsYou: [OwnerReportRow]
        public var isEmpty: Bool { doneToday.isEmpty && needsYou.isEmpty }
        public init(doneToday: [OwnerReportRow], needsYou: [OwnerReportRow]) {
            self.doneToday = doneToday; self.needsYou = needsYou
        }
    }

    public struct Row: Identifiable, Decodable, Equatable, Sendable {
        public let id, section, personaId, line: String
        public let detail, at: String?
        public init(id: String, section: String, personaId: String, line: String, detail: String? = nil, at: String? = nil) {
            self.id = id; self.section = section; self.personaId = personaId; self.line = line; self.detail = detail; self.at = at
        }
    }

    public struct Section: Identifiable, Decodable, Equatable, Sendable {
        public let id, title: String
        public let rows: [Row]
        public init(id: String, title: String, rows: [Row]) {
            self.id = id; self.title = title; self.rows = rows
        }
    }

    public struct Snapshot: Equatable, Sendable {
        public let sections: [Section]
        public let ownerReports: OwnerReportsSummary?
        public let asOf: String?
        public var isEmpty: Bool { sections.allSatisfy(\.rows.isEmpty) && (ownerReports?.isEmpty ?? true) }
        public init(sections: [Section], ownerReports: OwnerReportsSummary?, asOf: String?) {
            self.sections = sections; self.ownerReports = ownerReports; self.asOf = asOf
        }
    }

    nonisolated static let maxText = 300
    nonisolated static let maxItemsPerGroup = 12

    public private(set) var current: Snapshot?
    public var ownerReports: OwnerReportsSummary? {
        guard let summary = current?.ownerReports, !summary.isEmpty else { return nil }
        return summary
    }
    public var sections: [Section] { current?.sections ?? [] }

    @ObservationIgnored private let api: FerniAPI
    /// Bumped on every reset: an answer for the previous person is dropped.
    @ObservationIgnored private var generation = 0

    public init(api: FerniAPI) { self.api = api }

    /// Fetches the latest snapshot; a 404 or failure clears what was shown.
    public func refresh() async {
        let asked = generation
        let snapshot: Snapshot?
        do {
            snapshot = Self.parse(try await api.data("/api/on-it"))
        } catch {
            snapshot = nil
        }
        guard asked == generation else { return }
        current = snapshot
    }

    /// The person signed out, switched accounts, or locked Memory Lock.
    public func reset() {
        generation += 1
        current = nil
    }

    nonisolated static func parse(_ data: Data) -> Snapshot? {
        struct Wire: Decodable { let sections: [Section]?; let ownerReports: OwnerReportsSummary?; let asOf: String? }
        guard let wire = try? JSONDecoder().decode(Wire.self, from: data) else { return nil }
        func clean(_ s: String) -> String? {
            let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
            return (!t.isEmpty && t.count <= maxText) ? t : nil
        }
        func cleanRows(_ rows: [OwnerReportRow]) -> [OwnerReportRow] {
            Array(rows.compactMap { row -> OwnerReportRow? in
                guard let k = clean(row.key), let src = clean(row.source), let h = clean(row.headline) else { return nil }
                return OwnerReportRow(key: k, source: src, headline: h, at: row.at.trimmingCharacters(in: .whitespacesAndNewlines),
                                      told: row.told?.trimmingCharacters(in: .whitespacesAndNewlines))
            }.prefix(maxItemsPerGroup))
        }
        let sections: [Section] = (wire.sections ?? []).compactMap { s in
            guard let id = clean(s.id), let title = clean(s.title) else { return nil }
            let rows = Array(s.rows.compactMap { r -> Row? in
                guard let rid = clean(r.id), let line = clean(r.line) else { return nil }
                return Row(id: rid, section: r.section, personaId: r.personaId, line: line, detail: r.detail.flatMap(clean), at: r.at)
            }.prefix(maxItemsPerGroup))
            return rows.isEmpty ? nil : Section(id: id, title: title, rows: rows)
        }
        let reports = wire.ownerReports.flatMap { raw -> OwnerReportsSummary? in
            let summary = OwnerReportsSummary(doneToday: cleanRows(raw.doneToday), needsYou: cleanRows(raw.needsYou))
            return summary.isEmpty ? nil : summary
        }
        let snapshot = Snapshot(sections: sections, ownerReports: reports, asOf: wire.asOf)
        return snapshot.isEmpty ? nil : snapshot
    }
}
