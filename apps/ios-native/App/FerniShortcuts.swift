import AppIntents

/// What Siri and Shortcuts offer without any setup.
struct FerniShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: TalkIntent(),
            phrases: [
                "Talk to \(.applicationName)",
                "Call \(.applicationName)",
                "Talk to \(\.$teammate) on \(.applicationName)",
            ],
            shortTitle: "Talk",
            systemImageName: "waveform"
        )
        #if FERNI_SENSOR_PACK
        AppShortcut(
            intent: ActionButtonVoiceMemoIntent(),
            phrases: [
                "Record a memo with \(.applicationName)",
                "Save a voice note to \(.applicationName)",
            ],
            shortTitle: "Voice Memo",
            systemImageName: "mic.badge.plus"
        )
        #endif
    }
}
