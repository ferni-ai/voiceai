package ai.ferni.nativeapp.ui

import ai.ferni.nativeapp.domain.AudioPresence
import ai.ferni.nativeapp.domain.AvatarExpression
import android.animation.ValueAnimator
import androidx.compose.animation.core.EaseInOutSine
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.abs

/**
 * Native Jetpack Compose Window Avatar for Ferni.
 * Honors standing decision D1: Ferni's persona sage head with white (#FFFFFF) / warm ivory
 * (#E6DFD4) top and bottom eyelid dome caps dropping over the eyes, and honors system Reduce Motion.
 * Reads animated state inside the Canvas draw lambda to avoid recomposing on every frame.
 */
@Composable
fun FerniAvatar(
    expression: AvatarExpression,
    reduceMotion: Boolean = !ValueAnimator.areAnimatorsEnabled(),
    superpowersEnabled: Boolean = false,
    hadCrisis: Boolean = false,
    onTap: (() -> Unit)? = null,
    size: Dp = 180.dp,
    modifier: Modifier = Modifier,
    voiceLevel: () -> Float = { 0f },
    audioSpringEnabled: Boolean = false,
) {
    val isDark = LocalFerniDarkTheme.current
    val eyelidCap = if (isDark) FerniTokens.DarkEyelidCap else FerniTokens.LightEyelidCap
    val animateLiving = superpowersEnabled && !reduceMotion && !hadCrisis
    // Voice presence (flag-gated): one spring step per display frame from the live agent level.
    // The level is read inside the frame callback, so a level change never recomposes the avatar.
    val audioScaleDeltaState = remember { mutableFloatStateOf(0f) }
    val presence = remember(audioSpringEnabled) { AudioPresence(enabled = audioSpringEnabled) }
    val currentLevel = rememberUpdatedState(voiceLevel)
    val speaking = rememberUpdatedState(expression == AvatarExpression.SPEAKING)
    val motionOff = rememberUpdatedState(reduceMotion)
    val held = rememberUpdatedState(hadCrisis)
    if (presence.enabled) {
        LaunchedEffect(presence) {
            while (true) {
                withFrameNanos { frameNanos ->
                    audioScaleDeltaState.floatValue = presence.onFrame(
                        frameNanos, currentLevel.value(), speaking.value, motionOff.value, held.value,
                    )
                }
            }
        }
    }

    val breathState: State<Float> = if (reduceMotion) {
        remember { mutableFloatStateOf(1f) }
    } else {
        rememberInfiniteTransition(label = "ferniBreath").animateFloat(
            initialValue = 0.985f,
            targetValue = 1.02f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 3600, easing = EaseInOutSine),
                repeatMode = RepeatMode.Reverse,
            ),
            label = "breathScale",
        )
    }

    val blinkPhaseState: State<Float> = if (animateLiving) {
        rememberInfiniteTransition(label = "ferniBlink").animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 4200, easing = LinearEasing),
                repeatMode = RepeatMode.Restart,
            ),
            label = "blinkPhase",
        )
    } else {
        remember { mutableFloatStateOf(0f) }
    }

    val auraAlphaState = animateFloatAsState(
        targetValue = if (animateLiving && expression == AvatarExpression.SPEAKING) 0.16f else 0f,
        animationSpec = tween(durationMillis = 260, easing = EaseInOutSine),
        label = "auraAlpha",
    )
    val auraPulseState: State<Float> = if (animateLiving && expression == AvatarExpression.SPEAKING) {
        rememberInfiniteTransition(label = "ferniAura").animateFloat(
            initialValue = 1.04f,
            targetValue = 1.15f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 900, easing = EaseInOutSine),
                repeatMode = RepeatMode.Reverse,
            ),
            label = "auraPulse",
        )
    } else {
        remember { mutableFloatStateOf(1.04f) }
    }

    val tapModifier = if (onTap != null) {
        Modifier.clickable(
            interactionSource = remember { MutableInteractionSource() },
            indication = null,
            onClick = onTap,
        )
    } else {
        Modifier
    }

    Canvas(
        modifier = modifier
            .size(size)
            .then(tapModifier)
            .semantics { contentDescription = "Ferni" },
    ) {
        val liveScale = breathState.value + audioScaleDeltaState.floatValue
        val radius = (this.size.minDimension / 2f) * (if (superpowersEnabled) 0.84f else 0.88f) * liveScale
        val center = Offset(this.size.width / 2f, this.size.height / 2f)
        val headBounds = Rect(center.x - radius, center.y - radius, center.x + radius, center.y + radius)
        val headClip = Path().apply { addOval(headBounds) }

        val auraAlpha = auraAlphaState.value
        if (auraAlpha > 0.005f) {
            drawCircle(
                color = FerniTokens.FerniPersonaSage.copy(alpha = auraAlpha),
                radius = radius * auraPulseState.value,
                center = center,
            )
        }

        drawCircle(color = FerniTokens.FerniPersonaSage, radius = radius, center = center)

        // Smooth triangular natural blink over ~168 ms (0.94..0.98 of a 4.2 s linear cycle).
        val phase = blinkPhaseState.value
        val blinkClosure = if (animateLiving && phase in 0.94f..0.98f) {
            val t = (phase - 0.94f) / 0.04f
            1f - abs(t * 2f - 1f)
        } else {
            0f
        }

        // Eyes sit inside the head before top/bottom D1 eyelid dome caps drop across them.
        val eyeWidth = radius * 0.22f
        val eyeHeight = radius * 0.30f * (1f - 0.85f * blinkClosure)
        val eyeOffsetX = radius * 0.30f
        val eyeCenterY = center.y - radius * 0.02f
        for (sign in listOf(-1f, 1f)) {
            drawOval(
                color = FerniTokens.ZenTextPrimary,
                topLeft = Offset(center.x + sign * eyeOffsetX - eyeWidth / 2f, eyeCenterY - eyeHeight / 2f),
                size = Size(eyeWidth, eyeHeight.coerceAtLeast(2f)),
            )
        }

        // Standing decision D1: light/warm-ivory eyelid dome caps over top and bottom of the head.
        val topDrop = when (expression) {
            AvatarExpression.COMFORTING, AvatarExpression.WARM -> radius * 0.34f
            AvatarExpression.THINKING -> radius * 0.28f
            else -> radius * 0.22f
        }
        val bottomLift = when (expression) {
            AvatarExpression.WARM -> radius * 0.32f
            AvatarExpression.SPEAKING -> radius * 0.18f
            else -> radius * 0.24f
        }
        clipPath(headClip) {
            drawOval(
                color = eyelidCap,
                topLeft = Offset(center.x - radius * 1.15f, headBounds.top - radius * 1.10f + topDrop),
                size = Size(radius * 2.30f, radius * 1.35f),
            )
            drawOval(
                color = eyelidCap,
                topLeft = Offset(center.x - radius * 1.15f, headBounds.bottom - bottomLift),
                size = Size(radius * 2.30f, radius * 1.35f),
            )
        }
    }
}
