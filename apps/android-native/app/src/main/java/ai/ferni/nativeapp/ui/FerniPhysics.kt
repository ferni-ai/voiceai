// Generated from design-system/tokens/physics.json — do not edit by hand.
// Run: node design-system/generate-native-physics-tokens.js

package ai.ferni.nativeapp.ui

/** The avatar breath (fluidMotion.breathing), shared with web and iOS. */
object FerniPresencePhysics {
    const val BREATH_MIN_SCALE: Float = 0.98f
    const val BREATH_MAX_SCALE: Float = 1.02f
    const val BREATH_DURATION_MS: Int = 4000

    /** Living presence motion freezes to calm neutral under Reduce Motion or Crisis Hold. */
    fun allowsLivingPresence(reduceMotion: Boolean, hadCrisis: Boolean): Boolean =
        !reduceMotion && !hadCrisis
}
