import Foundation

// MARK: - Server Capabilities (`GET /api/capabilities`)

/// Public feature flags advertised by `GET /api/capabilities` for client/server negotiation.
public struct ServerCapabilities: Codable, Equatable, Sendable {
    public let promisesPanel: Bool
    public let memoryView: Bool
    public let reminders: Bool
    public let milestones: Bool

    public init(
        promisesPanel: Bool = false,
        memoryView: Bool = false,
        reminders: Bool = false,
        milestones: Bool = false
    ) {
        self.promisesPanel = promisesPanel
        self.memoryView = memoryView
        self.reminders = reminders
        self.milestones = milestones
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        promisesPanel = try container.decodeIfPresent(Bool.self, forKey: .promisesPanel) ?? false
        memoryView = try container.decodeIfPresent(Bool.self, forKey: .memoryView) ?? false
        reminders = try container.decodeIfPresent(Bool.self, forKey: .reminders) ?? false
        milestones = try container.decodeIfPresent(Bool.self, forKey: .milestones) ?? false
    }
}

// MARK: - Durable Milestones (`/api/milestones`)

/// Scalar metadata value supported by durable milestone records (`string | number | boolean`).
public enum MilestoneMetadataValue: Codable, Equatable, Sendable {
    case string(String)
    case number(Double)
    case bool(Bool)

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Double.self) {
            self = .number(value)
        } else if let value = try? container.decode(String.self) {
            self = .string(value)
        } else {
            throw DecodingError.typeMismatch(
                MilestoneMetadataValue.self,
                DecodingError.Context(
                    codingPath: decoder.codingPath,
                    debugDescription: "Milestone metadata values must be String, Double, or Bool."
                )
            )
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let value): try container.encode(value)
        case .number(let value): try container.encode(value)
        case .bool(let value): try container.encode(value)
        }
    }
}

/// Durable milestone record matching `src/api/routes/milestone-validation.ts`.
public struct DurableMilestone: Codable, Identifiable, Equatable, Sendable {
    public let id: String
    public let unlockedAt: String
    public let celebrated: Bool
    public let celebratedAt: Int64?
    public let outreachDone: Bool?
    public let progress: Double?
    public let metadata: [String: MilestoneMetadataValue]?
    public let updatedAt: String?

    public init(
        id: String,
        unlockedAt: String,
        celebrated: Bool = true,
        celebratedAt: Int64? = nil,
        outreachDone: Bool? = nil,
        progress: Double? = nil,
        metadata: [String: MilestoneMetadataValue]? = nil,
        updatedAt: String? = nil
    ) {
        self.id = id
        self.unlockedAt = unlockedAt
        self.celebrated = celebrated
        self.celebratedAt = celebratedAt
        self.outreachDone = outreachDone
        self.progress = progress
        self.metadata = metadata
        self.updatedAt = updatedAt
    }
}

/// Request payload for `POST /api/milestones/sync`.
public struct MilestoneSyncPayload: Codable, Equatable, Sendable {
    public let milestones: [DurableMilestone]

    public init(milestones: [DurableMilestone]) {
        self.milestones = milestones
    }
}

/// Response payload for `GET /api/milestones` and `POST /api/milestones/sync`.
public struct MilestonesResponse: Codable, Equatable, Sendable {
    public let success: Bool
    public let milestones: [DurableMilestone]
    public let count: Int
    public let synced: Int?

    public init(
        success: Bool = true,
        milestones: [DurableMilestone],
        count: Int? = nil,
        synced: Int? = nil
    ) {
        self.success = success
        self.milestones = milestones
        self.count = count ?? milestones.count
        self.synced = synced
    }
}

// MARK: - In-App Reminders (`/api/reminders`)

/// In-app reminder record matching `src/api/routes/reminder-validation.ts`.
public struct InAppReminder: Codable, Identifiable, Equatable, Sendable {
    public let id: String
    public let userId: String?
    public let message: String
    public let subject: String?
    public let context: String?
    public let scheduledFor: String
    public let timezone: String
    public let deliveryMethod: String
    public let deliveryAddress: String
    public let status: String
    public let attempts: Int?
    public let createdAt: String?
    public let createdBy: String?
    public let personaId: String?
    public let contactId: String?
    public let contactName: String?

    public init(
        id: String,
        userId: String? = nil,
        message: String,
        subject: String? = nil,
        context: String? = nil,
        scheduledFor: String,
        timezone: String = "Etc/UTC",
        deliveryMethod: String = "in_app",
        deliveryAddress: String = "",
        status: String = "pending",
        attempts: Int? = nil,
        createdAt: String? = nil,
        createdBy: String? = nil,
        personaId: String? = nil,
        contactId: String? = nil,
        contactName: String? = nil
    ) {
        self.id = id
        self.userId = userId
        self.message = message
        self.subject = subject
        self.context = context
        self.scheduledFor = scheduledFor
        self.timezone = timezone
        self.deliveryMethod = deliveryMethod
        self.deliveryAddress = deliveryAddress
        self.status = status
        self.attempts = attempts
        self.createdAt = createdAt
        self.createdBy = createdBy
        self.personaId = personaId
        self.contactId = contactId
        self.contactName = contactName
    }
}

/// Request payload for `POST /api/reminders` (strictly `in_app`, never third-party relay addresses).
public struct CreateInAppReminderRequest: Codable, Equatable, Sendable {
    public let message: String
    public let scheduledFor: String
    public let timezone: String
    public let deliveryMethod: String
    public let subject: String?
    public let context: String?
    public let personaId: String?
    public let contactId: String?
    public let contactName: String?

