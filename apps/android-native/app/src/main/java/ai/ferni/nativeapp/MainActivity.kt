package ai.ferni.nativeapp

import ai.ferni.nativeapp.domain.AndroidCallNotificationSpec
import ai.ferni.nativeapp.domain.AvatarExpression
import ai.ferni.nativeapp.domain.CallPhase
import ai.ferni.nativeapp.domain.CompanionController
import ai.ferni.nativeapp.domain.CompanionSurface
import ai.ferni.nativeapp.domain.EmotionalHapticCue
import ai.ferni.nativeapp.domain.FerniVoiceSession
import ai.ferni.nativeapp.domain.HapticCuePolicy
import ai.ferni.nativeapp.platform.FerniCallForegroundService
import ai.ferni.nativeapp.platform.FerniCallNotification
import ai.ferni.nativeapp.platform.FerniHaptics
import ai.ferni.nativeapp.platform.FerniQuickSettingsTileService
import ai.ferni.nativeapp.platform.HttpVoiceTokenClient
import ai.ferni.nativeapp.platform.InternalIntentAuth
import ai.ferni.nativeapp.platform.LiveKitVoiceRoomFactory
import ai.ferni.nativeapp.ui.FerniAvatar
import ai.ferni.nativeapp.ui.FerniTheme
import android.Manifest
import android.animation.ValueAnimator
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.util.TimeZone

/** Survives configuration changes (rotation, dark mode) so active calls, crisis lock, and D5 budget persist. */
class CompanionViewModel : ViewModel() {
    val controller = CompanionController()
    val hapticPolicy = HapticCuePolicy()
    var uiState by mutableStateOf(controller.state)
        private set
    var pendingAction by mutableStateOf<String?>(null)
        private set
    var talkNotice by mutableStateOf<String?>(null)
        private set

    private var appContext: Context? = null
    private var voiceSession: FerniVoiceSession? = null
    private var callJob: Job? = null

    /** Supplied once native Android Firebase Auth attaches; suspend so Firebase getIdToken never blocks Main. */
    var bearerTokenProvider: suspend () -> String? = { null }

    fun attachAppContext(context: Context) {
        if (appContext == null) appContext = context.applicationContext
    }

    fun syncState() { uiState = controller.state; syncCallService(uiState) }
    fun queueAction(action: String) { pendingAction = action }
    fun clearAction() { pendingAction = null }
    fun showTalkNotice(message: String?) { talkNotice = message }

    fun startVoiceCall(context: Context, personaId: String = "ferni") {
        attachAppContext(context)
        if (!LiveKitVoiceRoomFactory.IS_SUPPORTED || controller.state.phase.isActive) return
        val app = context.applicationContext
        hapticPolicy.resetCall()
        val session = voiceSession ?: FerniVoiceSession(
            controller = controller,
            tokenClient = HttpVoiceTokenClient(BuildConfig.FERNI_API_BASE_URL),
            roomFactory = { LiveKitVoiceRoomFactory.create(app) },
            onUpdate = { nextState, notice ->
                uiState = nextState
                if (notice != null || !nextState.phase.isActive) talkNotice = notice
                syncCallService(nextState)
            },
        ).also { voiceSession = it }
        callJob?.cancel()
        callJob = viewModelScope.launch {
            session.start(personaId = personaId, bearerToken = bearerTokenProvider(), timezone = TimeZone.getDefault().id)
        }
    }

    fun toggleVoiceMute() {
        val session = voiceSession ?: run { controller.toggleMute(); syncState(); return }
        viewModelScope.launch { session.toggleMute() }
    }

    fun endVoiceCall() {
        callJob?.cancel(); callJob = null
        val session = voiceSession ?: run { controller.endCall(); talkNotice = null; syncState(); return }
        viewModelScope.launch { session.end(notice = null) }
    }

    private fun syncCallService(state: ai.ferni.nativeapp.domain.CompanionUiState) {
        val ctx = appContext ?: return
        val spec = AndroidCallNotificationSpec.build(BuildConfig.ANDROID_SUPERPOWERS_ENABLED, state.phase, "Ferni", state.isMuted)
        if (BuildConfig.ANDROID_SUPERPOWERS_ENABLED) FerniCallForegroundService.sync(ctx, spec) else FerniCallNotification.cancel(ctx)
    }

    override fun onCleared() {
        callJob?.cancel(); callJob = null
        val session = voiceSession; voiceSession = null
        appContext?.let { ctx ->
            FerniCallForegroundService.sync(ctx, AndroidCallNotificationSpec.build(BuildConfig.ANDROID_SUPERPOWERS_ENABLED, CallPhase.IDLE, "Ferni", false))
        }
        if (session != null) CoroutineScope(Dispatchers.Main.immediate).launch { session.end() }
        super.onCleared()
    }
}

