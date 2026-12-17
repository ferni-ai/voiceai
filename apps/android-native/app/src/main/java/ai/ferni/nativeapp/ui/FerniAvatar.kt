package ai.ferni.nativeapp.ui

import ai.ferni.nativeapp.domain.AvatarExpression
import android.animation.ValueAnimator
import androidx.compose.animation.core.EaseInOutSine
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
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

/**
 * Native Jetpack Compose Window Avatar for Ferni.
 * Honors standing decision D1: Ferni's persona sage head with white (#FFFFFF) / warm ivory
 * (#E6DFD4) top and bottom eyelid dome caps dropping over the eyes, and honors system Reduce Motion.
 * When `superpowersEnabled` is true (and calm / motion enabled), adds a subtle speaking resonance
 * aura and gentle periodic blink.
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
) {
    val isDark = LocalFerniDarkTheme.current
    val eyelidCap = if (isDark) FerniTokens.DarkEyelidCap else FerniTokens.LightEyelidCap
    val animateLiving = superpowersEnabled && !reduceMotion && !hadCrisis

    val breathScale = if (reduceMotion) {
        1f
    } else {
        val transition = rememberInfiniteTransition(label = "ferniBreath")
        val value by transition.animateFloat(
            initialValue = 0.985f,
            targetValue = 1.02f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 3600, easing = EaseInOutSine),
                repeatMode = RepeatMode.Reverse,
            ),
            label = "breathScale",
        )
        value
    }

    val blinkPhase = if (animateLiving) {
        val transition = rememberInfiniteTransition(label = "ferniBlink")
        val value by transition.animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 4200, easing = EaseInOutSine),
                repeatMode = RepeatMode.Restart,
            ),
            label = "blinkPhase",
        )
        value
    } else {
        0f
    }
    // Brief natural blink near the end of each 4.2 s cycle (~160 ms).
    val blinkClosure = if (animateLiving && blinkPhase in 0.94f..0.98f) 1f else 0f

    val auraPulse = if (animateLiving && expression == AvatarExpression.SPEAKING) {
        val transition = rememberInfiniteTransition(label = "ferniAura")
        val value by transition.animateFloat(
            initialValue = 1.04f,
            targetValue = 1.15f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 900, easing = EaseInOutSine),
                repeatMode = RepeatMode.Reverse,
            ),
            label = "auraPulse",
        )
        value
    } else {
        0f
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
        val radius = (this.size.minDimension / 2f) * 0.84f * breathScale
        val center = Offset(this.size.width / 2f, this.size.height / 2f)
        val headBounds = Rect(center.x - radius, center.y - radius, center.x + radius, center.y + radius)
        val headClip = Path().apply { addOval(headBounds) }

        if (auraPulse > 0f) {
            drawCircle(
                color = FerniTokens.FerniPersonaSage.copy(alpha = 0.16f),
                radius = radius * auraPulse,
                center = center,
            )
        }

        drawCircle(color = FerniTokens.FerniPersonaSage, radius = radius, center = center)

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
