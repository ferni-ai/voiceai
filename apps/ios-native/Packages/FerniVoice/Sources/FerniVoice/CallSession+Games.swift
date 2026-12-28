import FerniKit
import Foundation
import os

/// LiveKit data-channel payload to launch a voice or reflection game with Ferni.
/// Matches the exact wire contract in `apps/web/src/ui/game-picker.ui.ts`.
public struct VoiceGameStartPayload: Codable, Equatable, Sendable {
    public let type: String
    public let gameType: String
    public let gameCategory: String
    public let requestId: String
    public let timestamp: Int64

    public init(gameID: String, category: PlayGame.Category, isTextGame: Bool, requestID: String, timestampMs: Int64) {
        self.type = isTextGame ? "text_game_start_request" : "game_start_request"
        self.gameType = gameID
        self.gameCategory = category.rawValue
        self.requestId = requestID
        self.timestamp = timestampMs
    }
}

public extension CallSession {
    /// Sends a reliable game-start request to Ferni over the active LiveKit room.
    /// Fails closed when the Play Delight flag is off, during/after a crisis, when the call
    /// is not live, or when `game.id` is blank.
    @discardableResult
    func startGame(
        _ game: PlayGame,
        enabled: Bool = PlayArcadeFlag.isOn(),
        requestID: String? = nil,
        now: Date = Date()
    ) async -> Bool {
        let trimmedID = game.id.trimmingCharacters(in: .whitespacesAndNewlines)
        guard enabled,
              !trimmedID.isEmpty,
              !CrisisMarker.thisCall,
              !CrisisMarker.latestCallHadCrisis,
              phase == .live,
              let activeRoom = room else {
            return false
        }

        let timestampMs = Int64((now.timeIntervalSince1970 * 1000.0).rounded())
        let id = requestID ?? "ios-game-\(timestampMs)-\(UUID().uuidString.prefix(8).lowercased())"
        let payload = VoiceGameStartPayload(
            gameID: trimmedID,
            category: game.category,
            isTextGame: game.isTextGame,
            requestID: id,
            timestampMs: timestampMs
        )
        guard let data = try? JSONEncoder().encode(payload) else { return false }
        do {
            try await activeRoom.send(data)
            return true
        } catch {
            Logger(subsystem: "com.sethdford.ferni", category: "call")
                .error("Game start not sent: \(error.localizedDescription, privacy: .public)")
            return false
        }
    }
}
