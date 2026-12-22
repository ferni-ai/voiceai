package ai.ferni.nativeapp.ui

/**
 * Second-order damped spring solver translating live voice RMS amplitude into
 * organic living-presence scale modulation, synced with the `organic` spring in
 * `design-system/tokens/physics.json` (stiffness = 200, damping = 22, mass = 1.2).
 *
 * Strictly clamps to calm neutral (`0f`) whenever Reduce Motion or Crisis Hold is active.
 */
class FerniAudioSpring {
    companion object {
        const val STIFFNESS: Float = 200f
        const val DAMPING: Float = 22f
        const val MASS: Float = 1.2f
        const val MAX_SCALE_DELTA: Float = 0.032f
        const val INHALE_IMPULSE_VELOCITY: Float = 0.24f
    }

    var displacement: Float = 0f
        private set
    var velocity: Float = 0f
        private set
    private var previousRms: Float = 0f

    fun reset() {
        displacement = 0f
        velocity = 0f
        previousRms = 0f
    }

    /**
     * Advance the damped spring by [dtSeconds] given gated RMS [voiceLevel] (`0f..1f`).
     * Returns the clamped scale delta in `[-MAX_SCALE_DELTA, +MAX_SCALE_DELTA]`.
     */
    fun step(
        voiceLevel: Float,
        dtSeconds: Float,
        isSpeaking: Boolean,
        reduceMotion: Boolean,
        hadCrisis: Boolean,
    ): Float {
        if (reduceMotion || hadCrisis) {
            reset()
            return 0f
        }
        val dt = dtSeconds.coerceIn(0f, 0.05f)
        val rms = if (isSpeaking && voiceLevel.isFinite()) voiceLevel.coerceIn(0f, 1f) else 0f
        val target = rms * MAX_SCALE_DELTA

        if (isSpeaking && rms - previousRms > 0.14f && rms > 0.25f) {
            velocity += INHALE_IMPULSE_VELOCITY * MAX_SCALE_DELTA
        }
        previousRms = rms

        val accel = (-STIFFNESS * (displacement - target) - DAMPING * velocity) / MASS
        velocity += accel * dt
        displacement = (displacement + velocity * dt).coerceIn(-MAX_SCALE_DELTA, MAX_SCALE_DELTA)
        return displacement
    }
}
