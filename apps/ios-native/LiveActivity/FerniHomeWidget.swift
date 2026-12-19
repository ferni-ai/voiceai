import FerniDesign
import SwiftUI
import WidgetKit

/// Ferni on the Home Screen and in StandBy: peeking, with a Talk button that
/// starts a call through the same door as the app's (consent first). Nothing
/// personal is shown, since widgets also appear in StandBy and on shared screens.
struct FerniHomeWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "FerniHome", provider: Provider()) { _ in
            FerniHomeWidgetView()
        }
        .configurationDisplayName("Ferni")
        .description("Ferni, here when you want to talk.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
    }

    /// One entry that never changes: nothing to refresh.
    struct Provider: TimelineProvider {
        struct Entry: TimelineEntry { let date: Date }
        func placeholder(in context: Context) -> Entry { Entry(date: .now) }
        func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(Entry(date: .now)) }
        func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
            completion(Timeline(entries: [Entry(date: .now)], policy: .never))
        }
    }
}

struct FerniHomeWidgetView: View {
    @Environment(\.widgetRenderingMode) private var mode
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetFamily) private var family

    var body: some View {
        switch family {
        case .accessoryCircular:
            Button(intent: TalkIntent()) {
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: "waveform")
                        .font(.title3.weight(.semibold))
                        .accessibilityLabel("Talk with Ferni")
                }
            }
            .buttonStyle(.plain)
            .containerBackground(for: .widget) { Color.clear }
        case .accessoryRectangular:
            Button(intent: TalkIntent()) {
                HStack(spacing: 8) {
                    Image(systemName: "waveform")
                        .font(.title3.weight(.semibold))
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Ferni")
                            .font(.headline)
                        Text("Tap to talk")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 0)
                }
            }
            .buttonStyle(.plain)
            .containerBackground(for: .widget) { Color.clear }
        default:
            let peek = FerniPeek(accented: mode != .fullColor, dark: scheme == .dark)
            Group {
                if family == .systemMedium {
                    HStack {
                        peek
                        talk.frame(maxWidth: .infinity)
                    }
                } else {
                    ZStack(alignment: .topLeading) {
                        peek
                        talk
                    }
                }
            }
            .containerBackground(for: .widget) { FerniColor.background }
        }
    }

    private var talk: some View {
        Button(intent: TalkIntent()) {
            Label("Talk", systemImage: "waveform")
                .font(.headline)
        }
        .tint(FerniColor.accent)
        .buttonStyle(.borderedProminent)
        .buttonBorderShape(.capsule)
    }
}
