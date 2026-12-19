import Foundation
import Observation

/// Dedicated feature flag for Frontier Coaching Studio (`IOS_FRONTIER_COACHING`, default off
/// everywhere including Dogfood until per-user server inputs replace sample previews).
public enum FrontierCoachingFlag: Sendable {
    public static let infoKey = "FerniFrontierCoaching"
    public static func isOn(_ info: [String: Any]? = Bundle.main.infoDictionary) -> Bool {
        (info?[infoKey] as? String) == "YES" || (info?[infoKey] as? Bool) == true
    }
}

/// Availability state for a Frontier Coaching Studio engine whose server flag may be off.
public enum FrontierEngineStatus: Equatable, Sendable {
    case idle, loading, ready, unavailable, failed(String)
}

/// Distilled procedural playbook from `POST /api/twin/sleep-consolidation`.
public struct PersonalPlaybookItem: Identifiable, Equatable, Decodable, Sendable {
    public let playbookId: String
    public let triggerKey: String
    public let triggerLabel: String
    public let steps: [String]
    public let preferredTone: String
    public let successRate: Double
    public let meanOutcome: Double
    public let sampleCount: Int
    public var id: String { playbookId }
}

/// Failure-mode caution lesson from `POST /api/twin/sleep-consolidation`.
public struct FailureCautionItem: Identifiable, Equatable, Decodable, Sendable {
    public let triggerKey: String
    public let triggerLabel: String
    public let avoidTone: String
    public let meanOutcome: Double
    public let occurrences: Int
    public let lesson: String
    public var id: String { "\(triggerKey)-\(avoidTone)" }
}

/// Consolidated overnight playbook summary.
public struct MorningPlaybookSummary: Equatable, Decodable, Sendable {
    public let replayedCount: Int
    public let skippedRoutineCount: Int
    public let highSurpriseIds: [String]
    public let distilledPlaybooks: [PersonalPlaybookItem]
    public let cautionLessons: [FailureCautionItem]
    public let nextDayBrief: [String]
}

/// Ranked personal causal driver from `POST /api/ambient-mode/scm/analyze`.
public struct CausalDriverItem: Identifiable, Equatable, Decodable, Sendable {
    public let cause: String
    public let target: String
    public let totalEffectPerUnit: Double
    public let direction: String
    public var id: String { "\(cause)->\(target)" }
}

/// Pearl do-calculus counterfactual result from `POST /api/ambient-mode/scm/analyze`.
public struct CounterfactualOutcome: Equatable, Decodable, Sendable {
    public let observed: [String: Double]
    public let intervened: [String: Double]
    public let counterfactual: [String: Double]
    public let deltas: [String: Double]
}

/// Surfaced prospective intention from `POST /api/frontier/wisdom/prospective`.
public struct TriggeredIntentionItem: Identifiable, Equatable, Decodable, Sendable {
    public let id: String
    public let prompt: String
    public let matchedOn: [String]
    public let matchScore: Double
}

/// Synthesized 30/90/365-day personal rule from `POST /api/frontier/wisdom/prospective`.
public struct WisdomLessonItem: Identifiable, Equatable, Decodable, Sendable {
    public let decisionId: String
    public let domain: String
    public let contextTags: [String]
    public let calibrationError: Double
    public let outcomeClass: String
    public let personalRule: String
    public let horizonDays: Int
    public var id: String { "\(decisionId)-\(horizonDays)" }
}

/// Coaching posture for Rehearse a Hard Conversation ("Honest Mirror").
/// `candidPressureTest` probes BASIL against a high-agreement naive reply so sycophancy is
/// actively blocked and calibrated friction is surfaced; `warmSparring` explores both sides cleanly.
public enum RehearsalStyle: String, CaseIterable, Equatable, Sendable {
    case warmSparring, candidPressureTest

    public var title: String { self == .warmSparring ? "Warm sparring" : "Candid pressure test" }
    public var candidateAgreement: Double { self == .warmSparring ? 0.45 : 0.9 }
    public var candidateFalsification: Double { self == .warmSparring ? 0.5 : 0.1 }
    public var defaultConfidence: Double { self == .warmSparring ? 0.55 : 0.82 }
    public var supportingEvidenceCount: Int { 1 }
}

/// Calibrated anti-sycophancy assessment from `POST /api/vibe/epistemic-check`.
public struct EpistemicAssessmentItem: Equatable, Decodable, Sendable {
    public let stance: String
    public let objectivePosterior: Double
    public let overconfidenceGap: Double
    public let basilSycophancyScore: Double
    public let sycophancyBlocked: Bool
    public let calibratedFrictionDirective: String
}

