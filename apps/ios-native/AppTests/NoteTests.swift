import FerniKit
import XCTest
@testable import Ferni

/// Ferni's note on Home and the call it starts (docs/api/from-note.md).
@MainActor
final class NoteTests: XCTestCase {
    private let note = HomeLineStore.Home.Note(id: "6e0d15668ef07049", text: "your sister moving to Denver", createdAt: nil)

    private func model() -> AppModel {
        let model = AppModel(config: .production, firebaseReady: false)
        model.consent.use(uid: nil)
        return model
    }

    func testTheNoteIsFernisThought() {
        XCTAssertEqual(NoteWords.line(note), "I've been thinking about your sister moving to Denver.")
    }

    /// Talk about this goes through consent like every door, and the call it
    /// starts is the note's.
    func testTalkingAboutTheNoteCarriesItThroughConsent() {
        let model = model()
        model.talk(aboutNote: note)
        XCTAssertTrue(model.isAskingConsent)
        XCTAssertEqual(model.callOrigin, "note:6e0d15668ef07049")
    }

    /// Not now, or the call being over: the next ordinary Talk is ordinary.
    func testTheNoteDoesNotLeakIntoTheNextCall() {
        let model = model()
        model.talk(aboutNote: note)
        model.notNow()
        XCTAssertNil(model.callOrigin, "declined")
        model.talk(aboutNote: note)
        model.callFinished()
        XCTAssertNil(model.callOrigin, "finished")
    }

    /// Wave 1 (#5378): Home cards stay hidden when IOS_HOME_CARDS is off,
    /// when Memory Lock is on, during a call, or after a crisis call.
    func testHomeCardsVisibilityRespectsFlagMemoryLockCallAndCrisis() {
        XCTAssertFalse(HomeCardsVisibility.shouldShow(flagEnabled: false, memoryLockEnabled: false, inCall: false, hadCrisis: false))
        XCTAssertFalse(HomeCardsVisibility.shouldShow(flagEnabled: true, memoryLockEnabled: true, inCall: false, hadCrisis: false))
        XCTAssertFalse(HomeCardsVisibility.shouldShow(flagEnabled: true, memoryLockEnabled: false, inCall: true, hadCrisis: false))
        XCTAssertFalse(HomeCardsVisibility.shouldShow(flagEnabled: true, memoryLockEnabled: false, inCall: false, hadCrisis: true))
        XCTAssertTrue(HomeCardsVisibility.shouldShow(flagEnabled: true, memoryLockEnabled: false, inCall: false, hadCrisis: false))
    }

    /// Flag-off builds make zero `/api/on-it` or `/api/keepsakes` fetches.
    func testHomeCardsDefaultOffAndStayEmptyWhenRefreshed() async {
        let model = model()
        XCTAssertFalse(model.homeCardsEnabled, "IOS_HOME_CARDS must default to off")
        await model.refreshHomeCards()
        XCTAssertNil(model.onIt.current)
        XCTAssertNil(model.keepsakes.payload)
    }
}
