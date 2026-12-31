import FerniKit
import FerniVoice
import Foundation
import UserNotifications
import XCTest
@testable import Ferni

/// The app's own doors: every way to start talking passes consent, and a new
/// person on the phone starts clean.
@MainActor
final class AppModelTests: XCTestCase {
    private func model() -> AppModel {
        let model = AppModel(config: .production, firebaseReady: false)
        model.consent.use(uid: nil)
        return model
    }

    func testSiriOrControlCenterAsksForConsentFirst() {
        let model = model()
        model.talk(to: "ferni")
        XCTAssertTrue(model.isAskingConsent, "no call before consent")
        XCTAssertFalse(model.call.isActive)
    }

    func testATeammateNotOnTheTeamMeansFerniAnswers() {
        let model = model()
        model.talk(to: "nayan")
        XCTAssertEqual(model.team.chosen, "ferni")
    }

    /// Critic L1: the next person is greeted as new without a relaunch.
    func testTheNextPersonIsGreetedAsNew() {
        UserDefaults.standard.set(true, forKey: "ferni.call.hasTalked")
        let model = model()
        XCTAssertTrue(model.call.hasTalked)
        model.accountChanged(from: "a", to: "b")
        XCTAssertFalse(model.call.hasTalked)
        XCTAssertEqual(RestingWords.words(home: nil, ended: false, hour: 20, hasTalked: model.call.hasTalked).headline, "Hi, I'm Ferni.")
    }

    /// Critic L2: a report goes to the session the line was heard in.
    func testAReportGoesToTheLinesOwnSession() {
        let model = model()
        var line = Caption(id: "ferni-1", speaker: .ferni, text: "Hello", isFinal: true)
        line.room = "ios-first"
        XCTAssertEqual(model.reportSession(for: line), "ios-first")
        line.room = nil
        XCTAssertEqual(model.reportSession(for: line), "unknown", "no room known and no call")
    }

    /// Critic L3: once the server has deleted the account, nothing of the
    /// person stays on this phone (the check-in record included), and the app
    /// says it's done instead of quietly going back to Settings.
    func testAfterDeletionNothingOfThePersonStaysAndItSaysSo() {
        let model = model()
        CheckInAsk().recordGoodCall(uid: "gone")
        XCTAssertNotNil(UserDefaults.standard.object(forKey: "ferni.checkin.gone"))
        UserDefaults.standard.set(true, forKey: "ferni.call.hasTalked")
        model.afterDeletion(uid: "gone")
        XCTAssertNil(UserDefaults.standard.object(forKey: "ferni.checkin.gone"))
        XCTAssertFalse(model.call.hasTalked)
        XCTAssertEqual(model.notice, "Your account is deleted.")
        XCTAssertEqual(model.noticeDetail, "Everything Ferni remembered about you is gone.")
    }

    func testAnotherPersonSigningInClearsTheLastOne() {
        let model = model()
        model.accountChanged(from: nil, to: "a")
        model.team.choose("ferni")
        model.accountChanged(from: "a", to: "b")
        XCTAssertTrue(model.memory.notes.isEmpty)
        XCTAssertEqual(model.team.unlocked, ["ferni"])
        XCTAssertNil(model.call.startedAt)
        XCTAssertEqual(model.consent.uid, "b")
    }

    /// Critic H5: "I agree, let's talk" answers at once ("Calling…"), and if
    /// the account can't be set up the call says so instead of doing nothing.
    /// Consent is never recorded without an account.
    func testAgreeingWithoutAnAccountSaysSoInsteadOfDoingNothing() async {
        let model = model()
        await model.agreeAndTalk()
        XCTAssertTrue(model.call.isActive, "the tap shows the call starting")
        let deadline = ContinuousClock.now + .seconds(10)
        while model.call.phase != .failed(.notSignedIn), ContinuousClock.now < deadline {
            try? await Task.sleep(for: .milliseconds(20))
        }
        XCTAssertEqual(model.call.phase, .failed(.notSignedIn))
        XCTAssertFalse(model.consent.hasAgreed)
    }

