// Generated from design-system/tokens/physics.json — do not edit by hand.
// Run: node design-system/generate-native-physics-tokens.js

package ai.ferni.nativeapp.ui

import androidx.compose.animation.core.SpringSpec
import androidx.compose.animation.core.spring
import kotlin.math.sqrt

/** Damped-spring physics token synced with design-system/tokens/physics.json. */
data class FerniSpringSpec(
    val tension: Float,
    val friction: Float,
    val mass: Float,
) {
    /** Exact Compose SpringSpec using dampingRatio = c / (2 * sqrt(k * m)). */
    fun toComposeSpring(): SpringSpec<Float> {
        val critical = 2f * sqrt(tension * mass)
        val dampingRatio = if (critical > 0f) (friction / critical).coerceAtLeast(0.1f) else 1f
        return spring(dampingRatio = dampingRatio, stiffness = tension / mass)
    }
}

/** Canonical emotional spring tokens shared across Web, iOS, and Android. */
object FerniPhysics {
    val snappy = FerniSpringSpec(tension = 400f, friction = 30f, mass = 1f)
    val gentle = FerniSpringSpec(tension = 170f, friction = 26f, mass = 1f)
    val bouncy = FerniSpringSpec(tension = 300f, friction = 10f, mass = 1f)
    val heavy = FerniSpringSpec(tension = 120f, friction = 40f, mass = 2f)
    val ethereal = FerniSpringSpec(tension = 80f, friction = 20f, mass = 0.5f)
    val organic = FerniSpringSpec(tension = 200f, friction = 22f, mass = 1.2f)
}

/** Living presence breathing & voice-envelope spring invariants. */
object FerniPresencePhysics {
    const val BREATH_MIN_SCALE: Float = 0.98f
    const val BREATH_MAX_SCALE: Float = 1.02f
    const val BREATH_DURATION_MS: Int = 4000
    const val AUDIO_SCALE_DELTA_MAX: Float = 0.032f
    const val INHALE_IMPULSE_VELOCITY: Float = 0.24f

    /** Living presence motion freezes to calm neutral under Reduce Motion or Crisis Hold. */
    fun allowsLivingPresence(reduceMotion: Boolean, hadCrisis: Boolean): Boolean =
        !reduceMotion && !hadCrisis
}
