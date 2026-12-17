import Foundation
import XCTest
@testable import FerniKit

/// Unit tests for Wave 1D (#3331) in-call Connect chip flag, token validation,
/// live TTL auto-expiry, D2 label screening, and sticky crisis suppression.
@MainActor
final class ConnectInviteTests: XCTestCase {
    private let validInvite = String(repeating: "a", count: 43)
    private let baseURL = URL(string: "https://app.ferni.ai")!

    func testFlagDefaultsOffAndAcceptsOnlyExplicitYesOrTrue() {
        XCTAssertFalse(ConnectChipFlag.isOn(nil))
        XCTAssertFalse(ConnectChipFlag.isOn([:]))
        XCTAssertFalse(ConnectChipFlag.isOn([ConnectChipFlag.infoKey: "NO"]))
        XCTAssertFalse(ConnectChipFlag.isOn([ConnectChipFlag.infoKey: "$(IOS_CONNECT_CHIP)"]))
        XCTAssertTrue(ConnectChipFlag.isOn([ConnectChipFlag.infoKey: "YES"]))
        XCTAssertTrue(ConnectChipFlag.isOn([ConnectChipFlag.infoKey: true]))
    }

    func testTokenValidationFragmentOnlyURLAndD2LabelScreening() {
        XCTAssertTrue(ConnectInviteController.isValidToken(validInvite))
        XCTAssertFalse(ConnectInviteController.isValidToken("too-short"))
        XCTAssertFalse(ConnectInviteController.isValidToken(String(repeating: "a", count: 44)))
        XCTAssertFalse(ConnectInviteController.isValidToken(String(repeating: "a", count: 42) + "!"))

        let now = Date(timeIntervalSince1970: 1_000)
        let offer = ConnectInviteController.parse(
            json: ["type": "connect_invite", "integration": "calendar", "invite": validInvite],
            now: now
        )
        XCTAssertEqual(offer?.label, "Connect Google Calendar")
        XCTAssertFalse(ConnectInviteController.containsAIWord(offer?.label ?? ""))
        XCTAssertFalse(ConnectInviteController.containsAIWord(offer?.consentLine ?? ""))

        // Server-supplied label containing "AI" falls back to brand-safe copy (D2).
        let aiOffer = ConnectInviteController.parse(
            json: ["type": "connect_invite", "integration": "calendar", "invite": validInvite, "label": "AI Calendar Sync"],
            now: now
        )
        XCTAssertEqual(aiOffer?.label, "Connect Google Calendar")

        let url = offer?.url(baseURL: baseURL)
        XCTAssertEqual(url?.absoluteString, "https://app.ferni.ai/connect#i=\(validInvite)")
        XCTAssertNil(url?.query, "Invite must ride the URL fragment, never the query string")

        XCTAssertNil(ConnectInviteController.parse(
            json: ["type": "connect_invite", "integration": "unknown", "invite": validInvite],
            now: now
        ))
    }

    func testEnforcesOnePerCallExpiryTapDismissalAndStickyCrisisSuppression() {
        let controller = ConnectInviteController()
        let start = Date(timeIntervalSince1970: 10_000)

        // Crisis call never accepts an offer, and stays sticky until resetForCall().
        XCTAssertFalse(controller.receive(
            json: ["type": "connect_invite", "integration": "calendar", "invite": validInvite],
            now: start,
            hadCrisis: true
        ))
        XCTAssertFalse(controller.receive(
            json: ["type": "connect_invite", "integration": "calendar", "invite": validInvite],
            now: start.addingTimeInterval(1),
            hadCrisis: false
        ))
        XCTAssertNil(controller.activeOffer)

        controller.resetForCall()
        XCTAssertTrue(controller.receive(
            json: ["type": "connect_invite", "integration": "calendar", "invite": validInvite],
            now: start,
            hadCrisis: false
        ))
        let secondInvite = String(repeating: "b", count: 43)
        XCTAssertFalse(controller.receive(
            json: ["type": "connect_invite", "integration": "calendar", "invite": secondInvite],
            now: start.addingTimeInterval(5),
            hadCrisis: false
        ))
        XCTAssertEqual(controller.activeOffer?.invite, validInvite)

        // Tapping consumes the offer and clears the chip.
        let url = controller.consume(baseURL: baseURL, now: start.addingTimeInterval(10))
        XCTAssertEqual(url?.absoluteString, "https://app.ferni.ai/connect#i=\(validInvite)")
        XCTAssertNil(controller.activeOffer)

        // Mid-offer crisis clears the chip immediately and blocks further offers on that call.
        controller.resetForCall()
        XCTAssertTrue(controller.receive(
            json: ["type": "connect_invite", "integration": "calendar", "invite": validInvite],
            now: start,
            hadCrisis: false
        ))
        controller.markCrisis()
        XCTAssertNil(controller.activeOffer)
        XCTAssertFalse(controller.receive(
            json: ["type": "connect_invite", "integration": "calendar", "invite": secondInvite],
            now: start.addingTimeInterval(2),
            hadCrisis: false
        ))
    }

    func testAutoExpiresVisibleOfferAfterTTL() async {
        let controller = ConnectInviteController(ttlSeconds: 0.05)
        XCTAssertTrue(controller.receive(
            json: ["type": "connect_invite", "integration": "calendar", "invite": validInvite],
            hadCrisis: false
        ))
        XCTAssertNotNil(controller.activeOffer)

        let deadline = ContinuousClock.now + .seconds(2)
        while controller.activeOffer != nil, ContinuousClock.now < deadline {
            try? await Task.sleep(for: .milliseconds(10))
        }
        XCTAssertNil(controller.activeOffer, "Visible connect chip must auto-expire when TTL elapses")
    }
}
