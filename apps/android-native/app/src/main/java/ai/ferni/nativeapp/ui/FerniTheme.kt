package ai.ferni.nativeapp.ui

import ai.ferni.nativeapp.domain.CompanionPolicy
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object FerniTokens {
    val ZenBackground = Color(0xFFFAF8F5)
    val ZenSurface = Color(0xFFF3EFE8)
    val ZenSage = Color(0xFF4A6741)
    val ZenTextPrimary = Color(0xFF2C2520)
    val ZenTextSecondary = Color(0xFF5C544A)

    val MidnightBackground = Color(0xFF14110E)
    val MidnightSurface = Color(0xFF1E1A16)
    val MidnightSage = Color(0xFF8EAE7A)
    val MidnightTextPrimary = Color(0xFFF4EFE6)
    val MidnightTextSecondary = Color(0xFFCFC3B4)

    val LightEyelidCap = Color(CompanionPolicy.LIGHT_EYELID_CAP_ARGB)
    val DarkEyelidCap = Color(CompanionPolicy.DARK_EYELID_CAP_ARGB)
}

private val FerniLightColors = lightColorScheme(
    primary = FerniTokens.ZenSage,
    onPrimary = Color.White,
    background = FerniTokens.ZenBackground,
    onBackground = FerniTokens.ZenTextPrimary,
    surface = FerniTokens.ZenSurface,
    onSurface = FerniTokens.ZenTextPrimary,
    onSurfaceVariant = FerniTokens.ZenTextSecondary,
)

private val FerniDarkColors = darkColorScheme(
    primary = FerniTokens.MidnightSage,
    onPrimary = FerniTokens.MidnightBackground,
    background = FerniTokens.MidnightBackground,
    onBackground = FerniTokens.MidnightTextPrimary,
    surface = FerniTokens.MidnightSurface,
    onSurface = FerniTokens.MidnightTextPrimary,
    onSurfaceVariant = FerniTokens.MidnightTextSecondary,
)

@Composable
fun FerniTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = if (darkTheme) FerniDarkColors else FerniLightColors,
        content = content,
    )
}
