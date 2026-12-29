import FerniDesign
import FerniKit
import FerniVoice
import SwiftUI

/// After a call: what Ferni kept from it, each one fixable ("Not quite") or
/// forgettable (design north star §3.4). Nothing shows when the call taught
/// nothing new, or when the server has nothing to show.
struct RememberCard: View {
    let call: CallSession
    let remembered: CallRemembered
    @State private var items: [CallRemembered.Item] = []
    @State private var editing: String?
    @State private var draft = ""
    @State private var problem: String?

    var body: some View {
        // A permanent zero-height anchor: .task on a view that renders nothing never runs.
        VStack(spacing: 0) {
            Color.clear.frame(height: 0)
            if !items.isEmpty {
                VStack(alignment: .leading, spacing: FerniSpace.breath) {
                    Text("I'll remember")
                        .font(FerniType.headline)
                        .foregroundStyle(FerniColor.textPrimary)
                    ForEach(items) { item in
                        if editing == item.id { editor(item) } else { row(item) }
                    }
                    if let problem {
                        Text(problem)
                            .font(FerniType.footnote)
                            .foregroundStyle(FerniColor.textSecondary)
                    }
                }
                .padding(FerniSpace.pause)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
                .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).stroke(FerniColor.border))
                .transition(.opacity)
            }
        }
        .task(id: call.startedAt) { await load() }
    }

    private func row(_ item: CallRemembered.Item) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(item.sentence)
                .font(FerniType.body)
                .foregroundStyle(FerniColor.textSecondary)
            HStack(spacing: FerniSpace.rest) {
                Button("Not quite") {
                    draft = item.value
                    editing = item.id
                    problem = nil
                }
                .accessibilityLabel("Not quite: correct \(item.sentence)")
                Button("Forget") { Task { await forget(item) } }
                    .accessibilityLabel("Forget \(item.sentence)")
            }
            .font(FerniType.footnote)
            .tint(FerniColor.accent)
            .frame(minHeight: 44)
        }
    }

    private func editor(_ item: CallRemembered.Item) -> some View {
        VStack(alignment: .leading, spacing: FerniSpace.breath) {
            if let key = item.key {
                Text(key.prefix(1).uppercased() + key.dropFirst())
                    .font(FerniType.footnote)
                    .foregroundStyle(FerniColor.textSecondary)
            }
            TextField("What's right?", text: $draft)
                .textFieldStyle(.roundedBorder)
                .submitLabel(.done)
                .onSubmit { Task { await save(item) } }
                .onChange(of: draft) { _, text in
                    if text.count > CallRemembered.maxCorrection { draft = String(text.prefix(CallRemembered.maxCorrection)) }
                }
            HStack(spacing: FerniSpace.rest) {
                Button("Cancel") { editing = nil }
                Button("Save") { Task { await save(item) } }
                    .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .font(FerniType.footnote)
            .tint(FerniColor.accent)
            .frame(minHeight: 44)
        }
    }

    /// Facts are written as the call wraps up, so look once more a little later.
    private func load() async {
        guard let since = call.startedAt else { return }
        for attempt in 0..<2 {
            if attempt > 0 { try? await Task.sleep(for: .seconds(4)) }
            items = await remembered.items(since: since)
            if !items.isEmpty { return }
        }
    }

    private func save(_ item: CallRemembered.Item) async {
        switch await remembered.applyCorrection(item, to: draft) {
        case .updated(let fixed):
            items = items.map { $0.id == item.id ? fixed : $0 }
            editing = nil
            problem = nil
        case .removed:
            items.removeAll { $0.id == item.id }
            editing = nil
            problem = nil
        case .failed:
            problem = String(localized: "Couldn't save that. Try again?")
        }
    }

    private func forget(_ item: CallRemembered.Item) async {
        let before = items
        items.removeAll { $0 == item }
        if !(await remembered.forget(item)) {
            items = before
            problem = String(localized: "Couldn't forget that. Try again?")
        }
    }
}

/// "When did I mention Ana?": the notes that answer, with when you said them.
/// Searched on this phone by its own model; shown only where that exists, and
/// never while the memory lock is on (#2868 item 33), even if moved outside the gate.
struct OnDeviceSearch: ViewModifier {
    @Binding var query: String
    let locked: Bool
    let submit: () -> Void

    static func offered(available: Bool, locked: Bool) -> Bool { available && !locked }

