import Foundation

/// Where the app talks to, read once from the app's Info.plist.
///
/// `FerniAPIBaseURL` comes from the `FERNI_API_BASE_URL` build setting
/// (project.yml). It is the same origin the web app uses in production
/// (https://app.ferni.ai serves both the web app and its JSON API), so the
/// phone and the browser hit the same `/token` and `/api/...` routes.
public struct FerniConfig: Sendable, Equatable {
    public let apiBaseURL: URL

    public static let production = FerniConfig(apiBaseURL: URL(string: "https://app.ferni.ai")!)

    public init(apiBaseURL: URL) {
        self.apiBaseURL = apiBaseURL
    }

    /// Where the minimum-build update button sends the person (#2868 item 30).
    /// TestFlight builds (sandbox receipt or unconfigured App Store ID) open TestFlight;
    /// App Store builds with a numeric `FerniAppStoreID` open Ferni's exact App Store listing.
    public struct UpdateDestination: Sendable, Equatable {
        public let url: URL
        public let title: String

        public init(url: URL, title: String) {
            self.url = url
            self.title = title
        }
    }

    public static let testFlightURL = URL(string: "https://testflight.apple.com")!

    public static func updateDestination(
        info: [String: Any]? = Bundle.main.infoDictionary,
        receiptURL: URL? = Bundle.main.appStoreReceiptURL
    ) -> UpdateDestination {
        let isTestFlight = receiptURL?.lastPathComponent == "sandboxReceipt"
        if !isTestFlight,
           let rawID = (info?["FerniAppStoreID"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
           !rawID.isEmpty,
           rawID.count <= 20,
           rawID.unicodeScalars.allSatisfy({ $0.value >= 48 && $0.value <= 57 }),
           let listingURL = URL(string: "itms-apps://apps.apple.com/app/id\(rawID)")
        {
            return UpdateDestination(url: listingURL, title: "Update in App Store")
        }
        return UpdateDestination(url: testFlightURL, title: "Update in TestFlight")
    }

    /// The app's configuration; production when the key is absent or not an https URL.
    public static func fromBundle(_ info: [String: Any]? = Bundle.main.infoDictionary) -> FerniConfig {
        guard let raw = info?["FerniAPIBaseURL"] as? String,
              let url = URL(string: raw), url.scheme == "https", url.host != nil
        else { return .production }
        return FerniConfig(apiBaseURL: url)
    }
}
