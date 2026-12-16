import FerniKit
import Foundation
import XCTest
@testable import Ferni

/// Critic M9: Home shows your team, never locked faces, and no row at all
/// while your team is just Ferni (the first visit).
final class TeamRowTests: XCTestCase {
    func testOnlyYourTeamAndNothingOnTheFirstVisit() {
        XCTAssertEqual(TeamRowModel.shown(unlocked: ["ferni"]).map(\.id), [])
        XCTAssertEqual(TeamRowModel.shown(unlocked: ["ferni", "maya", "peter"]).map(\.id), ["ferni", "maya", "peter"])
        XCTAssertFalse(TeamRowModel.shown(unlocked: ["ferni", "maya"]).contains { $0.id == "nayan" })
    }

    @MainActor
    func testCompanionShellDefaultsOffAndPreservesOnePointZeroSidebar() {
        XCTAssertEqual(
            Bundle.main.object(forInfoDictionaryKey: CompanionShellFlag.infoKey) as? String,
            "NO",
            "IOS_COMPANION_SHELL must default to NO in Info.plist"
        )
        XCTAssertFalse(CompanionShellFlag.isOn())
        XCTAssertEqual(
            RootView.Section.visible(companionShell: false),
            [.talk, .team, .remembers, .settings]
        )
        XCTAssertEqual(
            RootView.Section.visible(companionShell: true),
            [.yourWorld, .talk, .ourStory, .team, .remembers, .settings]
        )
        XCTAssertEqual(
            RootView.Section.visible(companionShell: true, inCall: true, hadCrisis: false),
            [.talk, .team, .remembers, .settings]
        )
        XCTAssertEqual(
            RootView.Section.visible(companionShell: true, inCall: false, hadCrisis: true),
            [.talk, .team, .remembers, .settings]
        )
    }
}
