import Foundation

/// App config from `GET /api/app-config/ios`: whether this build is too old to
/// keep using, and the remote `crisisMode` kill switch.
///
/// Contract (`docs/api/app-config-ios.md`):
/// `GET /api/app-config/ios` → `{ "minimumBuild": 42, "message": "…", "crisisMode": true }`.
/// - Update gate: a missing route, an error or a malformed answer means no
///   requirement; the check can only block a build the server explicitly names
///   as too old.
/// - Crisis mode: fails safe to `true`. Omitted, `null`, malformed/non-boolean,
///   or a failed fetch all keep `crisisModeEnabled == true`; only an explicit
///   `false` turns it off.
@MainActor
@Observable
public final class MinimumBuild {
    public private(set) var updateRequired = false
    /// The server's words for the update screen, if it sent any.
    public private(set) var message: String?
    /// Whether crisis mode is enabled (remote kill switch). Fail-safe default `true`.
    public private(set) var crisisModeEnabled = true

    private let api: FerniAPI
    private let currentBuild: Int?

    /// - Parameter currentBuild: this build's CFBundleVersion.
    public init(api: FerniAPI, currentBuild: Int?) {
        self.api = api
        self.currentBuild = currentBuild
    }

    public func check() async {
        guard let data = try? await api.data("/api/app-config/ios"),
              let answer = Self.parse(data) else { return }
        updateRequired = Self.required(current: currentBuild, minimum: answer.minimumBuild)
        message = updateRequired ? answer.message : nil
        crisisModeEnabled = Self.isCrisisModeEnabled(answer.crisisMode)
    }

    struct Answer: Decodable {
        let minimumBuild: Int?
        let message: String?
        let crisisMode: Bool?

        private enum CodingKeys: String, CodingKey {
            case minimumBuild, message, crisisMode
        }

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            minimumBuild = try? container.decodeIfPresent(Int.self, forKey: .minimumBuild)
            message = try? container.decodeIfPresent(String.self, forKey: .message)
            crisisMode = try? container.decodeIfPresent(Bool.self, forKey: .crisisMode)
        }
    }

    static func parse(_ data: Data) -> Answer? { try? JSONDecoder().decode(Answer.self, from: data) }

    /// Only a known build below a known minimum must update.
    static func required(current: Int?, minimum: Int?) -> Bool {
        guard let current, let minimum else { return false }
        return current < minimum
    }

    /// Only an explicit `false` turns crisis mode off; nil/omitted/true keep it on.
    static func isCrisisModeEnabled(_ flag: Bool?) -> Bool {
        flag != false
    }
}
