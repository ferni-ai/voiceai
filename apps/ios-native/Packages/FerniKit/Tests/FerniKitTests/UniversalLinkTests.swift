import Foundation
import XCTest
@testable import FerniKit

@MainActor
final class UniversalLinkTests: XCTestCase {
    func testParsesReferralAndApprovalLinksAndRetainsState() {
        let store = UniversalLinkStore()

        let grow = store.handle(URL(string: "https://app.ferni.ai/grow/k3j9x2-meadow")!)
        XCTAssertEqual(
            grow,
            .referral(code: "k3j9x2-meadow", canonicalURL: URL(string: "https://app.ferni.ai/grow/k3j9x2-meadow")!)
        )
        XCTAssertEqual(store.pendingReferralCode, "k3j9x2-meadow")

        let queryRef = UniversalLink.parse(URL(string: "https://app.ferni.ai/?ref=pine_42&utm_source=sms")!)
        XCTAssertEqual(
            queryRef,
            .referral(code: "pine_42", canonicalURL: URL(string: "https://app.ferni.ai/grow/pine_42")!)
        )

        let queryReferral = UniversalLink.parse(URL(string: "https://app.ferni.ai/?referral=oak-7")!)
        XCTAssertEqual(
            queryReferral,
            .referral(code: "oak-7", canonicalURL: URL(string: "https://app.ferni.ai/grow/oak-7")!)
        )

        let approval = store.handle(URL(string: "https://app.ferni.ai/p/pending_42")!)
        XCTAssertEqual(
            approval,
            .approval(id: "pending_42", canonicalURL: URL(string: "https://app.ferni.ai/p/pending_42")!)
        )
        XCTAssertEqual(store.pendingApprovalID, "pending_42")

        store.clear()
        XCTAssertNil(store.pendingReferralCode)
        XCTAssertNil(store.pendingApprovalID)
    }

    func testRejectsUnlistedHostsSchemesEmptySegmentsAndAuthCallbacks() {
        let rejected = [
            "http://app.ferni.ai/grow/k3j9x2-meadow",
            "https://evil.example/grow/k3j9x2-meadow",
            "https://app.ferni.ai/",
            "https://app.ferni.ai/?ref=",
            "https://app.ferni.ai/grow/",
            "https://app.ferni.ai/p/",
            "https://app.ferni.ai/p/..%2Fsecret",
            "https://app.ferni.ai/p/a..b",
            "https://app.ferni.ai/auth/google/callback?code=x&ref=y",
            "https://app.ferni.ai/__/auth/handler",
            "https://app.ferni.ai/privacy",
        ]
        for raw in rejected {
            XCTAssertNil(UniversalLink.parse(URL(string: raw)!), "expected nil for \(raw)")
        }
    }
}
