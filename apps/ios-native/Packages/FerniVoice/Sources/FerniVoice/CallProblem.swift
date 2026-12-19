import FerniKit
import Foundation

/// Why a call couldn't start or continue, with the words to show for it.
public enum CallProblem: Equatable, Sendable {
    case microphoneDenied
    case notSignedIn
    case offline
    case server(Int)
    case ferniDidNotJoin
    case connectionLost
    /// The call's sound never started (neither the system nor the app could start it).
    case audioDidNotStart

    init(_ error: Error) {
        switch error as? FerniAPIError {
        case .notSignedIn?: self = .notSignedIn
        case .status(let code)?: self = code == 401 || code == 403 ? .notSignedIn : .server(code)
        case .unreachable?, nil: self = .offline
        }
    }

    public var message: String {
        switch self {
        case .microphoneDenied:
            "Ferni can't hear you yet. Turn on the microphone in Settings."
        case .notSignedIn:
            "Ferni couldn't confirm it's you. Try again in a moment."
        case .offline:
            "Couldn't reach Ferni. Check your connection and try again."
        case .server:
            "Something went wrong on our side. Try again in a minute."
        case .ferniDidNotJoin:
            "Ferni couldn't join right now. Try again in a minute."
        case .connectionLost:
            "Lost the connection. Call back?"
        case .audioDidNotStart:
            "The sound didn't start. Try again in a moment."
        }
    }
}
