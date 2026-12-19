import Foundation
import XCTest
@testable import FerniVoice

final class HeadMotionTests: XCTestCase {
    func testDetectsSilentHeadNod() {
        var detector = HeadMotionDetector()
        var detectedNod = false
        let pitches = [0.0, -0.10, -0.18, -0.05, 0.04, -0.12, -0.17, -0.02]
        for (i, p) in pitches.enumerated() {
            let reading = detector.ingest(
                HeadMotionSample(pitchRad: p, yawRad: 0.0, rollRad: 0.0, timestampSec: Double(i) * 0.10)
            )
            if reading.gesture == .nod {
                detectedNod = true
            }
        }
        XCTAssertTrue(detectedNod, "Expected AirPods pitch oscillation to classify as .nod")
    }

    func testDetectsSilentHeadShake() {
        var detector = HeadMotionDetector()
        var detectedShake = false
        let yaws = [0.0, 0.14, 0.20, 0.02, -0.14, -0.19, 0.0, 0.15]
        for (i, y) in yaws.enumerated() {
            let reading = detector.ingest(
                HeadMotionSample(pitchRad: 0.0, yawRad: y, rollRad: 0.0, timestampSec: Double(i) * 0.10)
            )
            if reading.gesture == .shake {
                detectedShake = true
            }
        }
        XCTAssertTrue(detectedShake, "Expected AirPods yaw oscillation to classify as .shake")
    }

    func testDetectsTurnedAwaySideTalk() {
        var detector = HeadMotionDetector()
        // Establish forward baseline
        _ = detector.ingest(HeadMotionSample(pitchRad: 0.0, yawRad: 0.0, rollRad: 0.0, timestampSec: 0.0))
        // Turn 45 deg (~0.785 rad) away for 300 ms
        var last = HeadMotionReading(gesture: .neutral, relativeYawDeg: 0, confidence: 0)
        for i in 1...4 {
            last = detector.ingest(
                HeadMotionSample(pitchRad: 0.0, yawRad: 0.785, rollRad: 0.0, timestampSec: Double(i) * 0.10)
            )
        }
        XCTAssertEqual(last.gesture, .turnedAway)
        XCTAssertGreaterThanOrEqual(abs(last.relativeYawDeg), 40)
    }

    func testDetectsThinkingHeadTilt() {
        var detector = HeadMotionDetector()
        var last = HeadMotionReading(gesture: .neutral, relativeYawDeg: 0, confidence: 0)
        for i in 0...5 {
            last = detector.ingest(
                HeadMotionSample(pitchRad: 0.0, yawRad: 0.0, rollRad: 0.28, timestampSec: Double(i) * 0.10)
            )
        }
        XCTAssertEqual(last.gesture, .tiltThinking)
    }
}
