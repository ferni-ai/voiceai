package ai.ferni.nativeapp

import ai.ferni.nativeapp.domain.AvatarExpression
import ai.ferni.nativeapp.domain.CallPhase
import ai.ferni.nativeapp.domain.CompanionPolicy
import ai.ferni.nativeapp.domain.CompanionSurface
import ai.ferni.nativeapp.ui.FerniAvatar
import ai.ferni.nativeapp.ui.FerniTheme
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoStories
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.WbTwilight
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            FerniTheme {
                FerniCompanionRoot(shellEnabled = BuildConfig.COMPANION_SHELL_ENABLED)
            }
        }
    }
}

@Composable
fun FerniCompanionRoot(shellEnabled: Boolean) {
    var selected by rememberSaveable { mutableStateOf(CompanionSurface.THE_ROOM) }
    val phase = CallPhase.IDLE
    val hadCrisis = false

    val showsNav = CompanionPolicy.showsNavigation(shellEnabled, phase, hadCrisis)
    val surface = CompanionPolicy.effectiveSurface(selected, shellEnabled, phase, hadCrisis)

    Scaffold(
        bottomBar = {
            if (showsNav) {
                NavigationBar {
                    CompanionSurface.entries.forEach { item ->
                        NavigationBarItem(
                            selected = surface == item,
                            onClick = { selected = item },
                            icon = {
                                val vector = when (item) {
                                    CompanionSurface.YOUR_WORLD -> Icons.Rounded.WbTwilight
                                    CompanionSurface.THE_ROOM -> Icons.Rounded.GraphicEq
                                    CompanionSurface.OUR_STORY -> Icons.Rounded.AutoStories
                                }
                                Icon(vector, contentDescription = item.subtitle)
                            },
                            label = { Text(item.title) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        when (surface) {
            CompanionSurface.YOUR_WORLD -> CompanionPlaceholderScreen(
                surface = surface,
                body = "Your open promises and daily check-ins gather here.",
                modifier = Modifier.padding(padding),
            )
            CompanionSurface.THE_ROOM -> TheRoomScreen(modifier = Modifier.padding(padding))
            CompanionSurface.OUR_STORY -> CompanionPlaceholderScreen(
                surface = surface,
                body = "Your conversations and moments of growth gather here.",
                modifier = Modifier.padding(padding),
            )
        }
    }
}

@Composable
private fun TheRoomScreen(modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        FerniAvatar(expression = AvatarExpression.LISTENING)
        Spacer(modifier = Modifier.height(24.dp))
        Text(
            text = "Whenever you're ready.",
            style = MaterialTheme.typography.headlineSmall,
            modifier = Modifier.semantics { heading() },
        )
        Spacer(modifier = Modifier.height(24.dp))
        Button(
            onClick = { },
            shape = CircleShape,
            modifier = Modifier
                .fillMaxWidth(0.75f)
                .height(56.dp),
        ) {
            Text("Talk with Ferni")
        }
    }
}

@Composable
private fun CompanionPlaceholderScreen(
    surface: CompanionSurface,
    body: String,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            text = surface.title,
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            text = surface.subtitle,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Card(modifier = Modifier.fillMaxWidth()) {
            Text(
                text = body,
                style = MaterialTheme.typography.bodyLarge,
                modifier = Modifier.padding(20.dp),
            )
        }
    }
}
