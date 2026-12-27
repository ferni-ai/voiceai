import Foundation
import Observation

/// Injectable transport for closed-loop endpoints (`/api/capabilities`,
/// `/api/reminders`, `/api/milestones`) so `ClosedLoopsStore` can be unit-tested offline.
public protocol ClosedLoopsClient: Sendable {
    func fetchCapabilities() async throws -> ServerCapabilities
    func fetchReminders(status: String?, limit: Int?) async throws -> RemindersResponse
    func createReminder(_ request: CreateInAppReminderRequest) async throws -> InAppReminder
    func updateReminder(id: String, _ patch: UpdateInAppReminderRequest) async throws -> InAppReminder
    func fetchMilestones() async throws -> MilestonesResponse
}

extension FerniAPI: ClosedLoopsClient {}

/// Warm, human presentation helpers for durable milestones and in-app reminders.
public enum MilestonePresentation: Sendable {
    private static let knownTitles: [String: String] = [
        "first_call": "Your first talk",
        "first-hello": "Your first talk",
        "week-together": "A week together",
        "month-of-growth": "A month together",
        "three-month": "Three months together",
        "six-month": "Six months together",
        "one-year": "A year together",
        "welcome-back": "Finding your way back",
        "full-circle": "Coming full circle",
        "found-your-person": "Finding your rhythm",
        "team-player": "Meeting your team",
        "fifty-talks": "Fifty conversations",
        "hundred-conversations": "A hundred conversations",
        "gratitude": "A moment of gratitude",
        "celebration": "Something worth celebrating",
        "brave": "A brave conversation",
        "consistent": "Showing up for yourself",
        "ferni-bond": "Getting to know Ferni",
        "peter-scholar": "Talking with Peter",
        "alex-wordsmith": "Talking with Alex",
        "maya-builder": "Talking with Maya",
        "jordan-planner": "Talking with Jordan",
        "nayan-sage": "Talking with Nayan",
    ]

    public static func title(for milestone: DurableMilestone) -> String {
        if case .string(let custom)? = milestone.metadata?["title"] {
            let trimmed = custom.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty { return trimmed }
        }
        if let mapped = knownTitles[milestone.id] { return mapped }
        let words = milestone.id
            .replacingOccurrences(of: "_", with: " ")
            .replacingOccurrences(of: "-", with: " ")
            .split(whereSeparator: \.isWhitespace)
            .map { $0.lowercased() }
        guard let first = words.first else { return "A moment together" }
        return ([first.prefix(1).uppercased() + first.dropFirst()] + words.dropFirst()).joined(separator: " ")
    }

    public static func parseISO8601(_ value: String) -> Date? {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        for options in [[.withInternetDateTime, .withFractionalSeconds], [.withInternetDateTime]] as [ISO8601DateFormatter.Options] {
            let fmt = ISO8601DateFormatter()
            fmt.formatOptions = options
            if let date = fmt.date(from: trimmed) { return date }
        }
        return nil
    }

    public static func formattedReminderTime(
        _ iso: String, locale: Locale = .current, timeZone: TimeZone = .current
    ) -> String? {
        formatDate(iso, template: "EEEjmm", locale: locale, timeZone: timeZone)
    }

    public static func formattedMilestoneDate(
        _ iso: String, locale: Locale = .current, timeZone: TimeZone = .current
    ) -> String? {
        formatDate(iso, template: "MMMd", locale: locale, timeZone: timeZone)
    }

    private static func formatDate(_ iso: String, template: String, locale: Locale, timeZone: TimeZone) -> String? {
        guard let date = parseISO8601(iso) else { return nil }
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.timeZone = timeZone
        formatter.setLocalizedDateFormatFromTemplate(template)
        return formatter.string(from: date)
    }
}

/// Capability-gated store for in-app reminders (`/api/reminders`) and durable
/// milestones (`/api/milestones`).
///
/// Always negotiates `GET /api/capabilities` first and never requests an
/// endpoint the server has not advertised as enabled (zero 404s). In-app only,
/// behind sign-in and Memory Lock.
@MainActor
@Observable
public final class ClosedLoopsStore {
    nonisolated public static let maxReminders = 20
    nonisolated public static let maxMilestones = 24
    nonisolated public static let maxReminderMessageLength = 500

    public private(set) var capabilities = ServerCapabilities()
    public private(set) var reminders: [InAppReminder] = []
    public private(set) var milestones: [DurableMilestone] = []
    public private(set) var isLoading = false
    public private(set) var lastError: String?

    public var hasContent: Bool { !reminders.isEmpty || !milestones.isEmpty }
    public var isEmpty: Bool { !hasContent }
    public var hasActiveCapabilities: Bool { capabilities.reminders || capabilities.milestones }