    /// Critic H6: Siri, Control Center or a notification can launch the app
    /// cold and run before any view appears. The handlers are wired when the
    /// model is made, so the very first request is heard (and passes consent).
    func testAColdLaunchTalkRequestIsHeard() async throws {
        TalkIntent.handler = nil
        FerniAppDelegate.onTalk = nil
        let model = model()
        _ = try await TalkIntent(teammate: .ferni).perform()
        XCTAssertTrue(model.isAskingConsent, "the intent reached the model")

        model.isAskingConsent = false
        FerniAppDelegate.onTalk?()
        XCTAssertTrue(model.isAskingConsent, "the notification's Talk now reached the model")
    }

    /// Critic C3: notes from Ferni stay out of the binary until the server can
    /// deliver them; no ask, no device registration, no APNs entitlement.
    func testNotesFromFerniWaitForTheServerRoute() {
        XCTAssertFalse(FerniBuild.pushNotes, "the entitlement is checked on the signed build (codesign)")
    }

    /// The watch is a remote: its Talk goes through consent like the phone's,
    /// and Mute or End with no call do nothing.
    func testTheWatchsTalkGoesThroughConsent() {
        let model = model()
        WatchRemote.handle(.mute, model: model)
        WatchRemote.handle(.end, model: model)
        XCTAssertFalse(model.call.isActive)
        WatchRemote.handle(.talk, model: model)
        XCTAssertTrue(model.isAskingConsent, "no call before consent")
        XCTAssertFalse(model.call.isActive)
    }

    // MARK: - Critic M2: leaving ends the call

    /// Signing out, withdrawing consent or deleting the account mid-call ends
    /// the call first: no audio keeps flowing for someone who just left.
    func testSigningOutEndsALiveCall() async {
        let model = model()
        model.call.start()
        XCTAssertTrue(model.call.isActive)
        await model.signOut()
        XCTAssertFalse(model.call.isActive, "ended, then cleared for the next person")
    }

    func testWithdrawingConsentEndsALiveCall() async {
        let model = model()
        model.call.start()
        await model.withdrawConsent()
        XCTAssertEqual(model.call.phase, .ended)
        XCTAssertFalse(model.consent.hasAgreed)
    }

    /// #2868 item 39: another account signing in mid-call (Sign in with Apple
    /// from Settings) ends the first person's call, so A's room and captions
    /// never carry on under B.
    func testAnotherAccountSigningInMidCallEndsTheFirstPersonsCall() async {
        let model = model()
        model.accountChanged(from: nil, to: "a")
        model.call.start()
        XCTAssertTrue(model.call.isActive)
        model.accountChanged(from: "a", to: "b")
        for _ in 0..<200 where model.call.isActive { try? await Task.sleep(for: .milliseconds(10)) }
        XCTAssertFalse(model.call.isActive, "A's call ended when B signed in")
        XCTAssertNil(model.call.startedAt, "and cleared for B")
    }

    func testDeletingTheAccountEndsALiveCallEvenIfTheServerSaysNo() async {
        let model = model()
        model.call.start()
        try? await model.deleteAccount()
        XCTAssertEqual(model.call.phase, .ended)
    }

    // MARK: - #2868: failed sign-out and failed account deletion leave state intact

    private final class FakeAuth: AuthBackend, @unchecked Sendable {
        var user: AccountUser?
        var failSignOut = false
        var signOutCalls = 0
        var signOutDelay: Duration = .zero
        init(user: AccountUser?) { self.user = user }
        func currentUser() async -> AccountUser? { user }
        func signInAnonymously() async throws -> AccountUser {
            let fresh = AccountUser(uid: "anon-next", isAnonymous: true)
            user = fresh
            return fresh
        }
        func idToken(forceRefresh: Bool) async throws -> String? { user != nil ? "test-token" : nil }
        func sendPhoneCode(to phoneNumber: String) async throws -> String { "v1" }
        func linkOrSignIn(_ credential: SignInCredential) async throws -> SignInResult {
            SignInResult(user: user ?? AccountUser(uid: "u", isAnonymous: false), leftBehind: nil)
        }
        func signOut() async throws {
            signOutCalls += 1
            if signOutDelay > .zero { try? await Task.sleep(for: signOutDelay) }
            if failSignOut { throw NSError(domain: "Auth", code: 1) }
            user = nil
        }
    }

