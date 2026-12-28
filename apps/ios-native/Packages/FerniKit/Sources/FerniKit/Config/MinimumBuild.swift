import Foundation

/// App config from `GET /api/app-config/ios`: whether this build is too old to
/// keep using, and the remote `crisisMode` kill switch.
///
/// Contract (`docs/api/app-config-ios.md`):
/// `GET /api/app-config/ios` → `{ "minimumBuild": "2026121605.35", "message": "…", "crisisMode": true }`
/// (`minimumBuild` may also be a JSON integer like `42` for single-component builds).
/// - Update gate: a missing route, an error or a malformed answer means no
///   requirement; the check can only block a build the server explicitly names
///   as too old.
/// - Crisis mode: fails safe to `true`. Omitted, `null`, malformed/non-boolean,
///   or a failed fetch all keep `crisisModeEnabled == true`; only an explicit
///   `false` turns it off.
@MainActor
@Observable
public final class MinimumBuild {
    /// A positive Apple `CFBundleVersion` (1–3 dot-separated ASCII integers,
    /// e.g. `42`, `2026121605.35`, `2026121605.35.1`), compared component-by-component
    /// with trailing zero components normalized away (`1.0 == 1`, `1.2 < 1.10`).
    public struct BuildNumber: Equatable, Comparable, Sendable {
        let components: [Int]

        public init?(_ integer: Int) {
            guard integer > 0 else { return nil }
            components = [integer]
        }

        public init?(_ raw: String) {
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { return nil }
            let segments = trimmed.split(separator: ".", omittingEmptySubsequences: false)
            guard (1...3).contains(segments.count) else { return nil }

            var parsed: [Int] = []
            parsed.reserveCapacity(segments.count)
            for segment in segments {
                guard (1...10).contains(segment.count),
                      segment.unicodeScalars.allSatisfy({ ("0"..."9").contains($0) }),
                      let value = Int(segment) else {
                    return nil
                }
                parsed.append(value)
            }
            guard parsed.contains(where: { $0 > 0 }) else { return nil }
            while parsed.count > 1, parsed.last == 0 {
                parsed.removeLast()
            }
            components = parsed
        }

        public static func < (lhs: BuildNumber, rhs: BuildNumber) -> Bool {
            lhs.components.lexicographicallyPrecedes(rhs.components)
        }
    }

    public private(set) var updateRequired = false
    /// The server's words for the update screen, if it sent any.
    public private(set) var message: String?
    /// Whether crisis mode is enabled (remote kill switch). Fail-safe default `true`.
    public private(set) var crisisModeEnabled = true

    private let api: FerniAPI
    private let currentBuild: BuildNumber?

    /// - Parameter currentBuild: this build's raw `CFBundleVersion` string (e.g. `"2026121605.35"` or `"42"`).
    public init(api: FerniAPI, currentBuild: String?) {
        self.api = api
        self.currentBuild = currentBuild.flatMap(BuildNumber.init)
    }

    /// Convenience initializer for integer build numbers.
    public init(api: FerniAPI, currentBuild: Int?) {
        self.api = api
        self.currentBuild = currentBuild.flatMap(BuildNumber.init)
    }

    public func check() async {
        guard let data = try? await api.data("/api/app-config/ios"),
              let answer = Self.parse(data) else { return }
        updateRequired = Self.required(current: currentBuild, minimum: answer.minimumBuild)
        message = updateRequired ? answer.message : nil
        crisisModeEnabled = Self.isCrisisModeEnabled(answer.crisisMode)
    }

    struct Answer: Decodable {
        let minimumBuild: BuildNumber?
        let message: String?
        let crisisMode: Bool?

        private enum CodingKeys: String, CodingKey {
            case minimumBuild, message, crisisMode
        }

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            if (try? container.decode(Bool.self, forKey: .minimumBuild)) != nil {
                minimumBuild = nil
            } else if let intValue = try? container.decode(Int.self, forKey: .minimumBuild) {
                minimumBuild = BuildNumber(intValue)
            } else if let stringValue = try? container.decode(String.self, forKey: .minimumBuild) {
                minimumBuild = BuildNumber(stringValue)
            } else {
                minimumBuild = nil
            }
            message = try? container.decodeIfPresent(String.self, forKey: .message)
            crisisMode = try? container.decodeIfPresent(Bool.self, forKey: .crisisMode)
        }
    }

    static func parse(_ data: Data) -> Answer? { try? JSONDecoder().decode(Answer.self, from: data) }

    /// Only a known build below a known minimum must update.
    static func required(current: BuildNumber?, minimum: BuildNumber?) -> Bool {
        guard let current, let minimum else { return false }
        return current < minimum
    }

    /// Only an explicit `false` turns crisis mode off; nil/omitted/true keep it on.
    static func isCrisisModeEnabled(_ flag: Bool?) -> Bool {
        flag != false
    }
}
