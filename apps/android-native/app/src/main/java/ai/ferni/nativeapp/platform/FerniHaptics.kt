package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.domain.EmotionalHapticCue
import ai.ferni.nativeapp.domain.HapticCuePolicy
import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

/**
 * Tactile emotional haptics for Android using `VibrationEffect.Composition` (API 31+)
 * with a clean `VibrationEffect.createOneShot` fallback for API 28–30.
 * Strictly fail-closed when superpowers are off, during/after crisis, or under Reduce Motion.
 */
object FerniHaptics {
    fun play(
        context: Context,
        cue: EmotionalHapticCue,
        policy: HapticCuePolicy,
        enabled: Boolean,
        hadCrisis: Boolean,
        reduceMotion: Boolean,
    ): Boolean {
        if (!policy.shouldPlay(cue, enabled = enabled, hadCrisis = hadCrisis, reduceMotion = reduceMotion)) {
            return false
        }
        val vibrator = resolveVibrator(context) ?: return false
        if (!vibrator.hasVibrator()) return false

        val effect = buildEffect(cue)
        vibrator.vibrate(effect)
        return true
    }

    private fun resolveVibrator(context: Context): Vibrator? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            context.getSystemService(VibratorManager::class.java)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }

    private fun buildEffect(cue: EmotionalHapticCue): VibrationEffect {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val comp = VibrationEffect.startComposition()
            when (cue) {
                EmotionalHapticCue.ARRIVAL -> {
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, 0.5f)
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.7f, 90)
                }
                EmotionalHapticCue.WARM_ACK -> {
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, 0.6f)
                }
                EmotionalHapticCue.CELEBRATION -> {
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.6f)
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.85f, 80)
                }
                EmotionalHapticCue.COMFORT_PULSE -> {
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_THUD, 0.45f)
                }
                EmotionalHapticCue.SOFT_TAP -> {
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, 0.4f)
                }
            }
            return comp.compose()
        }
        val durationMs = when (cue) {
            EmotionalHapticCue.ARRIVAL -> 36L
            EmotionalHapticCue.WARM_ACK -> 22L
            EmotionalHapticCue.CELEBRATION -> 44L
            EmotionalHapticCue.COMFORT_PULSE -> 50L
            EmotionalHapticCue.SOFT_TAP -> 16L
        }
        return VibrationEffect.createOneShot(durationMs, VibrationEffect.DEFAULT_AMPLITUDE)
    }
}
