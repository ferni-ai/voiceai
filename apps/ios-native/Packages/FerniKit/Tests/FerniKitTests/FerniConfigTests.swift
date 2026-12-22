import Foundation
import XCTest
@testable import FerniKit

final class FerniConfigTests: XCTestCase {

    func testTheAppTalksToTheBaseURLItWasBuiltWith() {
        let config = FerniConfig.fromBundle(["FerniAPIBaseURL": "https://dev.ferni.example"])
        XCTAssertEqual(config.apiBaseURL.absoluteString, "https://dev.ferni.example")
    }

    /// A missing or unexpanded build setting must not send the app nowhere.
    func testMissingOrBrokenSettingFallsBackToProduction() {
        XCTAssertEqual(FerniConfig.fromBundle([:]), .production)
        XCTAssertEqual(FerniConfig.fromBundle(["FerniAPIBaseURL": "$(FERNI_API_BASE_URL)"]), .production)
        XCTAssertEqual(FerniConfig.fromBundle(["FerniAPIBaseURL": "http://plain.example"]), .production)
        XCTAssertEqual(FerniConfig.production.apiBaseURL.absoluteString, "https://app.ferni.ai")
    }

    /// #2868 item 30 (#5693 F2): App Store builds open Ferni's exact App Store listing,
    /// while TestFlight / unconfigured builds open TestFlight (never the generic App Store front page).
    func testUpdateDestinationUsesAppStoreListingOrTestFlight() {
        let store = FerniConfig.updateDestination(
            info: ["FerniAppStoreID": "6741234567"],
            receiptURL: URL(fileURLWithPath: "/App/StoreKit/receipt")
        )
        XCTAssertEqual(store.url.absoluteString, "itms-apps://apps.apple.com/app/id6741234567")
        XCTAssertEqual(store.title, "Update in App Store")

        let beta = FerniConfig.updateDestination(
            info: ["FerniAppStoreID": "6741234567"],
            receiptURL: URL(fileURLWithPath: "/App/StoreKit/sandboxReceipt")
        )
        XCTAssertEqual(beta.url.absoluteString, "https://testflight.apple.com")
        XCTAssertEqual(beta.title, "Update in TestFlight")

        let unconfigured = FerniConfig.updateDestination(info: [:], receiptURL: nil)
        XCTAssertEqual(unconfigured.url.absoluteString, "https://testflight.apple.com")

        let malformed = FerniConfig.updateDestination(
            info: ["FerniAppStoreID": "12345/evil"],
            receiptURL: URL(fileURLWithPath: "/App/StoreKit/receipt")
        )
        XCTAssertEqual(malformed.url.absoluteString, "https://testflight.apple.com")
    }
}
