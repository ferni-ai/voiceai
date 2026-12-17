package ai.ferni.nativeapp

import ai.ferni.nativeapp.domain.AndroidCallNotificationSpec
import ai.ferni.nativeapp.domain.AvatarExpression
import ai.ferni.nativeapp.domain.CallPhase
import ai.ferni.nativeapp.domain.CompanionController
import ai.ferni.nativeapp.domain.CompanionSurface
import ai.ferni.nativeapp.domain.EmotionalHapticCue
import ai.ferni.nativeapp.domain.HapticCuePolicy
import ai.ferni.nativeapp.platform.FerniCallNotification
import ai.ferni.nativeapp.platform.FerniHaptics
import ai.ferni.nativeapp.platform.FerniQuickSettingsTileService
import ai.ferni.nativeapp.ui.FerniAvatar
import ai.ferni.nativeapp.ui.FerniTheme
import android.animation.ValueAnimator
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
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
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

class MainActivity : ComponentActivity() {
    private val pendingAction = mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        captureIntent(intent)
        setContent {
            FerniTheme {
                FerniCompanionRoot(
                    shellEnabled = BuildConfig.COMPANION_SHELL_ENABLED,
                    superpowersEnabled = BuildConfig.ANDROID_SUPERPOWERS_ENABLED,
                    incomingAction = pendingAction.value,
                    onActionHandled = { pendingAction.value = null },
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        captureIntent(intent)
    }

    private fun captureIntent(intent: Intent?) {
        when {
            intent?.action == FerniCallNotification.ACTION_HANG_UP ->
                pendingAction.value = FerniCallNotification.ACTION_HANG_UP
            intent?.getBooleanExtra(FerniQuickSettingsTileService.EXTRA_START_TALK, false) == true ->
                pendingAction.value = FerniQuickSettingsTileService.ACTION_QUICK_TALK
        }
    }
}

@Composable
fun FerniCompanionRoot(
    shellEnabled: Boolean,
    superpowersEnabled: Boolean = false,
    incomingAction: String? = null,
    onActionHandled: () -> Unit = {},
) {
    val context = LocalContext.current
    val controller = remember { CompanionController() }
    val hapticPolicy = remember { HapticCuePolicy() }
    var uiState by remember { mutableStateOf(controller.state) }
    val reduceMotion = !ValueAnimator.areAnimatorsEnabled()

    fun syncState() {
        uiState = controller.state
    }

    LaunchedEffect(incomingAction) {
        when (incomingAction) {
            FerniQuickSettingsTileService.ACTION_QUICK_TALK -> if (superpowersEnabled) {
                hapticPolicy.resetCall()
                controller.startTalk()
                controller.markLive(AvatarExpression.LISTENING)
                FerniHaptics.play(context, EmotionalHapticCue.ARRIVAL, hapticPolicy, superpowersEnabled, controller.state.hadCrisis, reduceMotion)
                syncState()
            }
            FerniCallNotification.ACTION_HANG_UP -> {
                controller.endCall()
                syncState()
            }
        }
        if (incomingAction != null) onActionHandled()
    }

    LaunchedEffect(superpowersEnabled, uiState.phase, uiState.isMuted) {
        val spec = AndroidCallNotificationSpec.build(
            superpowersEnabled = superpowersEnabled,
            phase = uiState.phase,
            personaName = "Ferni",
            isMuted = uiState.isMuted,
        )
        FerniCallNotification.sync(context, spec)
    }

    val showsNav = uiState.showsNavigation(shellEnabled)
    val surface = uiState.effectiveSurface(shellEnabled)

    Scaffold(
        bottomBar = {
            if (showsNav) {
                NavigationBar {
                    CompanionSurface.entries.forEach { item ->
                        val vector = when (item) {
                            CompanionSurface.YOUR_WORLD -> Icons.Rounded.WbTwilight
                            CompanionSurface.THE_ROOM -> Icons.Rounded.GraphicEq
                            CompanionSurface.OUR_STORY -> Icons.Rounded.AutoStories
                        }
                        NavigationBarItem(
                            selected = surface == item,
                            onClick = {
                                controller.selectSurface(item)
                                syncState()
                            },
                            icon = { Icon(vector, contentDescription = item.subtitle) },
                            label = { Text(item.title) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        val mod = Modifier.padding(padding)
        when (surface) {
            CompanionSurface.YOUR_WORLD -> CompanionPlaceholderScreen(surface, "Your open promises and daily check-ins gather here.", mod)
            CompanionSurface.THE_ROOM -> TheRoomScreen(
                phase = uiState.phase,
                expression = uiState.expression,
                isMuted = uiState.isMuted,
                hadCrisis = uiState.hadCrisis,
                superpowersEnabled = superpowersEnabled,
                reduceMotion = reduceMotion,
                onTapAvatar = {
                    FerniHaptics.play(context, EmotionalHapticCue.SOFT_TAP, hapticPolicy, superpowersEnabled, uiState.hadCrisis, reduceMotion)
                },
                onStartTalk = {
                    if (superpowersEnabled) {
                        hapticPolicy.resetCall()
                        controller.startTalk()
                        controller.markLive(AvatarExpression.LISTENING)
                        FerniHaptics.play(context, EmotionalHapticCue.ARRIVAL, hapticPolicy, true, controller.state.hadCrisis, reduceMotion)
                        syncState()
                    }
                },
                onToggleMute = {
                    controller.toggleMute()
                    syncState()
                },
                onEndCall = {
                    controller.endCall()
                    syncState()
                },
                modifier = mod,
            )
            CompanionSurface.OUR_STORY -> CompanionPlaceholderScreen(surface, "Your conversations and moments of growth gather here.", mod)
        }
    }
}

@Composable
private fun TheRoomScreen(
    phase: CallPhase,
    expression: AvatarExpression,
    isMuted: Boolean,
    hadCrisis: Boolean,
    superpowersEnabled: Boolean,
    reduceMotion: Boolean,
    onTapAvatar: () -> Unit,
    onStartTalk: () -> Unit,
    onToggleMute: () -> Unit,
    onEndCall: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        FerniAvatar(
            expression = expression,
            reduceMotion = reduceMotion,
            superpowersEnabled = superpowersEnabled,
            hadCrisis = hadCrisis,
            onTap = if (superpowersEnabled) onTapAvatar else null,
        )
        Spacer(Modifier.height(24.dp))
        val headline = when {
            phase.isActive && isMuted -> "You're muted."
            phase.isActive -> "Ferni's listening."
            else -> "Whenever you're ready."
        }
        Text(headline, style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
        Spacer(Modifier.height(24.dp))
        if (phase.isActive) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedButton(onClick = onToggleMute, shape = CircleShape, modifier = Modifier.height(52.dp)) {
                    Text(if (isMuted) "Unmute" else "Mute")
                }
                Button(onClick = onEndCall, shape = CircleShape, modifier = Modifier.height(52.dp)) {
                    Text("End")
                }
            }
        } else {
            Button(onClick = onStartTalk, shape = CircleShape, modifier = Modifier.fillMaxWidth(0.75f).height(56.dp)) {
                Text("Talk with Ferni")
            }
        }
    }
}

@Composable
private fun CompanionPlaceholderScreen(surface: CompanionSurface, body: String, modifier: Modifier = Modifier) {
    Column(modifier = modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(surface.title, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.semantics { heading() })
        Text(surface.subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Card(Modifier.fillMaxWidth()) { Text(body, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(20.dp)) }
    }
}