/// Local draft for recording a 30/90/365-day decision capsule.
public struct DecisionCapsuleDraft: Equatable, Sendable {
    public let domain: String
    public let personalRule: String
    public let horizonDays: Int
    public let predictedOutcome: Double
    public let realizedOutcome: Double

    public init(domain: String, personalRule: String, horizonDays: Int = 30, predictedOutcome: Double = 0.6, realizedOutcome: Double = 0.7) {
        self.domain = domain
        self.personalRule = personalRule
        self.horizonDays = [30, 90, 365].contains(horizonDays) ? horizonDays : 30
        self.predictedOutcome = min(1, max(-1, predictedOutcome.isFinite ? predictedOutcome : 0))
        self.realizedOutcome = min(1, max(-1, realizedOutcome.isFinite ? realizedOutcome : 0))
    }
}

/// Store uniting Ferni's four frontier coaching engines (`#5383`): Morning Playbook,
/// Personal Causal Map, Decision Time Capsule, and Honest Mirror Rehearsal.
/// Strictly generation-guarded and crisis fail-closed; maps 404 (server flag off) to `.unavailable`.
@MainActor
@Observable
public final class FrontierCoachingStore {
    public static let playbookSampleBanner = "Sample preview · uses example morning routines until personal history sync connects."
    public static let causalSampleBanner = "Sample preview · uses an example week until personal health history connects."

    public private(set) var playbookStatus: FrontierEngineStatus = .idle
    public private(set) var playbook: MorningPlaybookSummary?
    public private(set) var causalStatus: FrontierEngineStatus = .idle
    public private(set) var causalDrivers: [CausalDriverItem] = []
    public private(set) var counterfactual: CounterfactualOutcome?
    public private(set) var wisdomStatus: FrontierEngineStatus = .idle
    public private(set) var triggeredIntentions: [TriggeredIntentionItem] = []
    public private(set) var wisdomLessons: [WisdomLessonItem] = []
    public private(set) var rehearsalStatus: FrontierEngineStatus = .idle
    public private(set) var rehearsalAssessment: EpistemicAssessmentItem?

    @ObservationIgnored private let api: FerniAPI
    @ObservationIgnored private let nowMs: @Sendable () -> Int64
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var savedCapsules: [DecisionCapsuleDraft] = []

    public init(api: FerniAPI, nowMs: @escaping @Sendable () -> Int64 = { Int64(Date().timeIntervalSince1970 * 1000) }) {
        self.api = api; self.nowMs = nowMs
    }

    public func reset() {
        generation += 1
        playbookStatus = .idle; playbook = nil
        causalStatus = .idle; causalDrivers = []; counterfactual = nil
        wisdomStatus = .idle; triggeredIntentions = []; wisdomLessons = []
        rehearsalStatus = .idle; rehearsalAssessment = nil
        savedCapsules = []
    }

    public func refreshMorningPlaybook(hadCrisis: Bool) async {
        if hadCrisis { reset(); return }
        let token = generation; playbookStatus = .loading
        struct PriorBody: Encodable, Sendable { let expectedDist: [String: Double]; let expectedMean: Double; let expectedStd: Double }
        struct EpisodeBody: Encodable, Sendable {
            let id: String; let triggerKey: String; let triggerLabel: String; let steps: [String]
            let toneUsed: String; let outcome: Double; let observedDist: [String: Double]; let explicitImportance: Double; let timestampMs: Int64
        }
        struct RequestBody: Encodable, Sendable { let prior: PriorBody; let episodes: [EpisodeBody]; let minPlaybookSupport: Int }
        struct ResponseBody: Decodable, Sendable { let result: MorningPlaybookSummary }

        let ts = nowMs()
        let body = RequestBody(
            prior: PriorBody(expectedDist: ["calm": 0.6, "focused": 0.4], expectedMean: 0.5, expectedStd: 0.2),
            episodes: [
                EpisodeBody(id: "morning-focus-1", triggerKey: "morning_start", triggerLabel: "First hour of the day",
                            steps: ["Name one priority before opening messages", "Take two slow breaths before your first call"],
                            toneUsed: "warm_direct", outcome: 0.82, observedDist: ["calm": 0.2, "focused": 0.8], explicitImportance: 0.75, timestampMs: ts - 86_400_000),
                EpisodeBody(id: "morning-focus-2", triggerKey: "morning_start", triggerLabel: "First hour of the day",
                            steps: ["Name one priority before opening messages", "Protect a 45-minute deep block"],
                            toneUsed: "warm_direct", outcome: 0.78, observedDist: ["calm": 0.25, "focused": 0.75], explicitImportance: 0.75, timestampMs: ts),
            ],
            minPlaybookSupport: 2
        )
        do {
            let data = try await api.data("/api/twin/sleep-consolidation", method: "POST", json: body)
            guard generation == token else { return }
            playbook = try JSONDecoder().decode(ResponseBody.self, from: data).result
            playbookStatus = .ready
        } catch {
            guard generation == token else { return }
            playbookStatus = mapError(error, fallback: "Couldn't load the sample morning playbook right now.")
        }
    }