    @ObservationIgnored private let client: any ClosedLoopsClient
    /// Bumped on every reset so stale responses from a prior account or before
    /// Memory Lock was enabled are dropped.
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var refreshToken = 0
    @ObservationIgnored private var remindersSnapshotVersion = 0
    @ObservationIgnored private var reminderMutationVersion = 0
    @ObservationIgnored private var inFlightTransitions: Set<String> = []
    @ObservationIgnored private var settledTransitionVersion: [String: Int] = [:]

    public init(client: any ClosedLoopsClient) { self.client = client }
    public convenience init(api: FerniAPI) { self.init(client: api) }

    /// Negotiates `/api/capabilities` and refreshes only advertised closed loops.
    public func refresh() async {
        let asked = generation
        refreshToken += 1
        let token = refreshToken
        let mutationFloor = reminderMutationVersion
        isLoading = true
        lastError = nil

        let negotiated: ServerCapabilities
        do {
            negotiated = try await client.fetchCapabilities()
        } catch is CancellationError {
            if asked == generation, token == refreshToken { isLoading = false }
            return
        } catch FerniAPIError.status(404) {
            guard asked == generation, token == refreshToken else { return }
            capabilities = ServerCapabilities(); reminders = []; milestones = []
            remindersSnapshotVersion += 1
            isLoading = false
            return
        } catch {
            guard asked == generation, token == refreshToken else { return }
            lastError = String(localized: "Couldn't reach Ferni right now.")
            isLoading = false
            return
        }

        guard asked == generation, token == refreshToken else { return }
        capabilities = negotiated
        if !negotiated.reminders {
            reminders = []
            remindersSnapshotVersion += 1
        }
        if !negotiated.milestones { milestones = [] }

        async let remindersOutcome = negotiated.reminders ? loadReminders() : .skipped
        async let milestonesOutcome = negotiated.milestones ? loadMilestones() : .skipped
        let (rOutcome, mOutcome) = await (remindersOutcome, milestonesOutcome)
        guard asked == generation, token == refreshToken else { return }

        var failed = false
        switch rOutcome {
        case .loaded(let items):
            reminders = items.filter {
                !inFlightTransitions.contains($0.id) && (settledTransitionVersion[$0.id] ?? 0) <= mutationFloor
            }
            remindersSnapshotVersion += 1
        case .signedOut, .notFound:
            reminders = []
            remindersSnapshotVersion += 1
        case .failed:
            failed = true
        case .skipped:
            break
        }
        applyOutcome(mOutcome, to: \.milestones, hadError: &failed)
        if failed { lastError = String(localized: "Couldn't refresh right now.") }
        isLoading = false
    }

    /// Optimistically marks an in-app reminder completed and confirms with the server.
    @discardableResult
    public func completeReminder(id: String) async -> Bool {
        await transitionReminder(id: id, status: "completed", failureMessage: String(localized: "Couldn't finish that reminder right now."))
    }

    /// Optimistically dismisses (`cancelled`) an in-app reminder and confirms with the server.
    @discardableResult
    public func dismissReminder(id: String) async -> Bool {
        await transitionReminder(id: id, status: "cancelled", failureMessage: String(localized: "Couldn't dismiss that reminder right now."))
    }

    /// Creates a strictly `in_app` reminder when the reminders capability is enabled.
    @discardableResult
    public func createReminder(title: String, dueAt: Date, timeZone: TimeZone = .current) async -> InAppReminder? {
        guard capabilities.reminders else { return nil }
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed.count <= Self.maxReminderMessageLength else { return nil }

        let asked = generation
        lastError = nil
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        let request = CreateInAppReminderRequest(
            message: trimmed, scheduledFor: formatter.string(from: dueAt), timezone: timeZone.identifier
        )

        do {
            let created = try await client.createReminder(request)
            guard asked == generation, capabilities.reminders else { return nil }
            if created.deliveryMethod == "in_app", created.status == "pending", !inFlightTransitions.contains(created.id) {
                settledTransitionVersion.removeValue(forKey: created.id)
                reminders = Self.sanitizeReminders(reminders.filter { $0.id != created.id } + [created])
            }
            return created
        } catch is CancellationError {
            return nil
        } catch FerniAPIError.notSignedIn {
            guard asked == generation else { return nil }
            reminders = []; milestones = []; lastError = nil; remindersSnapshotVersion += 1
            return nil
        } catch {
            guard asked == generation, capabilities.reminders else { return nil }
            lastError = String(localized: "Couldn't save that reminder right now.")
            return nil
        }
    }

    public func clearError() { lastError = nil }

