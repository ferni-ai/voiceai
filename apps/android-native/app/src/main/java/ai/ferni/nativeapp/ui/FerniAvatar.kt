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
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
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
 */
@Composable
fun FerniAvatar(
    expression: AvatarExpression,
    reduceMotion: Boolean = !ValueAnimator.areAnimatorsEnabled(),
    size: Dp = 180.dp,
    modifier: Modifier = Modifier,
) {
    val isDark = LocalFerniDarkTheme.current
    val eyelidCap = if (isDark) FerniTokens.DarkEyelidCap else FerniTokens.LightEyelidCap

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

    Canvas(
        modifier = modifier
            .size(size)
            .semantics { contentDescription = "Ferni" },
    ) {
        val radius = (this.size.minDimension / 2f) * 0.88f * breathScale
        val center = Offset(this.size.width / 2f, this.size.height / 2f)
        val headBounds = Rect(center.x - radius, center.y - radius, center.x + radius, center.y + radius)
        val headClip = Path().apply { addOval(headBounds) }

        drawCircle(color = FerniTokens.FerniPersonaSage, radius = radius, center = center)

        // Eyes sit inside the head before top/bottom D1 eyelid dome caps drop across them.
        val eyeWidth = radius * 0.22f
        val eyeHeight = radius * 0.30f
        val eyeOffsetX = radius * 0.30f
        val eyeCenterY = center.y - radius * 0.02f
        for (sign in listOf(-1f, 1f)) {
            drawOval(
                color = FerniTokens.ZenTextPrimary,
                topLeft = Offset(center.x + sign * eyeOffsetX - eyeWidth / 2f, eyeCenterY - eyeHeight / 2f),
                size = Size(eyeWidth, eyeHeight),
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