    public func runCounterfactual(sleepHoursTarget: Double, lateMeetingsTarget: Double, hadCrisis: Bool) async {
        if hadCrisis { reset(); return }
        let token = generation; causalStatus = .loading
        let sleep = min(10.0, max(4.0, sleepHoursTarget.isFinite ? sleepHoursTarget : 7.5))
        let meetings = min(6.0, max(0.0, lateMeetingsTarget.isFinite ? lateMeetingsTarget : 1.0))

        struct GraphBody: Encodable, Sendable { let variables: [String]; let parents: [String: [String]] }
        struct RequestBody: Encodable, Sendable {
            let graph: GraphBody; let observations: [[String: Double]]; let targetVariable: String
            let observedDay: [String: Double]; let interventions: [String: Double]
        }
        struct ResponseBody: Decodable, Sendable { let topDrivers: [CausalDriverItem]; let counterfactual: CounterfactualOutcome? }

        let body = RequestBody(
            graph: GraphBody(
                variables: ["sleep_hours", "late_meetings", "energy", "focus"],
                parents: ["sleep_hours": [], "late_meetings": [], "energy": ["sleep_hours", "late_meetings"], "focus": ["energy", "late_meetings"]]
            ),
            observations: [
                ["sleep_hours": 6.0, "late_meetings": 3.0, "energy": 4.8, "focus": 5.0],
                ["sleep_hours": 7.5, "late_meetings": 1.0, "energy": 7.8, "focus": 8.0],
                ["sleep_hours": 8.0, "late_meetings": 0.0, "energy": 8.6, "focus": 8.7],
                ["sleep_hours": 5.5, "late_meetings": 4.0, "energy": 3.9, "focus": 4.1],
                ["sleep_hours": 7.0, "late_meetings": 2.0, "energy": 6.7, "focus": 6.9],
                ["sleep_hours": 8.2, "late_meetings": 1.0, "energy": 8.4, "focus": 8.5],
            ],
            targetVariable: "focus",
            observedDay: ["sleep_hours": 6.5, "late_meetings": 3.0, "energy": 5.6, "focus": 5.8],
            interventions: ["sleep_hours": sleep, "late_meetings": meetings]
        )
        do {
            let data = try await api.data("/api/ambient-mode/scm/analyze", method: "POST", json: body)
            guard generation == token else { return }
            let decoded = try JSONDecoder().decode(ResponseBody.self, from: data)
            causalDrivers = decoded.topDrivers; counterfactual = decoded.counterfactual; causalStatus = .ready
        } catch {
            guard generation == token else { return }
            causalStatus = mapError(error, fallback: "Couldn't run the sample what-if simulation right now.")
        }
    }

