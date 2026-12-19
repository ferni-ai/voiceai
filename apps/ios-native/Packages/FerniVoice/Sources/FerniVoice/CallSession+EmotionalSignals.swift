import FerniDesign
import FerniKit
import Foundation

/// Dispatches felt-presence emotional signals and alive avatar pipes
/// (`music_bpm`, `guest_micro_react`, `ambient_weather`) from the room.
/// Defense in depth: stops immediately once `CrisisMarker.latestCallHadCrisis` is set
/// (in addition to `CallFeedback` / `EmotionalHapticsGate` fail-closed gating).
extension CallSession {
    private func syncAlivePipeGates() {
        let crisis = CrisisMarker.thisCall || CrisisMarker.latestCallHadCrisis
        avatar.crisisState = crisis ? .acute : .none
        avatar.aliveGuestReactionsEnabled = LivingCraftFlag.isOn() && !crisis
    }

    func emitEmotionalSignal(from json: [String: Any]) {
        syncAlivePipeGates()
        avatar.consumeSideEvent(json)
        guard !CrisisMarker.latestCallHadCrisis,
              let signal = EmotionalSignalMapper.signal(from: json) else { return }
        onEmotionalSignal?(signal)
    }

    func emitEmotionalSignal(fromAttributes attributes: [String: String]) {
        syncAlivePipeGates()
        avatar.consumeAttributes(attributes)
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