    private final class MemoryPushVault: PushVault, @unchecked Sendable {
        var stored = PushBinding()
        func load() -> PushBinding { stored }
        func save(_ binding: PushBinding) { stored = binding }
    }

    /// #2868 item 1: if sign-out fails (even when DELETE succeeded), the person stays
    /// signed in with push opt-in, recipientTag, consent, memory, and call state intact.
    func testFailedSignOutKeepsPushOptInConsentAndPersonStateIntact() async {
        let suite = UserDefaults(suiteName: "signout-fail-\(UUID().uuidString)")!
        let auth = FakeAuth(user: AccountUser(uid: "u1", isAnonymous: true))
        auth.failSignOut = true
        let vault = MemoryPushVault()
        let consent = ConsentStore(defaults: suite)
        UserDefaults.standard.set(true, forKey: "ferni.call.hasTalked")
        defer { UserDefaults.standard.removeObject(forKey: "ferni.call.hasTalked") }

        let model = AppModel(
            config: .production,
            firebaseReady: false,
            authBackend: auth,
            apiSend: { request in
                let body: String
                if request.url?.path == "/api/cognitive/memories" {
                    body = #"{"memories":[{"id":"m1","content":"Prefers morning calls","type":"preference"}]}"#
                } else {
                    body = #"{"success":true,"recipientTag":"r-u1"}"#
                }
                return (Data(body.utf8), HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
            },
            pushVault: vault,
            consent: consent
        )
        await model.account.start()
        model.consent.use(uid: "u1")
        model.consent.agree()
        await model.memory.refresh()
        await model.push.received(deviceToken: Data([0x0a, 0xff]), uid: "u1")
        await model.push.optIn(uid: "u1")
        XCTAssertEqual(model.memory.notes.count, 1)

        await model.signOut()

        XCTAssertEqual(auth.signOutCalls, 1)
        XCTAssertEqual(model.account.user?.uid, "u1", "still signed in after failure")
        XCTAssertTrue(model.push.hasOptedIn("u1"), "push opt-in restored when sign-out fails")
        XCTAssertEqual(vault.stored.owner, "u1", "push token re-bound to u1")
        XCTAssertEqual(vault.stored.recipientTag, "r-u1")
        XCTAssertTrue(model.consent.hasAgreed, "consent stays intact when sign-out fails")
        XCTAssertEqual(model.memory.notes.count, 1, "memory stays intact when sign-out fails")
        XCTAssertTrue(model.call.hasTalked, "person state stays intact when sign-out fails")
    }

    /// #2868 item 1 (offline/503 case): if DELETE /api/push/devices fails AND sign-out fails,
    /// recipientTag is still restored so FerniNotificationService does not suppress future pushes.
    func testFailedSignOutWhileOfflinePreservesRecipientTagAndState() async {
        let suite = UserDefaults(suiteName: "signout-offline-\(UUID().uuidString)")!
        let auth = FakeAuth(user: AccountUser(uid: "u1", isAnonymous: true))
        auth.failSignOut = true
        let vault = MemoryPushVault()
        let consent = ConsentStore(defaults: suite)
        UserDefaults.standard.set(true, forKey: "ferni.call.hasTalked")
        defer { UserDefaults.standard.removeObject(forKey: "ferni.call.hasTalked") }

        let model = AppModel(
            config: .production,
            firebaseReady: false,
            authBackend: auth,
            apiSend: { request in
                if request.httpMethod == "DELETE" {
                    return (Data(#"{"error":"offline"}"#.utf8), HTTPURLResponse(url: request.url!, statusCode: 503, httpVersion: nil, headerFields: nil)!)
                }
                let body = request.url?.path == "/api/cognitive/memories"
                    ? #"{"memories":[{"id":"m1","content":"Prefers tea","type":"preference"}]}"#
                    : #"{"success":true,"recipientTag":"r-u1"}"#
                return (Data(body.utf8), HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
            },
            pushVault: vault,
            consent: consent
        )
        await model.account.start()
        model.consent.use(uid: "u1")
        model.consent.agree()
        await model.memory.refresh()
        await model.push.received(deviceToken: Data([0x0a, 0xff]), uid: "u1")
        await model.push.optIn(uid: "u1")
        XCTAssertEqual(vault.stored.recipientTag, "r-u1")

        await model.signOut()

        XCTAssertEqual(model.account.user?.uid, "u1")
        XCTAssertTrue(model.push.hasOptedIn("u1"))
        XCTAssertEqual(vault.stored.owner, "u1")
        XCTAssertEqual(vault.stored.recipientTag, "r-u1", "recipientTag restored even when DELETE returned 503")
        XCTAssertTrue(model.consent.hasAgreed)
        XCTAssertEqual(model.memory.notes.count, 1)
    }

    func testSuccessfulSignOutClearsPushOptInConsentAndPersonState() async {
        let suite = UserDefaults(suiteName: "signout-ok-\(UUID().uuidString)")!
        let auth = FakeAuth(user: AccountUser(uid: "u1", isAnonymous: true))
        let vault = MemoryPushVault()
        let consent = ConsentStore(defaults: suite)
        UserDefaults.standard.set(true, forKey: "ferni.call.hasTalked")
        defer { UserDefaults.standard.removeObject(forKey: "ferni.call.hasTalked") }

        let model = AppModel(
            config: .production,
            firebaseReady: false,
            authBackend: auth,
            apiSend: { request in
                let body = #"{"success":true,"recipientTag":"r-u1"}"#
                return (Data(body.utf8), HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
            },
            pushVault: vault,
            consent: consent
        )
        await model.account.start()
        model.consent.use(uid: "u1")
        model.consent.agree()
        await model.push.received(deviceToken: Data([0x0a, 0xff]), uid: "u1")
        await model.push.optIn(uid: "u1")

        await model.signOut()

        XCTAssertEqual(auth.signOutCalls, 1)
        XCTAssertFalse(model.push.hasOptedIn("u1"))
        XCTAssertNil(vault.stored.owner)
        XCTAssertFalse(model.consent.hasAgreed)
        XCTAssertFalse(model.call.hasTalked)
    }

    /// Overlapping sign-out calls must not run twice or re-opt-in the departed account.
    func testConcurrentSignOutDoesNotReOptInDepartedUser() async {
        let suite = UserDefaults(suiteName: "signout-race-\(UUID().uuidString)")!
        let auth = FakeAuth(user: AccountUser(uid: "u1", isAnonymous: true))
        auth.signOutDelay = .milliseconds(50)
        let vault = MemoryPushVault()
        let consent = ConsentStore(defaults: suite)

        let model = AppModel(
            config: .production,
            firebaseReady: false,
            authBackend: auth,
            apiSend: { request in
                let body = #"{"success":true,"recipientTag":"r-u1"}"#
                return (Data(body.utf8), HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
            },
            pushVault: vault,
            consent: consent
        )
        await model.account.start()
        await model.push.received(deviceToken: Data([0x0a, 0xff]), uid: "u1")
        await model.push.optIn(uid: "u1")

        let first = Task { await model.signOut() }
        let second = Task { await model.signOut() }
        await first.value
        await second.value

        XCTAssertEqual(auth.signOutCalls, 1)
        XCTAssertFalse(model.push.hasOptedIn("u1"), "second signOut must not restore the departed user")
        XCTAssertNil(vault.stored.recipientTag)
    }

    /// #2868 item 5: when DELETE /api/account fails, nothing on the phone is erased.
    func testFailedDeleteAccountLeavesPhoneStateUntouched() async {
        let suite = UserDefaults(suiteName: "delete-fail-\(UUID().uuidString)")!
        let auth = FakeAuth(user: AccountUser(uid: "u-del", isAnonymous: true))
        let vault = MemoryPushVault()
        let consent = ConsentStore(defaults: suite)
        CheckInAsk().recordGoodCall(uid: "u-del")
        UserDefaults.standard.set(true, forKey: "ferni.call.hasTalked")
        defer {
            CheckInAsk().forget(uid: "u-del")
            UserDefaults.standard.removeObject(forKey: "ferni.call.hasTalked")
        }

        let model = AppModel(
            config: .production,
            firebaseReady: false,
            authBackend: auth,
            apiSend: { request in
                return (Data(#"{"error":"unavailable"}"#.utf8), HTTPURLResponse(url: request.url!, statusCode: 503, httpVersion: nil, headerFields: nil)!)
            },
            pushVault: vault,
            consent: consent
        )
        await model.account.start()
        model.consent.use(uid: "u-del")
        model.consent.agree()

        do {
            try await model.deleteAccount()
            XCTFail("expected deleteAccount to throw on HTTP 503")
        } catch {}

        XCTAssertEqual(auth.signOutCalls, 0, "does not sign out when server rejects deletion")
        XCTAssertEqual(model.account.user?.uid, "u-del")
        XCTAssertTrue(model.consent.hasAgreed, "consent stays intact")
        XCTAssertNotNil(UserDefaults.standard.object(forKey: "ferni.checkin.u-del"), "check-in record stays intact")
        XCTAssertTrue(model.call.hasTalked, "call history flag stays intact")
        XCTAssertNil(model.notice, "no deletion-complete notice on failure")
    }

    /// #2868 item 5: when the post-call notification ask shows, and how a good call records it.
    func testNotificationAskTimingAndGoodCallRecording() async {
        CrisisMarker.reset()
        defer { CrisisMarker.reset() }
        let suite = UserDefaults(suiteName: "notify-ask-\(UUID().uuidString)")!
        let ask = CheckInAsk(defaults: suite)
        let auth = FakeAuth(user: AccountUser(uid: "u-ask", isAnonymous: true))
        let model = AppModel(config: .production, firebaseReady: false, authBackend: auth)
        await model.account.start()

        XCTAssertFalse(NotificationAsk.shouldShow(uid: nil, checkInAsk: ask, hasOptedIn: false, authorizationStatus: .notDetermined))
        XCTAssertFalse(NotificationAsk.shouldShow(uid: "u-ask", checkInAsk: ask, hasOptedIn: false, authorizationStatus: .notDetermined), "never before a good call")

        // A failed call or short call does not qualify.
        model.callPhaseChanged(to: .failed(.offline), lastCallWasGood: true, checkInAsk: ask)
        XCTAssertFalse(ask.shouldAsk(uid: "u-ask"))
        model.callPhaseChanged(to: .ended, lastCallWasGood: false, checkInAsk: ask)
        XCTAssertFalse(ask.shouldAsk(uid: "u-ask"))

        // A good ended call unlocks the ask when not yet opted in and not denied.
        model.callPhaseChanged(to: .ended, lastCallWasGood: true, checkInAsk: ask)
        XCTAssertTrue(NotificationAsk.shouldShow(uid: "u-ask", checkInAsk: ask, hasOptedIn: false, authorizationStatus: .notDetermined))
        XCTAssertTrue(NotificationAsk.shouldShow(uid: "u-ask", checkInAsk: ask, hasOptedIn: false, authorizationStatus: .authorized))
        XCTAssertFalse(NotificationAsk.shouldShow(uid: "u-ask", checkInAsk: ask, hasOptedIn: true, authorizationStatus: .authorized), "already opted in")
        XCTAssertFalse(NotificationAsk.shouldShow(uid: "u-ask", checkInAsk: ask, hasOptedIn: false, authorizationStatus: .denied), "system notifications denied")

        // Declining hides it until three more good calls, and a crisis suppresses it.
        ask.declined(uid: "u-ask")
        XCTAssertFalse(NotificationAsk.shouldShow(uid: "u-ask", checkInAsk: ask, hasOptedIn: false, authorizationStatus: .notDetermined))
        for _ in 0..<3 { model.callPhaseChanged(to: .ended, lastCallWasGood: true, checkInAsk: ask) }
        XCTAssertTrue(NotificationAsk.shouldShow(uid: "u-ask", checkInAsk: ask, hasOptedIn: false, authorizationStatus: .notDetermined))
        CrisisMarker.mark()
        _ = CrisisMarker.endCall()
        XCTAssertFalse(NotificationAsk.shouldShow(uid: "u-ask", checkInAsk: ask, hasOptedIn: false, authorizationStatus: .notDetermined), "never right after a crisis")
    }
}

