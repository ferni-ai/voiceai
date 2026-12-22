package ai.ferni.nativeapp.domain

import kotlin.math.abs

/**
 * Avatar voice presence driven by the agent's live speech level: three damped springs
 * (scale, glow, inhale) stepped at a fixed substep, the same model web and iOS use.
 *
 * The constants are `physics.audioEnvelope` in `design-system/tokens/physics.json`;
 * `AudioEnvelopeSpringTest` fails if they drift. Reduce Motion and the crisis hold return it
 * to rest at once and report exactly zero.
 */
class AudioEnvelopeSpring {
    companion object {
        const val SCALE_STIFFNESS = 220.0
        const val SCALE_DAMPING = 26.0
        const val GLOW_STIFFNESS = 140.0
        const val GLOW_DAMPING = 22.0
        const val INHALE_STIFFNESS = 180.0
        const val INHALE_DAMPING = 24.0
        const val MAX_SCALE_DELTA = 0.032
        const val INHALE_IMPULSE_VELOCITY = 0.24
        const val SUBSTEP_SECONDS = 1.0 / 120.0
        const val MAX_DT_SECONDS = 0.05
        const val SETTLE_EPSILON = 0.0005
    }

    /** One frame's output. [scaleDelta] is added to the avatar's scale. */
    data class Snapshot(val scaleDelta: Double, val glow: Double, val inhale: Double, val settled: Boolean)

    private class Channel(val stiffness: Double, val damping: Double) {
        var position = 0.0
        var velocity = 0.0
        var target = 0.0

        fun step(h: Double) {
            val accel = -stiffness * (position - target) - damping * velocity
            velocity += accel * h
            position += velocity * h
        }

        val settled: Boolean
            get() = abs(position - target) < SETTLE_EPSILON && abs(velocity) < SETTLE_EPSILON

        fun rest() { position = 0.0; velocity = 0.0; target = 0.0 }
    }

    private val scale = Channel(SCALE_STIFFNESS, SCALE_DAMPING)
    private val glow = Channel(GLOW_STIFFNESS, GLOW_DAMPING)
    private val inhale = Channel(INHALE_STIFFNESS, INHALE_DAMPING)
    private var speaking = false

    /** Back to calm neutral: every spring at rest, not speaking. */
    fun reset() {
        scale.rest(); glow.rest(); inhale.rest()
        speaking = false
    }

    /** True when every spring is exactly at rest (no motion left to settle). */
    val isAtRest: Boolean
        get() = listOf(scale, glow, inhale).all { it.position == 0.0 && it.velocity == 0.0 && it.target == 0.0 } && !speaking

    /**
     * Advance by [dtSeconds] with the live [voiceLevel] (`0..1`; anything else counts as 0).
     * The inhale kicks once when speaking starts; when speaking stops every spring settles to 0.
     */
    fun step(voiceLevel: Double, dtSeconds: Double, isSpeaking: Boolean, reduceMotion: Boolean, hadCrisis: Boolean): Snapshot {
        if (reduceMotion || hadCrisis) {
            reset()
            return snapshot()
        }
        if (isSpeaking != speaking) {
            speaking = isSpeaking
            if (isSpeaking) inhale.velocity += INHALE_IMPULSE_VELOCITY
        }
        val level = if (speaking && voiceLevel.isFinite()) voiceLevel.coerceIn(0.0, 1.0) else 0.0
        scale.target = level * MAX_SCALE_DELTA
        glow.target = level

        var remaining = if (dtSeconds.isFinite()) dtSeconds.coerceIn(0.0, MAX_DT_SECONDS) else 0.0
        while (remaining > 0.0) {
            val h = minOf(SUBSTEP_SECONDS, remaining)
            scale.step(h); glow.step(h); inhale.step(h)
            remaining -= h
        }
        return snapshot()
    }

    fun snapshot(): Snapshot = Snapshot(
        scaleDelta = scale.position.coerceIn(-MAX_SCALE_DELTA, MAX_SCALE_DELTA),
        glow = glow.position.coerceIn(0.0, 1.0),
        inhale = inhale.position.coerceIn(0.0, 1.0),
        settled = scale.settled && glow.settled && inhale.settled,
    )
}

/**
 * Per-frame driver for [AudioEnvelopeSpring] behind the build flag. When [enabled] is false it
 * never steps the spring and always reports rest, so a flag-off build moves exactly as before.
 */
class AudioPresence(val enabled: Boolean, val spring: AudioEnvelopeSpring = AudioEnvelopeSpring()) {
    private var lastFrameNanos = 0L

    /** One display frame at [frameTimeNanos]; returns the scale delta to add to the avatar. */
    fun onFrame(frameTimeNanos: Long, voiceLevel: Float, isSpeaking: Boolean, reduceMotion: Boolean, hadCrisis: Boolean): Float {
        if (!enabled) return 0f
        val dt = if (lastFrameNanos == 0L) 0.0 else (frameTimeNanos - lastFrameNanos) / 1_000_000_000.0
        lastFrameNanos = frameTimeNanos
        return spring.step(voiceLevel.toDouble(), dt, isSpeaking, reduceMotion, hadCrisis).scaleDelta.toFloat()
    }
}