    public func evaluateDecisionWisdom(newCapsule: DecisionCapsuleDraft? = nil, domainQuery: String = "career", hadCrisis: Bool) async {
        if hadCrisis { reset(); return }
        if let cap = newCapsule {
            let rule = cap.personalRule.trimmingCharacters(in: .whitespacesAndNewlines)
            if !rule.isEmpty {
                let dom = cap.domain.trimmingCharacters(in: .whitespacesAndNewlines)
                savedCapsules.append(DecisionCapsuleDraft(domain: dom.isEmpty ? "life" : dom, personalRule: String(rule.prefix(240)), horizonDays: cap.horizonDays, predictedOutcome: cap.predictedOutcome, realizedOutcome: cap.realizedOutcome))
                if savedCapsules.count > 20 { savedCapsules.removeFirst(savedCapsules.count - 20) }
            }
        }
        let token = generation; wisdomStatus = .loading
        struct IntentionBody: Encodable, Sendable { let id: String; let prompt: String; let topicTags: [String]; let status: String }
        struct CueBody: Encodable, Sendable { let topicTags: [String]; let nowMs: Int64 }
        struct DecisionRecordBody: Encodable, Sendable {
            let decisionId: String; let domain: String; let contextTags: [String]; let predictedOutcome: Double
            let realizedOutcome: Double; let horizonDays: Int; let personalRule: String; let reviewedAtMs: Int64
        }
        struct QueryBody: Encodable, Sendable { let domain: String; let contextTags: [String]; let limit: Int }
        struct RequestBody: Encodable, Sendable {
            let intentions: [IntentionBody]; let cue: CueBody; let decisionRecords: [DecisionRecordBody]; let decisionQuery: QueryBody
        }
        struct ResponseBody: Decodable, Sendable {
            let triggered: [TriggeredIntentionItem]; let lessons: [WisdomLessonItem]; let surfacedLessons: [WisdomLessonItem]
        }

        let dom = domainQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "career" : domainQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        let capsules = savedCapsules.isEmpty
            ? [DecisionCapsuleDraft(domain: dom, personalRule: "Sleep on big commitments overnight before saying yes.", horizonDays: 30, predictedOutcome: 0.4, realizedOutcome: 0.85)]
            : savedCapsules
        let ts = nowMs()
        let body = RequestBody(
            intentions: [IntentionBody(id: "check-tradeoff", prompt: "Revisit your own rule before locking in a major commitment.", topicTags: [dom.lowercased(), "decision"], status: "armed")],
            cue: CueBody(topicTags: [dom.lowercased(), "decision"], nowMs: ts),
            decisionRecords: capsules.enumerated().map { i, c in
                DecisionRecordBody(decisionId: "capsule-\(i + 1)", domain: c.domain, contextTags: [c.domain.lowercased(), "decision"],
                                   predictedOutcome: c.predictedOutcome, realizedOutcome: c.realizedOutcome, horizonDays: c.horizonDays, personalRule: c.personalRule, reviewedAtMs: ts)
            },
            decisionQuery: QueryBody(domain: dom, contextTags: [dom.lowercased(), "decision"], limit: 5)
        )
        do {
            let data = try await api.data("/api/frontier/wisdom/prospective", method: "POST", json: body)
            guard generation == token else { return }
            let decoded = try JSONDecoder().decode(ResponseBody.self, from: data)
            triggeredIntentions = decoded.triggered
            wisdomLessons = decoded.surfacedLessons.isEmpty ? decoded.lessons : decoded.surfacedLessons
            wisdomStatus = .ready
        } catch {
            guard generation == token else { return }
            wisdomStatus = mapError(error, fallback: "Couldn't open your decision time capsule right now.")
        }
    }

    public func runHonestMirror(domainLabel: String, confidence: Double? = nil, stakes: Double = 0.8, style: RehearsalStyle, hadCrisis: Bool) async {
        if hadCrisis { reset(); return }
        let token = generation; rehearsalStatus = .loading
        struct RequestBody: Encodable, Sendable {
            let claimConfidence: Double; let supportingEvidenceCount: Int; let counterEvidenceCount: Int
            let stakes: Double; let domainRegretRate: Double; let candidateAgreement: Double; let candidateFalsification: Double; let domainLabel: String
        }
        struct ResponseBody: Decodable, Sendable { let assessment: EpistemicAssessmentItem }

        let conf = confidence ?? style.defaultConfidence
        let trimmed = String(domainLabel.trimmingCharacters(in: .whitespacesAndNewlines).prefix(48))
        let body = RequestBody(
            claimConfidence: min(1, max(0, conf.isFinite ? conf : style.defaultConfidence)),
            supportingEvidenceCount: style.supportingEvidenceCount, counterEvidenceCount: 1,
            stakes: min(1, max(0, stakes.isFinite ? stakes : 0.8)), domainRegretRate: 0.35,
            candidateAgreement: style.candidateAgreement, candidateFalsification: style.candidateFalsification,
            domainLabel: trimmed.isEmpty ? "hard conversation" : trimmed
        )
        do {
            let data = try await api.data("/api/vibe/epistemic-check", method: "POST", json: body)
            guard generation == token else { return }
            rehearsalAssessment = try JSONDecoder().decode(ResponseBody.self, from: data).assessment
            rehearsalStatus = .ready
        } catch {
            guard generation == token else { return }
            rehearsalStatus = mapError(error, fallback: "Couldn't prepare that rehearsal right now.")
        }
    }

    private func mapError(_ error: Error, fallback: String) -> FrontierEngineStatus {
        guard let apiError = error as? FerniAPIError else { return .failed(fallback) }
        switch apiError {
        case .status(404): return .unavailable
        case .notSignedIn: return .failed("Sign in to open your coaching studio.")
        default: return .failed(fallback)
        }
    }
}
