package ai.ferni.nativeapp.ui

import ai.ferni.nativeapp.domain.AvatarExpression
import androidx.compose.animation.core.EaseInOutSine
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Native Jetpack Compose Window Avatar for Ferni.
 * Honors standing decision D1 (white/warm-ivory eyelid caps) and reduces motion cleanly.
 */
@Composable
fun FerniAvatar(
    expression: AvatarExpression,
    reduceMotion: Boolean = false,
    size: Dp = 180.dp,
    modifier: Modifier = Modifier,
) {
    val isDark = isSystemInDarkTheme()
    val bodyColor = MaterialTheme.colorScheme.primary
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
        drawCircle(color = bodyColor, radius = radius, center = center)

        val eyeWidth = radius * 0.24f
        val eyeHeight = when (expression) {
            AvatarExpression.WARM, AvatarExpression.COMFORTING -> radius * 0.22f
            AvatarExpression.SPEAKING -> radius * 0.34f
            else -> radius * 0.30f
        }
        val eyeOffsetX = radius * 0.31f
        val eyeCenterY = center.y - radius * 0.04f

        for (sign in listOf(-1f, 1f)) {
            val left = center.x + sign * eyeOffsetX - eyeWidth / 2f
            val top = eyeCenterY - eyeHeight / 2f
            drawOval(
                color = eyelidCap,
                topLeft = Offset(left, top),
                size = Size(eyeWidth, eyeHeight),
            )
        }
    }
}