    /// The person signed out, switched accounts, or turned on Memory Lock.
    public func reset() {
        generation += 1
        refreshToken += 1
        remindersSnapshotVersion += 1
        reminderMutationVersion = 0
        inFlightTransitions = []
        settledTransitionVersion = [:]
        capabilities = ServerCapabilities()
        reminders = []
        milestones = []
        isLoading = false
        lastError = nil
    }

    // MARK: - Private

    private enum FetchOutcome<T: Sendable>: Sendable {
        case loaded(T), signedOut, notFound, failed, skipped
    }

    private func applyOutcome<T>(_ outcome: FetchOutcome<[T]>, to keyPath: ReferenceWritableKeyPath<ClosedLoopsStore, [T]>, hadError: inout Bool) {
        switch outcome {
        case .loaded(let items): self[keyPath: keyPath] = items
        case .signedOut, .notFound: self[keyPath: keyPath] = []
        case .failed: hadError = true
        case .skipped: break
        }
    }

    private func loadReminders() async -> FetchOutcome<[InAppReminder]> {
        do {
            let response = try await client.fetchReminders(status: "pending", limit: Self.maxReminders)
            return .loaded(Self.sanitizeReminders(response.reminders))
        } catch is CancellationError { return .skipped }
        catch FerniAPIError.notSignedIn { return .signedOut }
        catch FerniAPIError.status(404) { return .notFound }
        catch { return .failed }
    }

    private func loadMilestones() async -> FetchOutcome<[DurableMilestone]> {
        do {
            return .loaded(Self.sanitizeMilestones(try await client.fetchMilestones().milestones))
        } catch is CancellationError { return .skipped }
        catch FerniAPIError.notSignedIn { return .signedOut }
        catch FerniAPIError.status(404) { return .notFound }
        catch { return .failed }
    }

    private func transitionReminder(id: String, status: String, failureMessage: String) async -> Bool {
        guard capabilities.reminders, !inFlightTransitions.contains(id),
              let index = reminders.firstIndex(where: { $0.id == id }) else { return false }
        let asked = generation
        let snapshotVersion = remindersSnapshotVersion
        let original = reminders[index]
        inFlightTransitions.insert(id)
        reminders.remove(at: index)
        lastError = nil
        defer { if asked == generation { inFlightTransitions.remove(id) } }

        do {
            _ = try await client.updateReminder(id: id, UpdateInAppReminderRequest(status: status))
            guard asked == generation else { return false }
            reminderMutationVersion += 1
            settledTransitionVersion[id] = reminderMutationVersion
            return true
        } catch FerniAPIError.status(404) {
            guard asked == generation else { return false }
            reminderMutationVersion += 1
            settledTransitionVersion[id] = reminderMutationVersion
            return true
        } catch is CancellationError {
            rollbackIfCurrent(original, asked: asked, snapshotVersion: snapshotVersion)
            return false
        } catch FerniAPIError.notSignedIn {
            guard asked == generation else { return false }
            reminders = []; milestones = []; lastError = nil; remindersSnapshotVersion += 1
            return false
        } catch {
            guard asked == generation else { return false }
            if snapshotVersion == remindersSnapshotVersion && capabilities.reminders {
                reminders = Self.sanitizeReminders(reminders + [original])
                lastError = failureMessage
            }
            return false
        }
    }

    private func rollbackIfCurrent(_ original: InAppReminder, asked: Int, snapshotVersion: Int) {
        guard asked == generation, snapshotVersion == remindersSnapshotVersion, capabilities.reminders else { return }
        reminders = Self.sanitizeReminders(reminders + [original])
    }

    nonisolated static func sanitizeReminders(_ items: [InAppReminder]) -> [InAppReminder] {
        var seen = Set<String>()
        let filtered = items.filter { item in
            guard item.deliveryMethod == "in_app", item.status == "pending" else { return false }
            let trimmed = item.message.trimmingCharacters(in: .whitespacesAndNewlines)
            return !trimmed.isEmpty && trimmed.count <= maxReminderMessageLength && seen.insert(item.id).inserted
        }
        return Array(filtered.sorted { $0.scheduledFor != $1.scheduledFor ? $0.scheduledFor < $1.scheduledFor : $0.id < $1.id }.prefix(maxReminders))
    }

    nonisolated static func sanitizeMilestones(_ items: [DurableMilestone]) -> [DurableMilestone] {
        var seen = Set<String>()
        let filtered = items.filter { FerniAPI.isValidMilestoneID($0.id) && seen.insert($0.id).inserted }
        return Array(filtered.sorted { $0.unlockedAt != $1.unlockedAt ? $0.unlockedAt > $1.unlockedAt : $0.id < $1.id }.prefix(maxMilestones))
    }
}
