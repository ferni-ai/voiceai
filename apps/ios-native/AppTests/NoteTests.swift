import FerniKit
import Foundation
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

    /// Flag-off builds make zero `/api/on-it` or `/api/keepsakes` fetches even with a live API.
    func testHomeCardsDefaultOffMakesZeroFetchesAndMemoryLockAndAccountSwitchClearStores() async {
        final class Spy: @unchecked Sendable {
            private let lock = NSLock()
            private var recorded: [String] = []
            func record(_ path: String) { lock.withLock { recorded.append(path) } }
            var paths: [String] { lock.withLock { recorded } }
        }
        let spy = Spy()
        let onItBody = Data(#"{"sections":[],"ownerReports":{"doneToday":[{"key":"k1","source":"errand","headline":"Checked hours","at":"2026-12-16T10:00:00Z","told":null}],"needsYou":[]}}"#.utf8)
        let keepsakesBody = Data(#"{"cards":[{"sessionId":"s1","dateIso":"2026-12-16","title":"A shift","whatWeNamed":"Naming it","whatShifted":"Felt lighter","oneTinyStep":null}],"letters":[]}"#.utf8)
        let spyAPI = FerniAPI(baseURL: URL(string: "https://app.example.test")!, idToken: { _ in "t" }) { request in
            let path = request.url?.path ?? ""
            spy.record(path)
            let body = path == "/api/on-it" ? onItBody : keepsakesBody
            return (body, HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
        }

        // 1. Default (flag off): zero HTTP calls even when refreshHomeCards() is invoked.
        let offModel = AppModel(
            config: .production, firebaseReady: false,
            onIt: OnItStore(api: spyAPI), keepsakes: KeepsakesStore(api: spyAPI)
        )
        XCTAssertFalse(offModel.homeCardsEnabled, "IOS_HOME_CARDS must default to off")
        await offModel.refreshHomeCards()
        XCTAssertEqual(spy.paths, [], "Flag-off builds must make zero fetches")
        XCTAssertNil(offModel.onIt.current)
        XCTAssertNil(offModel.keepsakes.payload)

        // 2. Flag on: refresh populates both stores; toggling Memory Lock ON clears them immediately.
        let onModel = AppModel(
            config: .production, firebaseReady: false,
            homeCardsEnabled: true, onIt: OnItStore(api: spyAPI), keepsakes: KeepsakesStore(api: spyAPI)
        )
        await onModel.refreshHomeCards()
        XCTAssertEqual(Set(spy.paths), ["/api/on-it", "/api/keepsakes"])
        XCTAssertNotNil(onModel.onIt.ownerReports)
        XCTAssertNotNil(onModel.keepsakes.payload)

        onModel.memoryLockChanged(enabled: true)
        XCTAssertNil(onModel.onIt.current, "Enabling Memory Lock must immediately clear onIt")
        XCTAssertNil(onModel.keepsakes.payload, "Enabling Memory Lock must immediately clear keepsakes")

        // 3. Account switch clears populated stores immediately.
        await onModel.refreshHomeCards()
        XCTAssertNotNil(onModel.onIt.ownerReports)
        onModel.accountChanged(from: "user-a", to: "user-b")
        XCTAssertNil(onModel.onIt.current, "Switching accounts must clear onIt")
        XCTAssertNil(onModel.keepsakes.payload, "Switching accounts must clear keepsakes")
    }
}
