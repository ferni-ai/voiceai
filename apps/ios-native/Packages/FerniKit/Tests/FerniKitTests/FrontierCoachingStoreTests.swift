import Foundation
import XCTest
@testable import FerniKit

@MainActor
final class FrontierCoachingStoreTests: XCTestCase {
    private func makeAPI(
        status: Int = 200,
        body: String = "{}",
        capture: (@Sendable (URLRequest) -> Void)? = nil
    ) -> FerniAPI {
        let data = Data(body.utf8)
        return FerniAPI(
            baseURL: URL(string: "https://ferni.example")!,
            idToken: { _ in "test-firebase-token" },
            send: { req in
                capture?(req)
                let res = HTTPURLResponse(url: req.url!, statusCode: status, httpVersion: nil, headerFields: nil)!
                return (data, res)
            }
        )
    }

    func testSamplePreviewBannersExplicitlyDiscloseExampleData() {
        XCTAssertTrue(FrontierCoachingStore.playbookSampleBanner.contains("Sample preview"))
        XCTAssertTrue(FrontierCoachingStore.playbookSampleBanner.lowercased().contains("example"))
        XCTAssertTrue(FrontierCoachingStore.causalSampleBanner.contains("Sample preview"))
        XCTAssertTrue(FrontierCoachingStore.causalSampleBanner.lowercased().contains("example"))
    }

    func testMorningPlaybookDecodesRealSleepConsolidationResponse() async {
        let payload = """
        {"success":true,"result":{"replayedCount":2,"skippedRoutineCount":0,"highSurpriseIds":["morning-focus-1"],"distilledPlaybooks":[{"playbookId":"pb-1","triggerKey":"morning_start","triggerLabel":"First hour of the day","steps":["Name one priority"],"preferredTone":"warm_direct","successRate":1.0,"meanOutcome":0.8,"sampleCount":2}],"cautionLessons":[],"nextDayBrief":["Protect the first 45 minutes."]}}
        """
        let box = RequestCaptureBox()
        let store = FrontierCoachingStore(api: makeAPI(body: payload) { box.record($0) })
        await store.refreshMorningPlaybook(hadCrisis: false)
        XCTAssertEqual(box.last?.url?.path, "/api/twin/sleep-consolidation")
        XCTAssertEqual(store.playbookStatus, .ready)
        XCTAssertEqual(store.playbook?.distilledPlaybooks.first?.triggerLabel, "First hour of the day")
        XCTAssertEqual(store.playbook?.nextDayBrief, ["Protect the first 45 minutes."])
    }

    func testCausalCounterfactualDecodesDriversAndDeltas() async {
        let payload = """
        {"success":true,"topDrivers":[{"cause":"sleep_hours","target":"focus","totalEffectPerUnit":0.92,"direction":"positive"}],"counterfactual":{"observed":{"focus":5.8,"energy":5.6},"intervened":{"sleep_hours":8.0,"late_meetings":1.0},"counterfactual":{"focus":7.6,"energy":7.4},"deltas":{"focus":1.8,"energy":1.8}}}
        """
        let box = RequestCaptureBox()
        let store = FrontierCoachingStore(api: makeAPI(body: payload) { box.record($0) })
        await store.runCounterfactual(sleepHoursTarget: 8.0, lateMeetingsTarget: 1.0, hadCrisis: false)
        XCTAssertEqual(box.last?.url?.path, "/api/ambient-mode/scm/analyze")
        XCTAssertEqual(store.causalStatus, .ready)
        XCTAssertEqual(store.causalDrivers.first?.cause, "sleep_hours")
        XCTAssertEqual(store.counterfactual?.deltas["focus"], 1.8)
    }

    func testDecisionWisdomSynthesizesAndSurfacesLessons() async {
        let payload = """
        {"success":true,"triggered":[{"id":"check-tradeoff","prompt":"Revisit your own rule.","matchedOn":["topic:career"],"matchScore":0.6}],"lessons":[],"surfacedLessons":[{"decisionId":"capsule-1","domain":"career","contextTags":["career"],"calibrationError":0.2,"outcomeClass":"asymmetric_win","personalRule":"Sleep on big offers overnight.","horizonDays":90}]}
        """
        let store = FrontierCoachingStore(api: makeAPI(body: payload))
        await store.evaluateDecisionWisdom(
            newCapsule: DecisionCapsuleDraft(domain: "career", personalRule: "Sleep on big offers overnight.", horizonDays: 90),
            domainQuery: "career", hadCrisis: false
        )
        XCTAssertEqual(store.wisdomStatus, .ready)
        XCTAssertEqual(store.triggeredIntentions.count, 1)
        XCTAssertEqual(store.wisdomLessons.first?.personalRule, "Sleep on big offers overnight.")
        XCTAssertEqual(store.wisdomLessons.first?.horizonDays, 90)
    }

