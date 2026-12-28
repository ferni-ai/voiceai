import FerniKit
import Foundation

/// Handles `conversation_end`, `conversation_hold`, and `conversation_continue`
/// data messages on `CallSession` (#2463).
///
/// Safety invariant: a crisis call NEVER auto-disconnects on `conversation_end`.
/// If a crisis signal lands while a goodbye disconnect is pending, the pending
/// disconnect is cancelled immediately and the avatar leaves the goodbye state.
extension CallSession {
    func handleConversationEnd(from json: [String: Any], source: any VoiceRoom) {
        if CrisisMarker.latestCallHadCrisis {
            cancelPendingConversationEnd(reopenAvatar: true)
            return
        }
        guard let signal = ConversationEndSignal.parse(json) else { return }
        switch signal {
        case .end(let reason, let delay):
            guard phase == .live else { return }
            let deadline = conversationEnd.schedule(reason: reason, delay: delay, now: now())
            avatar.send(.conversationEnding(warm: reason != "agent_exit"))
            scheduleConversationEndTask(until: deadline, source: source)
        case .hold:
            guard phase == .live, let deadline = conversationEnd.hold(now: now()) else { return }
            scheduleConversationEndTask(until: deadline, source: source)
        case .continue:
            cancelPendingConversationEnd(reopenAvatar: true)
        }
    }

    func cancelPendingConversationEnd(reopenAvatar: Bool) {
        let wasPending = conversationEnd.cancel()
        conversationEndTask?.cancel()
        conversationEndTask = nil
        if reopenAvatar, wasPending || avatar.pose == .departing {
            avatar.send(.conversationContinued)
        }
    }

    private func scheduleConversationEndTask(until deadline: ContinuousClock.Instant, source: any VoiceRoom) {
        conversationEndTask?.cancel()
        let wait = max(.zero, deadline - now())
        conversationEndTask = Task { [weak self] in
            if wait > .zero {
                try? await Task.sleep(for: wait)
            }
            guard !Task.isCancelled, let self else { return }
            guard self.isCurrentRoom(source),
                  self.phase == .live,
                  self.conversationEnd.isEnding,
                  !CrisisMarker.latestCallHadCrisis else {
                return
            }
            self.conversationEnd.cancel()
            self.conversationEndTask = nil
            await self.finish(byPerson: false)
        }
    }
}
