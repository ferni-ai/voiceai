import XCTest
@testable import FerniKit

final class OnDeviceMemoDistillerTests: XCTestCase {

    private struct StubFoundationBackend: LocalFoundationLanguageBackend {
        let isAvailable: Bool
        let result: Result<String, Error>

        func distillHeadline(from redactedText: String) async throws -> String {
            try result.get()
        }
    }

    private enum StubError: Error {
        case modelFailed
    }

    func testRedactsPiiAndFallsBackDeterministicallyWhenBackendUnavailable() async {
        let distiller = OnDeviceMemoDistiller(backend: UnavailableFoundationBackend())
        let raw = "Call alex@example.com at (555) 867-5309 about $450 invoice at https://billing.example.com/inv and account 987654321 tomorrow"
        let brief = await distiller.distill(rawMemo: raw)

        XCTAssertNotNil(brief)
        guard let brief else { return }
        XCTAssertTrue(brief.zeroNetwork)
        XCTAssertFalse(brief.usedFoundationModels)
        XCTAssertEqual(brief.actionKind, .followUp)
        XCTAssertEqual(brief.followUpWindow, .tomorrow)
        XCTAssertGreaterThanOrEqual(brief.redactedCount, 5)
        XCTAssertLessThanOrEqual(brief.headline.count, OnDeviceMemoDistiller.maxHeadlineChars)
        XCTAssertFalse(brief.headline.contains("alex@example.com"))
        XCTAssertFalse(brief.headline.contains("555"))
        XCTAssertFalse(brief.headline.contains("$450"))
        XCTAssertFalse(brief.headline.contains("billing.example.com"))
        XCTAssertFalse(brief.headline.contains("987654321"))
    }

    func testFailsClosedOnSafetyHoldAndEmptyInputs() async {
        let backend = StubFoundationBackend(isAvailable: true, result: .success("Should not run"))
        let distiller = OnDeviceMemoDistiller(backend: backend)

        let held = await distiller.distill(rawMemo: "Remind me to pick up groceries today", safetyHold: true)
        XCTAssertNil(held)

        let empty = await distiller.distill(rawMemo: "   \n\t  ")
        XCTAssertNil(empty)
    }

    func testUsesMockFoundationBackendClampsAndReRedactsOutput() async {
        let backend = StubFoundationBackend(
            isAvailable: true,
            result: .success("Book dinner today and email leak@example.com " + String(repeating: "x", count: 200))
        )
        let distiller = OnDeviceMemoDistiller(backend: backend)
        let brief = await distiller.distill(rawMemo: "Book a dinner table today for two")

        XCTAssertNotNil(brief)
        guard let brief else { return }
        XCTAssertTrue(brief.usedFoundationModels)
        XCTAssertTrue(brief.zeroNetwork)
        XCTAssertEqual(brief.actionKind, .errand)
        XCTAssertEqual(brief.followUpWindow, .today)
        XCTAssertLessThanOrEqual(brief.headline.count, OnDeviceMemoDistiller.maxHeadlineChars)
        XCTAssertFalse(brief.headline.contains("leak@example.com"))
    }

    func testFallsBackCleanlyWhenBackendThrowsOrReturnsMalformedText() async {
        let throwingDistiller = OnDeviceMemoDistiller(
            backend: StubFoundationBackend(isAvailable: true, result: .failure(StubError.modelFailed))
        )
        let recovered = await throwingDistiller.distill(rawMemo: "Remind me to submit the report on Friday")
        XCTAssertNotNil(recovered)
        XCTAssertEqual(recovered?.usedFoundationModels, false)
        XCTAssertEqual(recovered?.zeroNetwork, true)
        XCTAssertEqual(recovered?.actionKind, .reminder)
        XCTAssertEqual(recovered?.followUpWindow, .thisWeek)

        let malformedCases = ["   ", "```json\n{\"a\":1}\n```", "{\"headline\":\"raw\"}", "bad\u{0000}ctrl"]
        for badOutput in malformedCases {
            let malformedDistiller = OnDeviceMemoDistiller(
                backend: StubFoundationBackend(isAvailable: true, result: .success(badOutput))
            )
            let fallback = await malformedDistiller.distill(rawMemo: "Quiet reflection after a long walk")
            XCTAssertNotNil(fallback)
            XCTAssertEqual(fallback?.usedFoundationModels, false)
            XCTAssertEqual(fallback?.actionKind, .reflection)
            XCTAssertEqual(fallback?.followUpWindow, .anytime)
            XCTAssertEqual(fallback?.headline, "Quiet reflection after a long walk")
        }
    }

    func testOversizedInputIsBoundedCleanly() async {
        let distiller = OnDeviceMemoDistiller(backend: UnavailableFoundationBackend())
        let huge = String(repeating: "remember to bring water ", count: 300)
        let brief = await distiller.distill(rawMemo: huge)

        XCTAssertNotNil(brief)
        XCTAssertEqual(brief?.headline.count, OnDeviceMemoDistiller.maxHeadlineChars)
        XCTAssertEqual(brief?.zeroNetwork, true)
    }
}
