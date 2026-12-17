import FerniKit
import Foundation

/// Dispatches felt-presence emotional signals from the room to `onEmotionalSignal`.
/// Defense in depth: stops immediately once `CrisisMarker.latestCallHadCrisis` is set
/// (in addition to `CallFeedback` / `EmotionalHapticsGate` fail-closed gating).
extension CallSession {
    func emitEmotionalSignal(from json: [String: Any]) {
        if CrisisMarker.isCrisisSignal(json) || (json["type"] as? String) == "connect_invite" {
            onConnectInvite?(json)
            return
        }
        guard !CrisisMarker.latestCallHadCrisis,
              let signal = EmotionalSignalMapper.signal(from: json) else { return }
        onEmotionalSignal?(signal)
    }

    func emitEmotionalSignal(fromAttributes attributes: [String: String]) {
        let signal = EmotionalSignalMapper.signal(fromAttributes: attributes)
        let isWhisperNow = (signal != nil)
        let enteredWhisper = isWhisperNow && !inWhisperRegister
        inWhisperRegister = isWhisperNow
        guard enteredWhisper, !CrisisMarker.latestCallHadCrisis, let signal else { return }
        onEmotionalSignal?(signal)
    }

    func applyExpression(from json: [String: Any]) {
        guard let result = ExpressionEventMapper.shared.processMessage(json) else { return }
        avatar.send(.expression(result.expression, hold: RemoteDuration.seconds(result.hold ?? result.duration)))
    }
}
