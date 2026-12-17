import Foundation
import XCTest
@testable import FerniKit

/// Unit tests for Wave 1D (#3331) in-call Connect chip flag, token validation, TTL, and crisis suppression.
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

    func testTokenValidationAndFragmentOnlyURL() {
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
        XCTAssertFalse(offer?.label.localizedCaseInsensitiveContains(" ai ") ?? true)
        XCTAssertFalse(offer?.consentLine.localizedCaseInsensitiveContains(" ai ") ?? true)

        let url = offer?.url(baseURL: baseURL)
        XCTAssertEqual(url?.absoluteString, "https://app.ferni.ai/connect#i=\(validInvite)")
        XCTAssertNil(url?.query, "Invite must ride the URL fragment, never the query string")

        // Unsupported integration fails closed.
        XCTAssertNil(ConnectInviteController.parse(
            json: ["type": "connect_invite", "integration": "unknown", "invite": validInvite],
            now: now
        ))
    }

    func testEnforcesOnePerCallExpiryTapDismissalAndCrisisSuppression() {
        let controller = ConnectInviteController()
        let start = Date(timeIntervalSince1970: 10_000)

        // Crisis call never accepts an offer.
        XCTAssertFalse(controller.receive(
            json: ["type": "connect_invite", "integration": "calendar", "invite": validInvite],
            now: start,
            hadCrisis: true
        ))
        XCTAssertNil(controller.activeOffer)

        // First valid offer appears; a second offer on the same call is ignored.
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

        // Resetting for a new call allows a fresh offer, which expires at 30 minutes.
        controller.resetForCall()
        XCTAssertTrue(controller.receive(
            json: ["type": "connect_invite", "integration": "calendar", "invite": secondInvite],
            now: start,
            hadCrisis: false
        ))
        controller.expireIfNeeded(now: start.addingTimeInterval(ConnectInviteController.ttlSeconds))
        XCTAssertNil(controller.activeOffer)

        // Crisis arriving while a chip is visible clears it immediately.
        controller.resetForCall()
        XCTAssertTrue(controller.receive(
            json: ["type": "connect_invite", "integration": "calendar", "invite": validInvite],
            now: start,
            hadCrisis: false
        ))
        XCTAssertFalse(controller.receive(
            json: ["type": "connect_invite", "integration": "calendar", "invite": secondInvite],
            now: start.addingTimeInterval(1),
            hadCrisis: true
        ))
        XCTAssertNil(controller.activeOffer)
    }
}
