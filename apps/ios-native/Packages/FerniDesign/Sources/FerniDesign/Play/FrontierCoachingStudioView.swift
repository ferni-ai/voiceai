import SwiftUI

/// Pure display props for `FrontierCoachingStudioView` so `FerniDesign` stays decoupled from networking.
public struct FrontierCoachingProps: Equatable, Sendable {
    public struct PlaybookCard: Identifiable, Equatable, Sendable {
        public let id: String; public let title: String; public let steps: [String]; public let tone: String
        public init(id: String, title: String, steps: [String], tone: String) { self.id = id; self.title = title; self.steps = steps; self.tone = tone }
    }
    public struct DriverRow: Identifiable, Equatable, Sendable {
        public let id: String; public let label: String; public let effectLabel: String; public let isPositive: Bool
        public init(id: String, label: String, effectLabel: String, isPositive: Bool) { self.id = id; self.label = label; self.effectLabel = effectLabel; self.isPositive = isPositive }
    }
    public struct WisdomRow: Identifiable, Equatable, Sendable {
        public let id: String; public let domain: String; public let rule: String; public let horizonDays: Int
        public init(id: String, domain: String, rule: String, horizonDays: Int) { self.id = id; self.domain = domain; self.rule = rule; self.horizonDays = horizonDays }
    }

    public let playbookSampleBanner: String?; public let playbookNotice: String?; public let briefLines: [String]; public let playbooks: [PlaybookCard]
    public let causalSampleBanner: String?; public let causalNotice: String?; public let drivers: [DriverRow]; public let focusDeltaText: String?; public let energyDeltaText: String?
    public let wisdomNotice: String?; public let wisdomRows: [WisdomRow]
    public let rehearsalNotice: String?; public let rehearsalStance: String?; public let rehearsalGuidance: String?
    public let isLoading: Bool

    public init(
        playbookSampleBanner: String? = nil, playbookNotice: String? = nil, briefLines: [String] = [], playbooks: [PlaybookCard] = [],
        causalSampleBanner: String? = nil, causalNotice: String? = nil, drivers: [DriverRow] = [], focusDeltaText: String? = nil, energyDeltaText: String? = nil,
        wisdomNotice: String? = nil, wisdomRows: [WisdomRow] = [],
        rehearsalNotice: String? = nil, rehearsalStance: String? = nil, rehearsalGuidance: String? = nil, isLoading: Bool = false
    ) {
        self.playbookSampleBanner = playbookSampleBanner; self.playbookNotice = playbookNotice; self.briefLines = briefLines; self.playbooks = playbooks
        self.causalSampleBanner = causalSampleBanner; self.causalNotice = causalNotice; self.drivers = drivers; self.focusDeltaText = focusDeltaText; self.energyDeltaText = energyDeltaText
        self.wisdomNotice = wisdomNotice; self.wisdomRows = wisdomRows
        self.rehearsalNotice = rehearsalNotice; self.rehearsalStance = rehearsalStance; self.rehearsalGuidance = rehearsalGuidance; self.isLoading = isLoading
    }
}

/// Interactive Coaching Studio card uniting Morning Playbook (sample preview), What-If Simulator (sample preview),
/// Decision Time Capsule, and Honest Mirror Rehearsal (`#5383`).
public struct FrontierCoachingStudioView: View {
    public enum Tab: String, CaseIterable, Identifiable, Sendable {
        case playbook = "Playbook", causal = "What if", wisdom = "Wisdom", rehearse = "Rehearse"
        public var id: String { rawValue }
    }

    public let props: FrontierCoachingProps
    public let suppressed: Bool
    public let onRefreshPlaybook: () -> Void
    public let onSimulateCausal: (_ sleepHours: Double, _ lateMeetings: Double) -> Void
    public let onSaveDecision: (_ domain: String, _ rule: String, _ horizonDays: Int) -> Void
    public let onRunRehearsal: (_ topic: String, _ candid: Bool) -> Void
    public let onStartVoiceRehearsal: () -> Void

