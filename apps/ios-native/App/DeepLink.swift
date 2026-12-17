import FerniKit
import Foundation

/// Links into the app (`ferniapp://` and Universal Links). By default only
/// `ferniapp://healthkit/authorize` is handled with a calm note. When
/// `IOS_NATIVE_APPROVALS` is enabled, `https://app.ferni.ai/p/<id>` and
/// `ferniapp://approve/<id>` open the native Face ID confirmation sheet.
/// No link ever starts a call.
enum DeepLink: Equatable {
    case healthNotYet
    case approve(String)

    static func parse(_ url: URL, nativeApprovalsEnabled: Bool = NativeApprovalsFlag.isOn()) -> DeepLink? {
        if url.scheme == "ferniapp", url.host == "healthkit", url.path == "/authorize" {
            return .healthNotYet
        }
        if nativeApprovalsEnabled, let id = PendingActionStore.parseActionID(from: url) {
            return .approve(id)
        }
        return nil
    }
}
