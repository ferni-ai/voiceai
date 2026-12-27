import Foundation
import simd

/// Family-table handoff state machine extracted from `AliveRig.swift` (#2868 items 18 & 19):
/// - Queues a second handoff arriving mid-flight so `Ferni -> Maya -> Peter` finishes on `Peter`.
/// - Scales stage travel and shrink delta under Reduce Motion instead of sliding 1.583 units.
extension AliveRig {
    /// The family table: `to` peeks in, they greet, swap places, and `to`
    /// takes the call while the one before waits small in the corner.
    /// If another handoff is already in flight, the latest target queues and runs next (#2868 item 18).
    public func handOff(to: WindowPersona) {
        if let active = handoff {
            queuedHandoff = (to == active.to) ? nil : to
            return
        }
        guard to != persona else { return }
        guestReaction = nil
        let fromCorner = guestPersona == to
        let shift = reduceMotion ? motion : 1.0
        if !fromCorner {
            guestPersona = to
            g = Guest()
            g.x.x = 2.6 * shift
            g.y.x = -0.62 * shift
            g.s.x = 1.0 - (1.0 - 0.42) * shift
            g.x.t = 1.25 * shift
            g.y.t = -0.62 * shift
            g.s.t = 1.0 - (1.0 - 0.42) * shift
        }
        handoff = Handoff(to: to, from: persona, start: time, fromCorner: fromCorner)
        flash("intrigued", seconds: 0.1)
    }

    func stepHandoff(m: Double) {
        guard var h = handoff else { return }
        let t = (time - h.start) / tempo
        let shift = reduceMotion ? motion : 1.0
        let cornerScale = 1.0 - (1.0 - 0.42) * shift

        // A new teammate peeks in from the side with two hops; one already in the corner just turns.
        if h.done == 0 {
            if h.fromCorner { h.done = 2 } else if t >= 0.22 { g.sq.v += 3.4 * m; g.y.v += 2.2 * m; cues.append(.hop); h.done = 1 }
        }
        if h.done == 1, t >= 0.52 { g.sq.v += 3.4 * m; g.y.v += 2.2 * m; cues.append(.hop); h.done = 2 }
        if h.done == 2, t >= 0.9 {                                           // they greet each other
            flash("happy", seconds: 1)
            self[.roll].v += 1.4 * m * (g.x.x - self[.stageX].x >= 0 ? 1 : -1)
            g.arch.t = 0.6; g.sq.v += 2.6 * m
            cues.append(.arrivalChime)
            h.done = 3
        }
        if h.done == 3, t >= 1.45 {                                          // swap places (scaled under Reduce Motion)
            g.x.t = 0.35 * shift; g.y.t = 0; g.s.t = 1; g.y.v += 3 * m; g.sq.v += 3 * m; g.arch.t = 0
            self[.stageX].t = -1.2 * shift; self[.stageY].t = -0.62 * shift; self[.stageS].t = cornerScale; self[.posY].v += 2 * m
            cues.append(.whoosh)
            h.done = 4
        }
        if h.done == 4, t >= 2.15 {                                          // hand over the role mid-flight
            func swap(_ a: Ch, _ b: WritableKeyPath<Guest, RigSpring>) {
                let (x, v) = (self[a].x, self[a].v)
                self[a].x = g[keyPath: b].x; self[a].v = g[keyPath: b].v
                g[keyPath: b].x = x; g[keyPath: b].v = v
            }
            swap(.stageX, \.x); swap(.stageY, \.y); swap(.stageS, \.s)
            self[.stageX].t = 0; self[.stageY].t = 0; self[.stageS].t = 1
            g.x.t = -1.2 * shift; g.y.t = -0.62 * shift; g.s.t = cornerScale
            let c = Self.colours(h.to)
            (bodyFrom, bodyTo, glowFrom, glowTo, colourT) = (c.body, c.body, c.glow, c.glow, 1)
            guestPersona = h.from
            persona = h.to
            flash("happy", seconds: 0.9)
            cues.append(.sparkle)
            handoff = nil
            if let next = queuedHandoff {
                queuedHandoff = nil
                if next != persona {
                    handOff(to: next)
                }
            }
            return
        }
        handoff = h
    }
}
