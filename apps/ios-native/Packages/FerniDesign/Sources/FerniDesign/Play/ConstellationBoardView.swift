import SwiftUI
import UIKit

/// Calm night-sky tactile star-tracing board backed by `ConstellationEngine` (#5383).
/// Respects Reduce Motion and crisis suppression; uses discrete state animations only.
public struct ConstellationBoardView: View {
    public let uid: String?
    public let progressStore: ConstellationProgressStore
    public let reduceMotion: Bool
    public let suppressed: Bool

    @State private var engine: ConstellationEngine
    @State private var hintStarIndex: Int?
    @State private var statusText: String
    @State private var hintTask: Task<Void, Never>?

    public init(
        uid: String?,
        progressStore: ConstellationProgressStore = ConstellationProgressStore(),
        reduceMotion: Bool,
        suppressed: Bool
    ) {
        self.uid = uid
        self.progressStore = progressStore
        self.reduceMotion = reduceMotion
        self.suppressed = suppressed
        let initial = ConstellationEngine(bestCompleted: progressStore.bestCompleted(for: uid))
        _engine = State(initialValue: initial)
        _statusText = State(initialValue: initial.currentPattern.subtitle)
    }

    public var body: some View {
        let pattern = engine.currentPattern
        VStack(alignment: .leading, spacing: FerniSpace.pause) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Constellation Connect")
                        .font(FerniType.section)
                        .foregroundStyle(FerniColor.textPrimary)
                    Text("\(pattern.name) · \(engine.completedCount) lit · Best \(engine.bestCompleted)")
                        .font(FerniType.caption)
                        .foregroundStyle(FerniColor.textMuted)
                }
                Spacer()
                Button("Next sky") { advanceSky() }
                    .font(FerniType.button)
                    .foregroundStyle(FerniColor.accent)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }

            Text(statusText)
                .font(FerniType.footnote)
                .foregroundStyle(FerniColor.textSecondary)

            GeometryReader { geo in
                let size = geo.size
                ZStack {
                    RoundedRectangle(cornerRadius: FerniRadius.large)
                        .fill(
                            LinearGradient(
                                colors: [
                                    Color(red: 0.08, green: 0.10, blue: 0.14),
                                    Color(red: 0.12, green: 0.16, blue: 0.18),
                                ],
                                startPoint: .topLeading,
                                endPoint: .bottomTrailing
                            )
                        )

                    Canvas { context, canvasSize in
                        drawConstellationLines(in: &context, size: canvasSize, pattern: pattern)
                    }
                    .allowsHitTesting(false)

                    ForEach(Array(pattern.stars.enumerated()), id: \.offset) { index, star in
                        starButton(index: index, star: star, pattern: pattern, in: size)
                    }
                }
            }
            .frame(height: 186)
            .clipShape(RoundedRectangle(cornerRadius: FerniRadius.large))
            .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).stroke(FerniColor.border))
        }
        .padding(FerniSpace.rest)
        .background(FerniColor.surfaceRaised, in: RoundedRectangle(cornerRadius: FerniRadius.large))
        .overlay(RoundedRectangle(cornerRadius: FerniRadius.large).stroke(FerniColor.border))
        .onChange(of: uid) { _, nextUID in
            hintTask?.cancel()
            hintTask = nil
            hintStarIndex = nil
            let nextEngine = ConstellationEngine(bestCompleted: progressStore.bestCompleted(for: nextUID))
            engine = nextEngine
            statusText = nextEngine.currentPattern.subtitle
        }
        .onDisappear {
            hintTask?.cancel()
            hintTask = nil
        }
    }

    private func drawConstellationLines(in context: inout GraphicsContext, size: CGSize, pattern: ConstellationPattern) {
        let points = pattern.stars.map { CGPoint(x: $0.x * size.width, y: $0.y * size.height) }
        guard points.count >= 2 else { return }

        // Subtle dashed guide path so the shape feels inviting without visual clutter.
        var guide = Path()
        guide.move(to: points[0])
        for pt in points.dropFirst() { guide.addLine(to: pt) }
        context.stroke(
            guide,
            with: .color(Color.white.opacity(0.14)),
            style: StrokeStyle(lineWidth: 1.2, dash: [4, 5])
        )

        // Warm starlight arcs connecting already-tapped stars.
        if engine.connectedCount >= 2 {
            var lit = Path()
            lit.move(to: points[0])
            for idx in 1..<min(engine.connectedCount, points.count) {
                lit.addLine(to: points[idx])
            }
            context.stroke(
                lit,
                with: .color(Color(red: 0.72, green: 0.85, blue: 0.64).opacity(0.32)),
                style: StrokeStyle(lineWidth: 6, lineCap: .round, lineJoin: .round)
            )
            context.stroke(
                lit,
                with: .color(Color(red: 0.97, green: 0.93, blue: 0.78)),
                style: StrokeStyle(lineWidth: 2.2, lineCap: .round, lineJoin: .round)
            )
        }
    }

    private func starButton(index: Int, star: ConstellationStar, pattern: ConstellationPattern, in size: CGSize) -> some View {
        let isConnected = index < engine.connectedCount
        let isNext = index == engine.connectedCount
        let isHinted = hintStarIndex == index
        let position = CGPoint(x: star.x * size.width, y: star.y * size.height)

        return Button { handleTap(index) } label: {
            ZStack {
                if isNext || isHinted {
                    Circle()
                        .stroke(
                            isHinted ? Color(red: 0.98, green: 0.86, blue: 0.56) : Color.white.opacity(0.45),
                            lineWidth: isHinted ? 2.2 : 1.4
                        )
                        .frame(width: isHinted ? 30 : 24, height: isHinted ? 30 : 24)
                }
                Circle()
                    .fill(
                        isConnected
                            ? Color(red: 0.98, green: 0.94, blue: 0.78)
                            : (isNext ? Color(red: 0.74, green: 0.88, blue: 0.68) : Color.white.opacity(0.55))
                    )
                    .frame(width: isConnected ? 13 : (isNext ? 12 : 9), height: isConnected ? 13 : (isNext ? 12 : 9))
                    .shadow(color: isConnected ? Color(red: 0.98, green: 0.92, blue: 0.68).opacity(0.65) : .clear, radius: 5)
            }
            .frame(width: 44, height: 44)
            .contentShape(Circle())
            .scaleEffect((isConnected || isHinted) && !reduceMotion ? 1.08 : 1.0)
            .animation(reduceMotion ? nil : .spring(response: 0.25, dampingFraction: 0.72), value: isConnected || isHinted)
        }
        .buttonStyle(.plain)
        .position(position)
        .accessibilityLabel(starAccessibilityLabel(index: index, total: pattern.stars.count, isConnected: isConnected, isNext: isNext))
    }

    private func starAccessibilityLabel(index: Int, total: Int, isConnected: Bool, isNext: Bool) -> String {
        let state = isConnected ? ", connected" : (isNext ? ", next star" : "")
        return "Star \(index + 1) of \(total)\(state)"
    }

    private func handleTap(_ index: Int) {
        guard !suppressed else { return }
        switch engine.tap(starIndex: index) {
        case .connected(let star, let total):
            hintTask?.cancel()
            hintTask = nil
            hintStarIndex = nil
            if !reduceMotion { UIImpactFeedbackGenerator(style: .soft).impactOccurred() }
            statusText = "\(star) of \(total) stars lit."
        case .constellationComplete(let name, let next, _, let best):
            hintTask?.cancel()
            hintTask = nil
            hintStarIndex = nil
            progressStore.recordBest(best, for: uid)
            if !reduceMotion { UINotificationFeedbackGenerator().notificationOccurred(.success) }
            statusText = "\(name) is lit. Next up: \(next.name)."
        case .gentleHint(let expected):
            if !reduceMotion { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
            statusText = "Try the softly ringed star (#\(expected + 1))."
            flashHint(expected)
        }
    }

    private func advanceSky() {
        guard !suppressed else { return }
        hintTask?.cancel()
        hintTask = nil
        hintStarIndex = nil
        engine.skipToNext()
        statusText = engine.currentPattern.subtitle
    }

    private func flashHint(_ starIndex: Int) {
        hintTask?.cancel()
        hintStarIndex = starIndex
        hintTask = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(650))
            if !Task.isCancelled, hintStarIndex == starIndex { hintStarIndex = nil }
        }
    }
}