class MainActivity : ComponentActivity() {
    private lateinit var viewModel: CompanionViewModel

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        viewModel = ViewModelProvider(this)[CompanionViewModel::class.java]
        viewModel.attachAppContext(applicationContext)
        if (savedInstanceState == null) captureAuthenticIntent(intent)
        setContent {
            FerniTheme {
                FerniCompanionRoot(
                    viewModel = viewModel,
                    shellEnabled = BuildConfig.COMPANION_SHELL_ENABLED,
                    superpowersEnabled = BuildConfig.ANDROID_SUPERPOWERS_ENABLED,
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        captureAuthenticIntent(intent)
    }

    /** Only trusts intents signed with our per-process nonce, then clears the Activity intent to prevent replay. */
    private fun captureAuthenticIntent(incoming: Intent?) {
        if (!BuildConfig.ANDROID_SUPERPOWERS_ENABLED || !InternalIntentAuth.isAuthentic(incoming)) return
        when {
            incoming?.action == FerniCallNotification.ACTION_HANG_UP ->
                viewModel.queueAction(FerniCallNotification.ACTION_HANG_UP)
            incoming?.action == FerniCallNotification.ACTION_TOGGLE_MUTE ->
                viewModel.queueAction(FerniCallNotification.ACTION_TOGGLE_MUTE)
            incoming?.getBooleanExtra(FerniQuickSettingsTileService.EXTRA_START_TALK, false) == true ->
                viewModel.queueAction(FerniQuickSettingsTileService.ACTION_QUICK_TALK)
        }
        setIntent(Intent(this, MainActivity::class.java))
    }
}

@Composable
fun FerniCompanionRoot(
    viewModel: CompanionViewModel,
    shellEnabled: Boolean,
    superpowersEnabled: Boolean = false,
) {
    val context = LocalContext.current
    val uiState = viewModel.uiState
    val incomingAction = viewModel.pendingAction
    val reduceMotion = !ValueAnimator.areAnimatorsEnabled()

    val micPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            viewModel.startVoiceCall(context.applicationContext)
        } else {
            viewModel.showTalkNotice("Microphone permission is needed to talk with Ferni.")
        }
    }

    fun requestTalk() {
        if (!superpowersEnabled || viewModel.controller.state.phase.isActive) return
        viewModel.controller.selectSurface(CompanionSurface.THE_ROOM)
        FerniHaptics.play(context, EmotionalHapticCue.SOFT_TAP, viewModel.hapticPolicy, true, viewModel.controller.state.hadCrisis, reduceMotion)
        val hasMic = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        if (hasMic) {
            viewModel.startVoiceCall(context.applicationContext)
        } else {
            micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }
        viewModel.syncState()
    }

    LaunchedEffect(incomingAction) {
        if (superpowersEnabled) {
            when (incomingAction) {
                FerniQuickSettingsTileService.ACTION_QUICK_TALK -> requestTalk()
                FerniCallNotification.ACTION_TOGGLE_MUTE -> viewModel.toggleVoiceMute()
                FerniCallNotification.ACTION_HANG_UP -> viewModel.endVoiceCall()
            }
        }
        if (incomingAction != null) viewModel.clearAction()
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
                            onClick = { viewModel.controller.selectSurface(item); viewModel.syncState() },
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
                talkNotice = viewModel.talkNotice,
                onTapAvatar = {
                    FerniHaptics.play(context, EmotionalHapticCue.SOFT_TAP, viewModel.hapticPolicy, superpowersEnabled, uiState.hadCrisis, reduceMotion)
                },
                onStartTalk = { requestTalk() },
                onToggleMute = { viewModel.toggleVoiceMute() },
                onEndCall = { viewModel.endVoiceCall() },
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
    talkNotice: String?,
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
            phase == CallPhase.CONNECTING || phase == CallPhase.WAITING_FOR_FERNI -> "Calling Ferni…"
            phase == CallPhase.RECONNECTING -> "Reconnecting…"
            phase == CallPhase.LIVE && isMuted -> "You're muted."
            phase == CallPhase.LIVE -> "Ferni's listening."
            else -> "Whenever you're ready."
        }
        Text(headline, style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
        if (talkNotice != null && !phase.isActive) {
            Spacer(Modifier.height(8.dp))
            Text(talkNotice, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.height(24.dp))
        if (phase.isActive) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (phase == CallPhase.LIVE) {
                    OutlinedButton(onClick = onToggleMute, shape = CircleShape, modifier = Modifier.height(52.dp)) {
                        Text(if (isMuted) "Unmute" else "Mute")
                    }
                }
                Button(onClick = onEndCall, shape = CircleShape, modifier = Modifier.height(52.dp)) {
                    Text(if (phase == CallPhase.LIVE) "End" else "Cancel")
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
