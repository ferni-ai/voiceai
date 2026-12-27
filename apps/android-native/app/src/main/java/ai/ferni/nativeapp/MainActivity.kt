package ai.ferni.nativeapp

import ai.ferni.nativeapp.domain.AndroidAuthSession
import ai.ferni.nativeapp.domain.AndroidAuthSessionStore
import ai.ferni.nativeapp.domain.AndroidCallNotificationSpec
import ai.ferni.nativeapp.domain.AppFunctionIntentDispatcher
import ai.ferni.nativeapp.domain.AvatarExpression
import ai.ferni.nativeapp.domain.CallPhase
import ai.ferni.nativeapp.domain.CompanionController
import ai.ferni.nativeapp.domain.CompanionSurface
import ai.ferni.nativeapp.domain.DistilledContextEnvelope
import ai.ferni.nativeapp.domain.EchoDotsBestPersistence
import ai.ferni.nativeapp.domain.EmotionalHapticCue
import ai.ferni.nativeapp.domain.EncryptedAuthTokenVault
import ai.ferni.nativeapp.domain.FerniVoiceSession
import ai.ferni.nativeapp.domain.HapticCuePolicy
import ai.ferni.nativeapp.domain.InMemoryEchoDotsPersistence
import ai.ferni.nativeapp.domain.PlayAndRitualsStore
import ai.ferni.nativeapp.domain.PlayAndRitualsUiState
import ai.ferni.nativeapp.platform.AndroidCallAudioRouter
import ai.ferni.nativeapp.platform.AndroidSessionVaultFactory
import ai.ferni.nativeapp.platform.AndroidTrustCoordinator
import ai.ferni.nativeapp.platform.AppFunctionBridgeProvider
import ai.ferni.nativeapp.platform.FerniCallForegroundService
import ai.ferni.nativeapp.platform.FerniCallNotification
import ai.ferni.nativeapp.platform.FerniHaptics
import ai.ferni.nativeapp.platform.FerniQuickSettingsTileService
import ai.ferni.nativeapp.platform.HttpPlayRitualsClient
import ai.ferni.nativeapp.platform.HttpVoiceTokenClient
import ai.ferni.nativeapp.platform.InternalIntentAuth
import ai.ferni.nativeapp.platform.LiveKitVoiceRoomFactory
import ai.ferni.nativeapp.platform.SharedPrefsEchoDotsPersistence
import ai.ferni.nativeapp.ui.ComplianceSupportDialog
import ai.ferni.nativeapp.ui.FerniAvatar
import ai.ferni.nativeapp.ui.FerniTheme
import ai.ferni.nativeapp.ui.OurStoryScreen
import ai.ferni.nativeapp.ui.PendingActionApprovalCard
import ai.ferni.nativeapp.ui.TrustControlsCard
import ai.ferni.nativeapp.ui.YourWorldScreen
import android.Manifest
import android.animation.ValueAnimator
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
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
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
    var authSession by mutableStateOf<AndroidAuthSession?>(null)
        private set
    var authNotice by mutableStateOf<String?>(null)
        private set
    var playState by mutableStateOf(PlayAndRitualsUiState())
        private set
    var queuedPrivateNotes by mutableStateOf<List<DistilledContextEnvelope>>(emptyList())
        private set

    private var appContext: Context? = null
    private var voiceSession: FerniVoiceSession? = null
    private var callJob: Job? = null
    private var playRefreshJob: Job? = null
    private var ritualJob: Job? = null
    private var authVault: EncryptedAuthTokenVault? = null
    private var echoPersistence: EchoDotsBestPersistence = InMemoryEchoDotsPersistence()
    val trust: AndroidTrustCoordinator = AndroidTrustCoordinator(
        scope = viewModelScope,
        baseUrl = BuildConfig.FERNI_API_BASE_URL,
        currentUid = { authSession?.uid },
        hadCrisis = { controller.state.hadCrisis },
        bearerToken = { bearerTokenProvider() },
    )
    private val playStore = PlayAndRitualsStore(
        api = HttpPlayRitualsClient(BuildConfig.FERNI_API_BASE_URL),
        onStateChanged = { next -> playState = next; trust.syncWidgetSnapshot(next) },
    )
    private val authStore = AndroidAuthSessionStore(
        onResetPersonalData = { previousUid ->
            playStore.reset(); trust.onAccountReset(previousUid)
            if (!previousUid.isNullOrBlank()) echoPersistence.forget(previousUid)
            AppFunctionBridgeProvider.handler.clearOnSignOutOrCrisis(previousUid)
            queuedPrivateNotes = emptyList()
        },
    )

    /** Fed by `AndroidAuthSessionStore` (or overridden in tests / future Play Services sign-in). */
    var bearerTokenProvider: suspend () -> String? = { authStore.bearerToken() }

    fun attachAppContext(context: Context) {
        if (appContext != null) return
        val app = context.applicationContext
        appContext = app
        if (BuildConfig.COMPANION_SHELL_ENABLED) echoPersistence = SharedPrefsEchoDotsPersistence(app)
        if (BuildConfig.COMPANION_SHELL_ENABLED || BuildConfig.ANDROID_SUPERPOWERS_ENABLED) {
            authVault = AndroidSessionVaultFactory.create(app).also { vault ->
                if (authSession == null) vault.restoreToken()?.let { restored ->
                    if (authStore.signInWithToken(restored)) {
                        authSession = authStore.session
                        refreshPlayAndRituals()
                    } else vault.clear()
                }
            }
        }
        if (BuildConfig.ANDROID_SUPERPOWERS_ENABLED) {
            AppFunctionBridgeProvider.attachAppContext(context.applicationContext)
            refreshQueuedPrivateNotes()
        }
        trust.attachAppContext(app)
    }

    fun syncState() {
        uiState = controller.state
        if (uiState.hadCrisis) {
            playStore.reset()
            trust.onCrisis()
            AppFunctionBridgeProvider.handler.clearOnSignOutOrCrisis(authSession?.uid)
            queuedPrivateNotes = emptyList()
        }
        syncCallService(uiState)
    }

    fun queueAction(action: String) { pendingAction = action }
    fun clearAction() { pendingAction = null }
    fun showTalkNotice(message: String?) { talkNotice = message }

    fun refreshQueuedPrivateNotes() {
        queuedPrivateNotes = AppFunctionBridgeProvider.handler.queuedNotes(authSession?.uid, controller.state.hadCrisis)
    }

    fun drainQueuedPrivateNotes(): List<DistilledContextEnvelope> {
        val drained = AppFunctionBridgeProvider.handler.drainQueuedNotes(authSession?.uid, controller.state.hadCrisis)
        queuedPrivateNotes = emptyList()
        return drained
    }

    fun handleSignedAppFunction(functionWireId: String?, payloadText: String?, isAuthentic: Boolean) {
        AppFunctionIntentDispatcher.dispatchSignedShortcut(
            handler = AppFunctionBridgeProvider.handler,
            superpowersEnabled = BuildConfig.ANDROID_SUPERPOWERS_ENABLED,
            isAuthenticCaller = isAuthentic,
            hadCrisis = controller.state.hadCrisis,
            uid = authSession?.uid,
            functionWireId = functionWireId,
            payloadText = payloadText,
            onSelectSurface = { surface ->
                controller.selectSurface(surface)
                syncState()
            },
            onRequestQuickTalk = { queueAction(FerniQuickSettingsTileService.ACTION_QUICK_TALK) },
            onNotice = { notice -> talkNotice = notice },
        )
        refreshQueuedPrivateNotes()
    }

    private val appLinkHandler = ai.ferni.nativeapp.domain.AndroidAppLinkHandler()
    fun handleAppLink(rawUri: String?, openInBrowser: (String) -> Boolean) =
        appLinkHandler.handle(
            rawUri = rawUri,
            deferApprovalToNative = BuildConfig.ANDROID_SUPERPOWERS_ENABLED,
            hadCrisis = controller.state.hadCrisis,
            openInBrowser = openInBrowser,
        )

    fun handleApprovalDeepLink(action: String?, uriString: String?): Boolean {
        if (!trust.handleDeepLink(action, uriString)) return false
        controller.selectSurface(CompanionSurface.OUR_STORY)
        syncState()
        return true
    }

    fun echoDotsBestStreak(): Int = echoPersistence.bestStreak(authSession?.uid)
    fun recordEchoDotsBest(streak: Int) { echoPersistence.recordBest(authSession?.uid, streak) }

    fun signInWithToken(token: String) {
        val prevUid = authSession?.uid
        playRefreshJob?.cancel(); playRefreshJob = null
        ritualJob?.cancel(); ritualJob = null
        if (authStore.signInWithToken(token)) {
            val switched = prevUid != null && prevUid != authStore.session?.uid
            if (switched) endVoiceCall()
            authSession = authStore.session
            authVault?.saveToken(token)
            trust.onAccountSelected(authSession?.uid, lockIfChanged = switched)
            authNotice = null
            talkNotice = null
            refreshQueuedPrivateNotes()
            refreshPlayAndRituals()
        } else {
            authNotice = "Enter a valid Ferni session token to connect."
        }
    }

    fun signOut() {
        playRefreshJob?.cancel(); playRefreshJob = null
        ritualJob?.cancel(); ritualJob = null
        endVoiceCall()
        authVault?.clear()
        authStore.signOut()
        trust.onAccountSelected(null, lockIfChanged = true)
        authSession = null
        authNotice = null
    }

    fun refreshPlayAndRituals() {
        playRefreshJob?.cancel()
        playRefreshJob = viewModelScope.launch {
            playStore.refresh(bearerToken = bearerTokenProvider(), hadCrisis = controller.state.hadCrisis)
        }
    }

    fun completeRitual(ritualId: String, onSuccess: () -> Unit = {}) {
        ritualJob?.cancel()
        ritualJob = viewModelScope.launch {
            if (playStore.completeRitual(ritualId, bearerToken = bearerTokenProvider(), hadCrisis = controller.state.hadCrisis)) {
                onSuccess()
            }
        }
    }

    fun startVoiceCall(context: Context, personaId: String = "ferni") {
        attachAppContext(context)
        if (!LiveKitVoiceRoomFactory.IS_SUPPORTED || controller.state.phase.isActive) return
        val app = context.applicationContext
        hapticPolicy.resetCall()
        val session = voiceSession ?: FerniVoiceSession(
            controller = controller,
            tokenClient = HttpVoiceTokenClient(BuildConfig.FERNI_API_BASE_URL),
            roomFactory = { LiveKitVoiceRoomFactory.create(app) },
            audioRouter = AndroidCallAudioRouter(app),
            goodbyeScope = viewModelScope,
            onUpdate = { nextState, notice ->
                uiState = nextState
                if (nextState.hadCrisis) {
                    playStore.reset()
                    trust.onCrisis()
                    AppFunctionBridgeProvider.handler.clearOnSignOutOrCrisis(authSession?.uid)
                    queuedPrivateNotes = emptyList()
                }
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

    fun sendLiveVisionFrame(context: Context, uri: android.net.Uri) {
        if (!BuildConfig.LIVE_VISION_ENABLED || !BuildConfig.ANDROID_SUPERPOWERS_ENABLED) return
        val session = voiceSession ?: return
        val app = context.applicationContext
        viewModelScope.launch {
            val jpeg = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                ai.ferni.nativeapp.platform.EphemeralVisionEncoder.encodeFromUri(app, uri)
            } ?: return@launch
            session.sendLiveVisionFrame(
                bytes = jpeg,
                source = ai.ferni.nativeapp.domain.LiveVisionSource.PHOTO,
                enabled = BuildConfig.LIVE_VISION_ENABLED,
            )
        }
    }

    fun endVoiceCall() {
        callJob?.cancel(); callJob = null
        val session = voiceSession ?: run { controller.endCall(); talkNotice = null; syncState(); return }
        viewModelScope.launch { session.end(notice = null) }
    }

    private var headTracker: ai.ferni.nativeapp.platform.AndroidHeadTrackerBridge? = null

    private fun syncCallService(state: ai.ferni.nativeapp.domain.CompanionUiState) {
        val ctx = appContext ?: return
        val spec = AndroidCallNotificationSpec.build(BuildConfig.ANDROID_SUPERPOWERS_ENABLED, state.phase, "Ferni", state.isMuted)
        if (BuildConfig.ANDROID_SUPERPOWERS_ENABLED) FerniCallForegroundService.sync(ctx, spec) else FerniCallNotification.cancel(ctx)
        val allowSpatial = BuildConfig.SPATIAL_POSE_ENABLED &&
            BuildConfig.ANDROID_SUPERPOWERS_ENABLED &&
            state.phase == CallPhase.LIVE &&
            !state.hadCrisis
        if (allowSpatial) {
            val tracker = headTracker ?: ai.ferni.nativeapp.platform.AndroidHeadTrackerBridge(ctx).also { headTracker = it }
            tracker.start(enabled = true) { yawRad ->
                val session = voiceSession ?: return@start
                viewModelScope.launch { session.sendHeadYawRad(yawRad, enabled = BuildConfig.SPATIAL_POSE_ENABLED) }
            }
        } else {
            headTracker?.stop()
        }
    }

    override fun onCleared() {
        headTracker?.stop(); headTracker = null
        playRefreshJob?.cancel(); playRefreshJob = null
        ritualJob?.cancel(); ritualJob = null
        callJob?.cancel(); callJob = null
        trust.clearAll()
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
        if (savedInstanceState == null) captureIncomingIntent(intent)
        setContent {
            FerniTheme {
                FerniCompanionRoot(
                    viewModel = viewModel,
                    shellEnabled = BuildConfig.COMPANION_SHELL_ENABLED,
                    superpowersEnabled = BuildConfig.ANDROID_SUPERPOWERS_ENABLED,
                    liveVisionEnabled = BuildConfig.LIVE_VISION_ENABLED,
                )
            }
        }
    }

    override fun onResume() { super.onResume(); viewModel.trust.onForegrounded() }
    override fun onStop() { super.onStop(); viewModel.trust.onBackgrounded() }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        captureIncomingIntent(intent)
    }

    private fun captureIncomingIntent(incoming: Intent?) {
        if (BuildConfig.ANDROID_SUPERPOWERS_ENABLED &&
            viewModel.handleApprovalDeepLink(incoming?.action, incoming?.dataString)
        ) {
            setIntent(Intent(this, MainActivity::class.java))
            return
        }
        if (incoming?.action == Intent.ACTION_VIEW && incoming.dataString != null) {
            val handled = viewModel.handleAppLink(incoming.dataString) { url ->
                ai.ferni.nativeapp.platform.ExternalBrowserLauncher.openExcludingSelf(this, url)
            }
            if (handled != null) {
                setIntent(Intent(this, MainActivity::class.java))
                return
            }
        }
        captureAuthenticIntent(incoming)
    }

    /** Routes flag-gated `/p/:id` approval deep links and internal intents signed with our per-process nonce, then clears the Activity intent. */
    private fun captureAuthenticIntent(incoming: Intent?) {
        if (!BuildConfig.ANDROID_SUPERPOWERS_ENABLED) return
        if (viewModel.handleApprovalDeepLink(incoming?.action, incoming?.dataString)) {
            setIntent(Intent(this, MainActivity::class.java))
            return
        }
        if (!InternalIntentAuth.isAuthentic(incoming)) return
        val appFunctionId = incoming?.getStringExtra(AppFunctionIntentDispatcher.EXTRA_FUNCTION_ID)
        when {
            !appFunctionId.isNullOrBlank() ->
                viewModel.handleSignedAppFunction(
                    functionWireId = appFunctionId,
                    payloadText = incoming.getStringExtra(AppFunctionIntentDispatcher.EXTRA_PAYLOAD_TEXT),
                    isAuthentic = true,
                )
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
    liveVisionEnabled: Boolean = false,
) {
    val context = LocalContext.current
    val uiState = viewModel.uiState
    val incomingAction = viewModel.pendingAction
    val reduceMotion = !ValueAnimator.areAnimatorsEnabled()
    var showCompliance by remember { mutableStateOf(false) }

    val callPermissionsLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions(),
    ) { results ->
        val micGranted = results[Manifest.permission.RECORD_AUDIO] == true ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        if (micGranted) {
            viewModel.startVoiceCall(context.applicationContext)
        } else {
            viewModel.showTalkNotice("Microphone permission is needed to talk with Ferni.")
        }
    }

    val visionPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia(),
    ) { uri ->
        if (uri != null && liveVisionEnabled && superpowersEnabled && !viewModel.controller.state.hadCrisis) {
            viewModel.sendLiveVisionFrame(context, uri)
        }
    }

    fun requestTalk() {
        if (!superpowersEnabled || viewModel.controller.state.phase.isActive) return
        viewModel.controller.selectSurface(CompanionSurface.THE_ROOM)
        FerniHaptics.play(context, EmotionalHapticCue.SOFT_TAP, viewModel.hapticPolicy, true, viewModel.controller.state.hadCrisis, reduceMotion)
        val hasMic = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        val missing = buildList {
            if (!hasMic) add(Manifest.permission.RECORD_AUDIO)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) {
                add(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
        if (missing.isEmpty()) {
            viewModel.startVoiceCall(context.applicationContext)
        } else {
            callPermissionsLauncher.launch(missing.toTypedArray())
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

    if (showCompliance) {
        ComplianceSupportDialog(context = context, onDismiss = { showCompliance = false })
    }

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
            CompanionSurface.YOUR_WORLD -> YourWorldScreen(
                playState = viewModel.playState,
                hadCrisis = uiState.hadCrisis,
                reduceMotion = reduceMotion,
                uid = viewModel.authSession?.uid,
                initialEchoBest = viewModel.echoDotsBestStreak(),
                onEchoBestChanged = { viewModel.recordEchoDotsBest(it) },
                onSoftHaptic = {
                    FerniHaptics.play(context, EmotionalHapticCue.SOFT_TAP, viewModel.hapticPolicy, superpowersEnabled, uiState.hadCrisis, reduceMotion)
                },
                onCompleteRitual = { ritualId ->
                    viewModel.completeRitual(ritualId) {
                        FerniHaptics.play(context, EmotionalHapticCue.WARM_ACK, viewModel.hapticPolicy, superpowersEnabled, viewModel.controller.state.hadCrisis, reduceMotion)
                    }
                },
                bearerTokenProvider = viewModel.bearerTokenProvider,
                onStartVoiceRehearsal = { requestTalk() },
                modifier = mod,
            )
            CompanionSurface.THE_ROOM -> TheRoomScreen(
                phase = uiState.phase,
                expression = uiState.expression,
                isMuted = uiState.isMuted,
                hadCrisis = uiState.hadCrisis,
                superpowersEnabled = superpowersEnabled,
                liveVisionEnabled = liveVisionEnabled,
                reduceMotion = reduceMotion,
                talkNotice = viewModel.talkNotice,
                onTapAvatar = {
                    FerniHaptics.play(context, EmotionalHapticCue.SOFT_TAP, viewModel.hapticPolicy, superpowersEnabled, uiState.hadCrisis, reduceMotion)
                },
                onStartTalk = { requestTalk() },
                onToggleMute = { viewModel.toggleVoiceMute() },
                onShowVision = {
                    visionPickerLauncher.launch(
                        androidx.activity.result.PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                    )
                },
                onEndCall = { viewModel.endVoiceCall() },
                onOpenCompliance = { showCompliance = true },
                approvalContent = {
                    if (!shellEnabled) {
                        PendingActionApprovalCard(
                            superpowersEnabled,
                            uiState.hadCrisis,
                            viewModel.trust.approvalState,
                            { viewModel.trust.decidePendingAction(context, it) },
                            { viewModel.trust.dismissPendingAction() },
                        )
                    }
                },
                modifier = mod,
            )
            CompanionSurface.OUR_STORY -> OurStoryScreen(
                session = viewModel.authSession,
                playState = viewModel.playState,
                hadCrisis = uiState.hadCrisis,
                authNotice = viewModel.authNotice,
                onSignInWithToken = { viewModel.signInWithToken(it) },
                onSignOut = { viewModel.signOut() },
                onRefresh = { viewModel.refreshPlayAndRituals(); viewModel.refreshQueuedPrivateNotes() },
                queuedPrivateNotes = if (superpowersEnabled) viewModel.queuedPrivateNotes else emptyList(),
                onDrainQueuedPrivateNotes = { viewModel.drainQueuedPrivateNotes() },
                memoryLocked = superpowersEnabled && viewModel.trust.memoryLockEnabled && !viewModel.trust.memoryUnlocked,
                onUnlockMemory = { viewModel.trust.unlockMemory(context) },
                trustContent = {
                    PendingActionApprovalCard(superpowersEnabled, uiState.hadCrisis, viewModel.trust.approvalState, { viewModel.trust.decidePendingAction(context, it) }, { viewModel.trust.dismissPendingAction() })
                    TrustControlsCard(superpowersEnabled, uiState.hadCrisis, viewModel.authSession != null, viewModel.trust.memoryLockEnabled, viewModel.trust.healthOptIn, viewModel.trust.healthNotice, { viewModel.trust.toggleMemoryLock(context, it) }, { viewModel.trust.toggleHealthOptIn(it) }, { viewModel.trust.purgeHealthData() })
                },
                modifier = mod,
            )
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
    liveVisionEnabled: Boolean,
    reduceMotion: Boolean,
    talkNotice: String?,
    onTapAvatar: () -> Unit,
    onStartTalk: () -> Unit,
    onToggleMute: () -> Unit,
    onShowVision: () -> Unit,
    onEndCall: () -> Unit,
    onOpenCompliance: () -> Unit,
    approvalContent: @Composable () -> Unit = {},
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        approvalContent()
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
                    if (liveVisionEnabled && superpowersEnabled && !hadCrisis) {
                        OutlinedButton(onClick = onShowVision, shape = CircleShape, modifier = Modifier.height(52.dp)) {
                            Text("Show")
                        }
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
            Spacer(Modifier.height(8.dp))
            TextButton(onClick = onOpenCompliance) { Text("Privacy & 988 support") }
        }
    }
}
