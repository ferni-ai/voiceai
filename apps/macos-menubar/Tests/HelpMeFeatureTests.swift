import XCTest
@testable import FerniVoice

/// "Help me with this" captures the selection but has no path to the agent yet.
final class HelpMeFeatureTests: XCTestCase {

    private func snapshot(selectedText: String?) -> ContextSnapshot {
        ContextSnapshot(
            activeApp: "Notes",
            activeAppBundleId: "com.apple.Notes",
            windowTitle: "Groceries",
            selectedText: selectedText,
            timestamp: Date()
        )
    }

    func testStaysOffUntilTheContextPathIsWired() {
        XCTAssertFalse(HelpMeFeature.isWired)
    }

    func testTheNoticeNeverRepeatsTheSelectedText() {
        let notice = HelpMeFeature.notice(for: snapshot(selectedText: "my selected words"))
        XCTAssertFalse(notice.title.contains("my selected words"))
        XCTAssertFalse(notice.message.contains("my selected words"))
        XCTAssertEqual(notice.message, "Working in Notes: Groceries")
    }

    func testTheNoticeIsTheSameWithOrWithoutASelection() {
        let with = HelpMeFeature.notice(for: snapshot(selectedText: "anything"))
        let without = HelpMeFeature.notice(for: snapshot(selectedText: nil))
        XCTAssertEqual(with.title, without.title)
        XCTAssertEqual(with.message, without.message)
    }
}