    @State private var tab: Tab = .playbook
    @State private var sleepHours: Double = 8.0
    @State private var lateMeetings: Double = 1.0
    @State private var ruleDraft: String = ""
    @State private var horizonDays: Int = 30
    @State private var rehearsalTopic: String = "boundary conversation"
    @State private var candidMode: Bool = true

    public init(
        props: FrontierCoachingProps, suppressed: Bool,
        onRefreshPlaybook: @escaping () -> Void,
        onSimulateCausal: @escaping (_ sleepHours: Double, _ lateMeetings: Double) -> Void,
        onSaveDecision: @escaping (_ domain: String, _ rule: String, _ horizonDays: Int) -> Void,
        onRunRehearsal: @escaping (_ topic: String, _ candid: Bool) -> Void,
        onStartVoiceRehearsal: @escaping () -> Void
    ) {
        self.props = props; self.suppressed = suppressed
        self.onRefreshPlaybook = onRefreshPlaybook; self.onSimulateCausal = onSimulateCausal
        self.onSaveDecision = onSaveDecision; self.onRunRehearsal = onRunRehearsal; self.onStartVoiceRehearsal = onStartVoiceRehearsal
    }

    public var body: some View {
        if !suppressed {
            VStack(alignment: .leading, spacing: FerniSpace.pause) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Coaching studio").font(FerniType.section).foregroundStyle(FerniColor.textPrimary)
                    Text("Sample playbook & what-if previews, decision rules, and honest rehearsals.").font(FerniType.caption).foregroundStyle(FerniColor.textMuted)
                }
                Picker("Coaching tool", selection: $tab) {
                    ForEach(Tab.allCases) { item in Text(item.rawValue).tag(item) }
                }.pickerStyle(.segmented)

                switch tab {
                case .playbook: playbookTab
                case .causal: causalTab
                case .wisdom: wisdomTab
                case .rehearse: rehearseTab
                }
            }
            .padding(FerniSpace.rest)
            .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
            .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).stroke(FerniColor.border))
        }
    }

    private var playbookTab: some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            if let banner = props.playbookSampleBanner { Text(banner).font(FerniType.caption).foregroundStyle(FerniColor.textMuted) }
            if let notice = props.playbookNotice { Text(notice).font(FerniType.footnote).foregroundStyle(FerniColor.textSecondary) }
            ForEach(props.briefLines, id: \.self) { Text($0).font(FerniType.footnote).foregroundStyle(FerniColor.textPrimary) }
            ForEach(props.playbooks) { card in
                VStack(alignment: .leading, spacing: 4) {
                    Text(card.title).font(FerniType.headline).foregroundStyle(FerniColor.textPrimary)
                    ForEach(card.steps, id: \.self) { Text("• \($0)").font(FerniType.footnote).foregroundStyle(FerniColor.textSecondary) }
                }
                .padding(FerniSpace.pause).frame(maxWidth: .infinity, alignment: .leading)
                .background(FerniColor.background, in: RoundedRectangle(cornerRadius: FerniRadius.medium))
            }
            Button(action: onRefreshPlaybook) {
                Text(props.isLoading ? "Distilling…" : "Preview sample playbook").font(FerniType.button).frame(maxWidth: .infinity, minHeight: 44)
            }.buttonStyle(.borderedProminent).tint(FerniColor.accent).disabled(props.isLoading)
        }
    }

    private var causalTab: some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            Text(props.causalSampleBanner ?? "Sample preview · explore a habit change on an example week.").font(FerniType.caption).foregroundStyle(FerniColor.textMuted)
            HStack {
                Text("Sleep: \(String(format: "%.1f", sleepHours))h").font(FerniType.footnote)
                Slider(value: $sleepHours, in: 5.5...9.5, step: 0.5).accessibilityLabel("Target sleep hours")
            }
            HStack {
                Text("Late meetings: \(Int(lateMeetings))").font(FerniType.footnote)
                Slider(value: $lateMeetings, in: 0...4, step: 1).accessibilityLabel("Target late meetings")
            }
            if let focus = props.focusDeltaText, let energy = props.energyDeltaText {
                HStack(spacing: FerniSpace.pause) {
                    Text("Focus \(focus)").font(FerniType.headline).foregroundStyle(FerniColor.accent)
                    Text("Energy \(energy)").font(FerniType.headline).foregroundStyle(FerniColor.textPrimary)
                }
            }
            ForEach(props.drivers) { row in
                HStack {
                    Text(row.label).font(FerniType.footnote).foregroundStyle(FerniColor.textPrimary)
                    Spacer()
                    Text(row.effectLabel).font(FerniType.caption).foregroundStyle(row.isPositive ? FerniColor.success : FerniColor.textSecondary)
                }
            }
            if let notice = props.causalNotice { Text(notice).font(FerniType.footnote).foregroundStyle(FerniColor.textSecondary) }
            Button { onSimulateCausal(sleepHours, lateMeetings) } label: {
                Text("Run sample what-if").font(FerniType.button).frame(maxWidth: .infinity, minHeight: 44)
            }.buttonStyle(.borderedProminent).tint(FerniColor.accent).disabled(props.isLoading)
        }
    }

    private var wisdomTab: some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            TextField("Your rule for future you…", text: $ruleDraft).textFieldStyle(.roundedBorder).accessibilityLabel("Personal decision rule")
            Picker("Horizon", selection: $horizonDays) {
                Text("30d").tag(30); Text("90d").tag(90); Text("365d").tag(365)
            }.pickerStyle(.segmented)
            ForEach(props.wisdomRows) { row in
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(row.domain.capitalized) · \(row.horizonDays)d rule").font(FerniType.caption).foregroundStyle(FerniColor.accent)
                    Text(row.rule).font(FerniType.footnote).foregroundStyle(FerniColor.textPrimary)
                }
                .padding(FerniSpace.breath).frame(maxWidth: .infinity, alignment: .leading)
                .background(FerniColor.background, in: RoundedRectangle(cornerRadius: FerniRadius.medium))
            }
            if let notice = props.wisdomNotice { Text(notice).font(FerniType.footnote).foregroundStyle(FerniColor.textSecondary) }
            Button {
                let draft = ruleDraft.trimmingCharacters(in: .whitespacesAndNewlines); ruleDraft = ""
                onSaveDecision("career", draft, horizonDays)
            } label: {
                Text("Seal decision capsule").font(FerniType.button).frame(maxWidth: .infinity, minHeight: 44)
            }.buttonStyle(.borderedProminent).tint(FerniColor.accent).disabled(props.isLoading)
        }
    }

    private var rehearseTab: some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            TextField("Conversation topic", text: $rehearsalTopic).textFieldStyle(.roundedBorder).accessibilityLabel("Conversation topic to rehearse")
            Toggle("Candid pushback mode", isOn: $candidMode).font(FerniType.footnote)
            if let stance = props.rehearsalStance, let guidance = props.rehearsalGuidance {
                VStack(alignment: .leading, spacing: 4) {
                    Text(stance).font(FerniType.caption).foregroundStyle(FerniColor.accent)
                    Text(guidance).font(FerniType.footnote).foregroundStyle(FerniColor.textPrimary)
                }
                .padding(FerniSpace.pause).frame(maxWidth: .infinity, alignment: .leading)
                .background(FerniColor.background, in: RoundedRectangle(cornerRadius: FerniRadius.medium))
            }
            if let notice = props.rehearsalNotice { Text(notice).font(FerniType.footnote).foregroundStyle(FerniColor.textSecondary) }
            HStack(spacing: FerniSpace.breath) {
                Button { onRunRehearsal(rehearsalTopic, candidMode) } label: {
                    Text("Check blind spots").font(FerniType.button).frame(maxWidth: .infinity, minHeight: 44)
                }.buttonStyle(.borderedProminent).tint(FerniColor.accent).disabled(props.isLoading)
                Button(action: onStartVoiceRehearsal) {
                    Text("Rehearse aloud").font(FerniType.button).frame(maxWidth: .infinity, minHeight: 44)
                }.buttonStyle(.bordered)
            }
        }
    }
}