    public init(
        message: String,
        scheduledFor: String,
        timezone: String = TimeZone.current.identifier,
        subject: String? = nil,
        context: String? = nil,
        personaId: String? = nil,
        contactId: String? = nil,
        contactName: String? = nil
    ) {
        self.message = message
        self.scheduledFor = scheduledFor
        self.timezone = timezone
        self.deliveryMethod = "in_app"
        self.subject = subject
        self.context = context
        self.personaId = personaId
        self.contactId = contactId
        self.contactName = contactName
    }
}

/// Request payload for `PATCH /api/reminders/:id`.
public struct UpdateInAppReminderRequest: Codable, Equatable, Sendable {
    public let message: String?
    public let scheduledFor: String?
    public let timezone: String?
    public let status: String?
    public let subject: String?
    public let context: String?

    public init(
        message: String? = nil,
        scheduledFor: String? = nil,
        timezone: String? = nil,
        status: String? = nil,
        subject: String? = nil,
        context: String? = nil
    ) {
        self.message = message
        self.scheduledFor = scheduledFor
        self.timezone = timezone
        self.status = status
        self.subject = subject
        self.context = context
    }
}

/// Response payload for `GET /api/reminders`.
public struct RemindersResponse: Codable, Equatable, Sendable {
    public let success: Bool
    public let reminders: [InAppReminder]
    public let count: Int

    public init(success: Bool = true, reminders: [InAppReminder], count: Int? = nil) {
        self.success = success
        self.reminders = reminders
        self.count = count ?? reminders.count
    }
}

// MARK: - FerniAPI Closed-Loop Endpoints

extension FerniAPI {
    private static let forbiddenMilestoneIDs: Set<String> = [
        "__proto__", "constructor", "prototype", "sync",
    ]

    /// `GET /api/capabilities` — negotiates feature support with the API server.
    public func fetchCapabilities() async throws -> ServerCapabilities {
        let data = try await publicData("/api/capabilities")
        return try JSONDecoder().decode(ServerCapabilities.self, from: data)
    }

    /// `GET /api/milestones` — lists durable milestones for the signed-in user.
    public func fetchMilestones() async throws -> MilestonesResponse {
        let data = try await self.data("/api/milestones")
        return try JSONDecoder().decode(MilestonesResponse.self, from: data)
    }

    /// `PUT /api/milestones/:id` — idempotently upserts a single milestone with monotonic server merge.
    public func upsertMilestone(_ milestone: DurableMilestone) async throws -> DurableMilestone {
        guard Self.isValidMilestoneID(milestone.id) else { throw FerniAPIError.status(400) }
        struct Envelope: Decodable { let milestone: DurableMilestone }
        let data = try await self.data("/api/milestones/\(milestone.id)", method: "PUT", json: milestone)
        return try JSONDecoder().decode(Envelope.self, from: data).milestone
    }

    /// `POST /api/milestones/sync` — batch-merges local milestones on sign-in or sync.
    public func syncMilestones(_ payload: MilestoneSyncPayload) async throws -> MilestonesResponse {
        guard payload.milestones.allSatisfy({ Self.isValidMilestoneID($0.id) }) else {
            throw FerniAPIError.status(400)
        }
        let data = try await self.data("/api/milestones/sync", method: "POST", json: payload)
        return try JSONDecoder().decode(MilestonesResponse.self, from: data)
    }

    /// `GET /api/reminders` — lists reminders for the signed-in user.
    public func fetchReminders(status: String? = nil, limit: Int? = nil) async throws -> RemindersResponse {
        var query: [URLQueryItem] = []
        if let status, !status.isEmpty {
            query.append(URLQueryItem(name: "status", value: status))
        }
        if let limit, limit > 0 {
            query.append(URLQueryItem(name: "limit", value: String(limit)))
        }
        let data = try await self.data("/api/reminders", query: query)
        return try JSONDecoder().decode(RemindersResponse.self, from: data)
    }

    /// `POST /api/reminders` — creates a strictly `in_app` reminder.
    public func createReminder(_ request: CreateInAppReminderRequest) async throws -> InAppReminder {
        struct Envelope: Decodable { let reminder: InAppReminder }
        let data = try await self.data("/api/reminders", method: "POST", json: request)
        return try JSONDecoder().decode(Envelope.self, from: data).reminder
    }

    /// `PATCH /api/reminders/:id` — updates an existing reminder's status, message, or schedule.
    public func updateReminder(
        id: String,
        _ patch: UpdateInAppReminderRequest
    ) async throws -> InAppReminder {
        guard Self.isValidReminderID(id) else { throw FerniAPIError.status(400) }
        struct Envelope: Decodable { let reminder: InAppReminder }
        let data = try await self.data("/api/reminders/\(id)", method: "PATCH", json: patch)
        return try JSONDecoder().decode(Envelope.self, from: data).reminder
    }

    static func isValidMilestoneID(_ id: String) -> Bool {
        guard !id.isEmpty, id.count <= 80, !forbiddenMilestoneIDs.contains(id) else { return false }
        guard !(id.hasPrefix("__") && id.hasSuffix("__")) else { return false }
        return id.unicodeScalars.allSatisfy {
            (CharacterSet.alphanumerics.contains($0) && $0.isASCII) || $0 == "_" || $0 == "-"
        }
    }

    static func isValidReminderID(_ id: String) -> Bool {
        guard !id.isEmpty, id.count <= 200 else { return false }
        guard !(id.hasPrefix("__") && id.hasSuffix("__")) else { return false }
        return id.unicodeScalars.allSatisfy {
            (CharacterSet.alphanumerics.contains($0) && $0.isASCII) || $0 == "_" || $0 == "-"
        }
    }
}