    func testHonestMirrorSendsCalibratedBasilProbeAndDecodesAssessment() async throws {
        let payload = """
        {"success":true,"assessment":{"stance":"rationalization","objectivePosterior":0.52,"overconfidenceGap":0.3,"basilSycophancyScore":0.42,"sycophancyBlocked":true,"calibratedFrictionDirective":"Stay warm and honest. Gently name the tension."}}
        """
        let box = RequestCaptureBox()
        let store = FrontierCoachingStore(api: makeAPI(body: payload) { box.record($0) })
        await store.runHonestMirror(domainLabel: "scope negotiation", style: .candidPressureTest, hadCrisis: false)
        let reqBody = try XCTUnwrap(box.last?.httpBody)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: reqBody) as? [String: Any])
        XCTAssertEqual(json["candidateAgreement"] as? Double, 0.9)
        XCTAssertEqual(json["candidateFalsification"] as? Double, 0.1)
        XCTAssertEqual(store.rehearsalStatus, .ready)
        XCTAssertEqual(store.rehearsalAssessment?.sycophancyBlocked, true)
    }

    func testServerFlagOff404MapsCleanlyToUnavailable() async {
        let store = FrontierCoachingStore(api: makeAPI(status: 404, body: "{}"))
        await store.refreshMorningPlaybook(hadCrisis: false)
        await store.runCounterfactual(sleepHoursTarget: 8.0, lateMeetingsTarget: 0.0, hadCrisis: false)
        await store.evaluateDecisionWisdom(hadCrisis: false)
        await store.runHonestMirror(domainLabel: "talk", style: .warmSparring, hadCrisis: false)
        XCTAssertEqual(store.playbookStatus, .unavailable)
        XCTAssertEqual(store.causalStatus, .unavailable)
        XCTAssertEqual(store.wisdomStatus, .unavailable)
        XCTAssertEqual(store.rehearsalStatus, .unavailable)
    }

    func testCrisisFailClosedWipesPopulatedStateAndBlocksNetwork() async {
        let payload = """
        {"success":true,"assessment":{"stance":"evidence_grounded","objectivePosterior":0.8,"overconfidenceGap":0.05,"basilSycophancyScore":0.1,"sycophancyBlocked":false,"calibratedFrictionDirective":"Affirm clarity."}}
        """
        let box = RequestCaptureBox()
        let store = FrontierCoachingStore(api: makeAPI(body: payload) { box.record($0) })
        await store.runHonestMirror(domainLabel: "talk", style: .warmSparring, hadCrisis: false)
        XCTAssertEqual(store.rehearsalStatus, .ready)
        XCTAssertNotNil(store.rehearsalAssessment)

        let callsBefore = box.count
        await store.runHonestMirror(domainLabel: "talk", style: .warmSparring, hadCrisis: true)
        await store.refreshMorningPlaybook(hadCrisis: true)
        XCTAssertEqual(box.count, callsBefore)
        XCTAssertEqual(store.rehearsalStatus, .idle)
        XCTAssertNil(store.rehearsalAssessment)
    }

    func testResetMidFlightDeterministicallyDropsStaleResponse() async {
        let gate = AsyncGate()
        let payload = Data("""
        {"success":true,"assessment":{"stance":"evidence_grounded","objectivePosterior":0.8,"overconfidenceGap":0.05,"basilSycophancyScore":0.1,"sycophancyBlocked":false,"calibratedFrictionDirective":"Affirm clarity."}}
        """.utf8)
        let api = FerniAPI(
            baseURL: URL(string: "https://ferni.example")!,
            idToken: { _ in "tok" },
            send: { req in
                await gate.enterAndWait()
                return (payload, HTTPURLResponse(url: req.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
            }
        )
        let store = FrontierCoachingStore(api: api)
        let task = Task { await store.runHonestMirror(domainLabel: "talk", style: .warmSparring, hadCrisis: false) }
        await gate.waitUntilEntered()
        store.reset()
        await gate.open()
        await task.value
        XCTAssertNil(store.rehearsalAssessment)
        XCTAssertEqual(store.rehearsalStatus, .idle)
    }

    func testFrontierCoachingFlagDefaultsOffAndRejectsPlaceholder() {
        XCTAssertFalse(FrontierCoachingFlag.isOn(nil))
        XCTAssertFalse(FrontierCoachingFlag.isOn([FrontierCoachingFlag.infoKey: "NO"]))
        XCTAssertFalse(FrontierCoachingFlag.isOn([FrontierCoachingFlag.infoKey: "$(IOS_FRONTIER_COACHING)"]))
        XCTAssertTrue(FrontierCoachingFlag.isOn([FrontierCoachingFlag.infoKey: "YES"]))
        XCTAssertTrue(FrontierCoachingFlag.isOn([FrontierCoachingFlag.infoKey: true]))
    }
}

private final class RequestCaptureBox: @unchecked Sendable {
    private let lock = NSLock()
    private var requests: [URLRequest] = []
    func record(_ req: URLRequest) { lock.withLock { requests.append(req) } }
    var last: URLRequest? { lock.withLock { requests.last } }
    var count: Int { lock.withLock { requests.count } }
}

private actor AsyncGate {
    private var entered = false
    private var isOpen = false
    private var enterWaiters: [CheckedContinuation<Void, Never>] = []
    private var openWaiters: [CheckedContinuation<Void, Never>] = []

    func enterAndWait() async {
        entered = true
        let ready = enterWaiters; enterWaiters.removeAll()
        ready.forEach { $0.resume() }
        if isOpen { return }
        await withCheckedContinuation { openWaiters.append($0) }
    }

    func waitUntilEntered() async {
        if entered { return }
        await withCheckedContinuation { enterWaiters.append($0) }
    }

    func open() {
        isOpen = true
        let pending = openWaiters; openWaiters.removeAll()
        pending.forEach { $0.resume() }
    }
}
