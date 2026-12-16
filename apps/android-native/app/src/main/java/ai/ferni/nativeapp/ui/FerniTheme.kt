package ai.ferni.nativeapp.ui

import ai.ferni.nativeapp.domain.CompanionPolicy
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

/** Matches `design-system/tokens/colors.json` (Zen Cream, Midnight Ink, Ferni persona). */
object FerniTokens {
    val ZenBackground = Color(0xFFFAF8F5)
    val ZenSurface = Color(0xFFF5F2ED)
    val ZenAccent = Color(0xFF3D5A45)
    val ZenOnAccent = Color(0xFFFAF8F5)
    val ZenTextPrimary = Color(0xFF2C2520)
    val ZenTextSecondary = Color(0xFF5C544A)

    val MidnightBackground = Color(0xFF14110E)
    val MidnightSurface = Color(0xFF1E1A16)
    val MidnightAccent = Color(0xFF8EAE7A)
    val MidnightOnAccent = Color(0xFF14110E)
    val MidnightTextPrimary = Color(0xFFF4EFE6)
    val MidnightTextSecondary = Color(0xFFCFC3B4)

    val FerniPersonaSage = Color(0xFF4A6741)
    val LightEyelidCap = Color(CompanionPolicy.LIGHT_EYELID_CAP_ARGB)
    val DarkEyelidCap = Color(CompanionPolicy.DARK_EYELID_CAP_ARGB)
}

val LocalFerniDarkTheme = staticCompositionLocalOf { false }

private val FerniLightColors = lightColorScheme(
    primary = FerniTokens.ZenAccent,
    onPrimary = FerniTokens.ZenOnAccent,
    background = FerniTokens.ZenBackground,
    onBackground = FerniTokens.ZenTextPrimary,
    surface = FerniTokens.ZenSurface,
    onSurface = FerniTokens.ZenTextPrimary,
    onSurfaceVariant = FerniTokens.ZenTextSecondary,
)

private val FerniDarkColors = darkColorScheme(
    primary = FerniTokens.MidnightAccent,
    onPrimary = FerniTokens.MidnightOnAccent,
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
    CompositionLocalProvider(LocalFerniDarkTheme provides darkTheme) {
        MaterialTheme(
            colorScheme = if (darkTheme) FerniDarkColors else FerniLightColors,
            content = content,
        )
    }
}