    func body(content: Content) -> some View {
        if Self.offered(available: NoteSearch.isAvailable, locked: locked) {
            content
                .searchable(text: $query, prompt: Text("When did I mention…"))
                .onSubmit(of: .search, submit)
        } else {
            content
        }
    }
}

/// Shared gate for every screen showing a person's memories or personal history:
/// owns both the locked state (with auto-unlock on arrival) and the app-switcher shield.
struct MemoryLockGate<Content: View>: View {
    let title: String
    let lock: MemoryLock
    @ViewBuilder let content: () -> Content
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        Group {
            if lock.isLocked {
                // Locked: nothing is fetched or shown until the phone's owner confirms.
                ContentUnavailableView {
                    Label("\(title) is locked", systemImage: "lock")
                } actions: {
                    Button("Unlock with \(lock.method ?? String(localized: "passcode"))") { Task { _ = await lock.unlock() } }
                        .buttonStyle(.borderedProminent)
                        .tint(FerniColor.accent)
                }
                .task { _ = await lock.unlock() }
            } else {
                content()
            }
        }
        // The app switcher's snapshot never shows personal content when the lock is on.
        .overlay { if lock.isEnabled && scenePhase != .active { Rectangle().fill(.regularMaterial).ignoresSafeArea() } }
    }
}

/// Everything Ferni remembers, grouped, each note forgettable (UX spec §5).
struct MemoryScreen: View {
    let memory: MemoryStore
    let lock: MemoryLock
    @State private var query = ""
    @State private var search = NoteSearch(ranker: OnDeviceNoteRanker())

    var body: some View {
        MemoryLockGate(title: String(localized: "What Ferni remembers"), lock: lock) {
            notes
        }
        .navigationTitle("What Ferni remembers")
        .navigationBarTitleDisplayMode(.inline)
    }

    @ViewBuilder private var searchResults: some View {
        Section {
            switch search.state {
            case .searching:
                ProgressView()
            case .done where search.results.isEmpty, .failed:
                Text("Nothing in your notes about that.")
                    .foregroundStyle(FerniColor.textSecondary)
            default:
                ForEach(search.results) { note in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(note.content)
                        if let when = note.learnedAt {
                            Text(when.formatted(date: .abbreviated, time: .omitted))
                                .font(FerniType.footnote)
                                .foregroundStyle(FerniColor.textSecondary)
                        }
                    }
                }
            }
        } header: {
            Text("From your notes")
        } footer: {
            Text("Searched on this iPhone. Nothing left it.")
        }
    }

    private var notes: some View {
        List {
            if !query.isEmpty, search.state != .idle { searchResults }
            switch memory.load {
            case .failed where memory.notes.isEmpty:
                Section {
                    Text("Couldn't load your notes.")
                    Button("Try again") { Task { await memory.refresh() } }
                }
            case .loaded where memory.notes.isEmpty:
                Text("Nothing yet. As you talk, Ferni keeps notes here so you never have to repeat yourself.")
                    .foregroundStyle(FerniColor.textSecondary)
            default:
                ForEach(Self.groups, id: \.kind) { group in
                    let notes = memory.notes.filter { $0.kind == group.kind }
                    if !notes.isEmpty {
                        Section(group.title) {
                            ForEach(notes) { note in
                                Text(note.content)
                                    .swipeActions {
                                        if note.canForget {
                                            Button("Forget", role: .destructive) { Task { await memory.forget(note) } }
                                        }
                                    }
                                    .accessibilityAction(named: "Forget") {
                                        if note.canForget { Task { await memory.forget(note) } }
                                    }
                            }
                        }
                    }
                }
                Section {
                } footer: {
                    Text("Ferni's team shares what you tell Ferni, so Maya and the others know it too.")
                }
            }
        }
        .overlay { if memory.load == .loading && memory.notes.isEmpty { ProgressView() } }
        .modifier(OnDeviceSearch(query: $query, locked: lock.isLocked) { Task { await search.search(query, in: memory.notes) } })
        .onChange(of: query) { _, text in if text.isEmpty { search.clear() } }
        .task { await memory.refresh() }
        .refreshable { await memory.refresh() }
    }

    static let groups: [(kind: String, title: String)] = [
        ("goal", "Things you're working on"),
        ("preference", "Things you like"),
        ("fact", "About you"),
        ("pattern", "Your rhythms"),
    ]
}
