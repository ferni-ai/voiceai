package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.BuildConfig
import ai.ferni.nativeapp.MainActivity
import ai.ferni.nativeapp.domain.AndroidAuthSessionStore
import ai.ferni.nativeapp.domain.AndroidLiveUpdateSpec
import ai.ferni.nativeapp.domain.ApprovalDecision
import ai.ferni.nativeapp.domain.ApprovalDecisionResult
import ai.ferni.nativeapp.domain.ApprovalLoadResult
import ai.ferni.nativeapp.domain.DailyRhythmWidgetPersistence
import ai.ferni.nativeapp.domain.DailyRhythmWidgetSnapshot
import ai.ferni.nativeapp.domain.HealthConnectConsentStore
import ai.ferni.nativeapp.domain.HealthPurgeClient
import ai.ferni.nativeapp.domain.InMemoryDailyRhythmPersistence
import ai.ferni.nativeapp.domain.InMemoryMemoryLockPersistence
import ai.ferni.nativeapp.domain.LiveUpdateStage
import ai.ferni.nativeapp.domain.MemoryLockPersistence
import ai.ferni.nativeapp.domain.PendingActionApprovalClient
import ai.ferni.nativeapp.domain.PendingActionApprovalStore
import ai.ferni.nativeapp.domain.PendingActionDeepLink
import ai.ferni.nativeapp.domain.PendingActionUiState
import ai.ferni.nativeapp.domain.PlayAndRitualsUiState
import ai.ferni.nativeapp.domain.VoiceJsonCodec
import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import androidx.annotation.RequiresApi
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import kotlin.coroutines.resume

/** HTTPS client for `/api/pending-actions/:id`, `/decision`, and `DELETE /api/ambient-mode/sensors/w7-health`. */
class HttpPendingActionClient(private val baseUrl: String) : PendingActionApprovalClient, HealthPurgeClient {
    override suspend fun fetchAction(actionId: String, bearerToken: String): ApprovalLoadResult {
        val cleanId = actionId.trim()
        if (!PendingActionApprovalStore.isValidActionId(cleanId)) return ApprovalLoadResult.NotFound
        val (status, body) = request("GET", "/api/pending-actions/$cleanId", bearerToken) ?: return ApprovalLoadResult.Failed
        return when (status) {
            in 200..299 -> PendingActionApprovalStore.parsePendingAction(body)?.let { ApprovalLoadResult.Ready(it) } ?: ApprovalLoadResult.Failed
            401 -> ApprovalLoadResult.NeedsSignIn
            404 -> ApprovalLoadResult.NotFound
            else -> ApprovalLoadResult.Failed
        }
    }

    override suspend fun submitDecision(actionId: String, decision: ApprovalDecision, actionHash: String, bearerToken: String): ApprovalDecisionResult {
        val cleanId = actionId.trim(); val cleanHash = actionHash.trim()
        if (!PendingActionApprovalStore.isValidActionId(cleanId) || !PendingActionApprovalStore.isValidActionHash(cleanHash)) {
            return ApprovalDecisionResult.NotFound
        }
        val payload = """{"decision":"${decision.wireValue}","actionHash":"$cleanHash"}"""
        val (status, body) = request("POST", "/api/pending-actions/$cleanId/decision", bearerToken, payload) ?: return ApprovalDecisionResult.Failed
        val code = (VoiceJsonCodec.parseTopLevelObject(body)["code"] as? String)?.trim()
        return when (status) {
            in 200..299 -> if (decision == ApprovalDecision.APPROVE) ApprovalDecisionResult.Approved else ApprovalDecisionResult.Declined
            401 -> ApprovalDecisionResult.NeedsFreshSignIn
            403 -> if (code == "PASSKEY_REQUIRED" || code == "PASSKEY_FAILED") ApprovalDecisionResult.PasskeyRequired else ApprovalDecisionResult.Failed
            404 -> ApprovalDecisionResult.NotFound
            409 -> if (code == "ACTION_CHANGED") ApprovalDecisionResult.ActionChanged else ApprovalDecisionResult.AlreadyDecided
            410 -> ApprovalDecisionResult.Expired
            else -> ApprovalDecisionResult.Failed
        }
    }

    override suspend fun purgeHealthSummaries(bearerToken: String): Boolean =
        request("DELETE", "/api/ambient-mode/sensors/w7-health", bearerToken)?.first in 200..299

    private suspend fun request(method: String, path: String, bearerToken: String, jsonBody: String? = null): Pair<Int, String>? =
        withContext(Dispatchers.IO) {
            val cleanToken = bearerToken.trim()
            val target = runCatching { URL("${baseUrl.trimEnd('/')}$path") }.getOrNull()
            if (target == null || target.protocol != "https" || target.host.isNullOrBlank() || !AndroidAuthSessionStore.isValidBearerToken(cleanToken)) {
                return@withContext null
            }
            val conn = (target.openConnection() as HttpURLConnection).apply {
                requestMethod = method; connectTimeout = TIMEOUT_MS; readTimeout = TIMEOUT_MS; instanceFollowRedirects = false
                setRequestProperty("Accept", "application/json"); setRequestProperty("Authorization", "Bearer $cleanToken")
                if (jsonBody != null) { doOutput = true; setRequestProperty("Content-Type", "application/json; charset=utf-8") }
            }
            val cancelHandle = coroutineContext[Job]?.invokeOnCompletion { if (it != null) runCatching { conn.disconnect() } }
            try {
                if (jsonBody != null) conn.outputStream.use { it.write(jsonBody.toByteArray(StandardCharsets.UTF_8)) }
                val status = conn.responseCode
                val stream = if (status in 200..299) conn.inputStream else conn.errorStream
                val out = ByteArrayOutputStream(); val buf = ByteArray(4096); var total = 0
                stream?.use { s ->
                    while (true) {
                        val n = s.read(buf); if (n <= 0) break; total += n
                        if (total > MAX_RESPONSE_BYTES) return@withContext status to ""
                        out.write(buf, 0, n)
                    }
                }
                status to out.toString(StandardCharsets.UTF_8.name())
            } finally { cancelHandle?.dispose(); conn.disconnect() }
        }

    companion object { private const val TIMEOUT_MS = 10_000; private const val MAX_RESPONSE_BYTES = 256 * 1024 }
}

/** Platform BiometricPrompt gate (safe across API 28, 29, and 30+, no extra dependencies). */
object AndroidBiometricGate {
    suspend fun verifyOwner(context: Context, title: String, subtitle: String): Boolean = suspendCancellableCoroutine { cont ->
        val executor = ContextCompat.getMainExecutor(context)
        val signal = CancellationSignal()
        cont.invokeOnCancellation { signal.cancel() }
        val callback = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) { if (cont.isActive) cont.resume(true) }
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence?) { if (cont.isActive) cont.resume(false) }
        }
        runCatching {
            val builder = BiometricPrompt.Builder(context).setTitle(title).setSubtitle(subtitle)
            when {
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ->
                    builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL)
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q -> {
                    @Suppress("DEPRECATION")
                    builder.setDeviceCredentialAllowed(true)
                }
                else -> builder.setNegativeButton("Cancel", executor) { _, _ -> if (cont.isActive) cont.resume(false) }
            }
            builder.build().authenticate(signal, executor, callback)
        }.onFailure { if (cont.isActive) cont.resume(false) }
    }
}

/** Android 16 (API 36) `Notification.ProgressStyle` Live Updates with API 28-35 graceful fallback. */
object FerniLiveUpdateNotification {
    const val CHANNEL_ID = "ferni_live_updates"
    const val NOTIFICATION_ID = 4102

    fun sync(context: Context, spec: AndroidLiveUpdateSpec?) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (spec == null) { manager.cancel(NOTIFICATION_ID); return }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        if (manager.getNotificationChannel(CHANNEL_ID) == null) {
            manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, "Ferni Live Updates", NotificationManager.IMPORTANCE_DEFAULT))
        }
        val launch = PendingIntent.getActivity(
            context, NOTIFICATION_ID,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val builder = Notification.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_popup_sync)
            .setContentTitle(spec.title).setContentText(spec.detail)
            .setContentIntent(launch).setOnlyAlertOnce(true)
            .setOngoing(spec.progress < spec.maxProgress)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
        if (Build.VERSION.SDK_INT >= 36) applyProgressStyleApi36(builder, spec) else builder.setProgress(spec.maxProgress, spec.progress, false)
        try { manager.notify(NOTIFICATION_ID, builder.build()) } catch (_: SecurityException) { } catch (_: IllegalArgumentException) { }
    }

    @RequiresApi(36)
    private fun applyProgressStyleApi36(builder: Notification.Builder, spec: AndroidLiveUpdateSpec) {
        val style = Notification.ProgressStyle().setProgress(spec.progress)
            .addProgressSegment(Notification.ProgressStyle.Segment(25).setColor(Color.rgb(61, 90, 69)))
            .addProgressSegment(Notification.ProgressStyle.Segment(25).setColor(Color.rgb(74, 103, 65)))
            .addProgressSegment(Notification.ProgressStyle.Segment(25).setColor(Color.rgb(142, 174, 122)))
            .addProgressSegment(Notification.ProgressStyle.Segment(25).setColor(Color.rgb(212, 163, 115)))
        builder.setStyle(style).setShortCriticalText(spec.shortCriticalText)
    }
}

/** SharedPreferences persistence for the non-PII Home Screen Daily Rhythm widget. */
class SharedPrefsDailyRhythmPersistence(context: Context) : DailyRhythmWidgetPersistence {
    private val app = context.applicationContext
    private val prefs = app.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    override fun load(todayIso: String): DailyRhythmWidgetSnapshot {
        val storedDay = prefs.getString(KEY_DAY, null) ?: return DailyRhythmWidgetSnapshot.empty(todayIso)
        return DailyRhythmWidgetSnapshot(prefs.getInt(KEY_COMPLETED, 0), prefs.getInt(KEY_TOTAL, 4), prefs.getInt(KEY_BEST, 0), storedDay)
    }

    override fun save(snapshot: DailyRhythmWidgetSnapshot, isCrisis: Boolean) {
        if (isCrisis) { clear(); return }
        prefs.edit().putInt(KEY_COMPLETED, snapshot.safeCompleted).putInt(KEY_TOTAL, snapshot.safeTotal)
            .putInt(KEY_BEST, snapshot.safeBestStreak).putString(KEY_DAY, snapshot.dayIso).apply()
        notifyWidgets()
    }

    override fun clear() {
        prefs.edit().remove(KEY_COMPLETED).remove(KEY_TOTAL).remove(KEY_BEST).remove(KEY_DAY).apply()
        notifyWidgets()
    }

    private fun notifyWidgets() {
        val manager = AppWidgetManager.getInstance(app) ?: return
        val provider = ComponentName(app.packageName, WIDGET_PROVIDER_CLASS)
        val ids = runCatching { manager.getAppWidgetIds(provider) }.getOrNull() ?: return
        if (ids.isEmpty()) return
        app.sendBroadcast(Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE).apply {
            component = provider; putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
        })
    }

    companion object {
        private const val PREFS_NAME = "ferni_daily_rhythm_widget"
        private const val KEY_COMPLETED = "completed_today"; private const val KEY_TOTAL = "total_rituals"
        private const val KEY_BEST = "best_streak"; private const val KEY_DAY = "day_iso"
        private const val WIDGET_PROVIDER_CLASS = "ai.ferni.nativeapp.platform.FerniDailyRhythmWidgetProvider"
    }
}

/** Per-account SharedPreferences persistence for Memory Lock (boolean flag only, cleared on sign-out/forget). */
class SharedPrefsMemoryLockPersistence(context: Context) : MemoryLockPersistence {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    override fun isEnabled(uid: String?): Boolean {
        val clean = uid?.trim()?.takeIf { it.isNotEmpty() } ?: return false
        return prefs.getBoolean(KEY_PREFIX + clean, false)
    }

    override fun setEnabled(uid: String?, enabled: Boolean) {
        val clean = uid?.trim()?.takeIf { it.isNotEmpty() } ?: return
        prefs.edit().apply {
            if (enabled) putBoolean(KEY_PREFIX + clean, true) else remove(KEY_PREFIX + clean)
        }.apply()
    }

    override fun forget(uid: String) {
        val clean = uid.trim()
        if (clean.isNotEmpty()) prefs.edit().remove(KEY_PREFIX + clean).apply()
    }

    companion object {
        private const val PREFS_NAME = "ferni_trust_prefs"
        private const val KEY_PREFIX = "memory_lock_"
    }
}

/** Coordinates Wave 6B trust features (approvals, biometric Memory Lock, Health Connect preview, Live Updates, widget) so `MainActivity.kt` stays slim. */
class AndroidTrustCoordinator(
    private val scope: CoroutineScope,
    private val baseUrl: String,
    private val currentUid: () -> String?,
    private val hadCrisis: () -> Boolean,
    private val bearerToken: suspend () -> String?,
    private val superpowersEnabled: () -> Boolean = { BuildConfig.ANDROID_SUPERPOWERS_ENABLED },
    private val approvalClient: PendingActionApprovalClient = HttpPendingActionClient(baseUrl),
    private val healthPurgeClient: HealthPurgeClient = (approvalClient as? HealthPurgeClient) ?: HttpPendingActionClient(baseUrl),
    private val clockMs: () -> Long = { System.nanoTime() / 1_000_000L },
    private val memoryLockPersistenceFactory: (Context) -> MemoryLockPersistence = { SharedPrefsMemoryLockPersistence(it) },
    initialMemoryLockPersistence: MemoryLockPersistence = InMemoryMemoryLockPersistence(),
    private val liveUpdateSink: (AndroidLiveUpdateSpec?) -> Unit = {},
    private val ownerVerifier: suspend (Context, String, String) -> Boolean = { ctx, title, subtitle ->
        AndroidBiometricGate.verifyOwner(ctx, title, subtitle)
    },
) {
    private var memoryLockPersistence: MemoryLockPersistence = initialMemoryLockPersistence
    var memoryLockEnabled by mutableStateOf(superpowersEnabled() && memoryLockPersistence.isEnabled(currentUid())); private set
    var memoryUnlocked by mutableStateOf(!memoryLockEnabled); private set
    var healthOptIn by mutableStateOf(false); private set
    var healthNotice by mutableStateOf<String?>(null); private set
    var approvalState by mutableStateOf(PendingActionUiState()); private set

    private var appContext: Context? = null
    private var memoryJob: Job? = null; private var healthJob: Job? = null; private var approvalJob: Job? = null
    private var widgetPersistence: DailyRhythmWidgetPersistence = InMemoryDailyRhythmPersistence()
    private val healthStore = HealthConnectConsentStore(healthPurgeClient) { healthOptIn = it }
    private val approvalStore = PendingActionApprovalStore(approvalClient, ownerCheck = { false }, clockMs = clockMs) { next ->
        approvalState = next
        syncLiveUpdate(
            when {
                next.isLoading -> LiveUpdateStage.CHECKING
                next.item != null && !next.isTerminal -> LiveUpdateStage.READY_FOR_APPROVAL
                else -> null
            }
        )
    }

    fun attachAppContext(context: Context) {
        if (appContext != null) return
        appContext = context.applicationContext
        if (superpowersEnabled()) {
            widgetPersistence = SharedPrefsDailyRhythmPersistence(context.applicationContext)
            memoryLockPersistence = memoryLockPersistenceFactory(context.applicationContext)
            restoreMemoryLockForAccount(currentUid())
        }
    }

    fun onBackgrounded() { memoryJob?.cancel(); memoryJob = null; if (memoryLockEnabled) memoryUnlocked = false }
    fun onForegrounded() { approvalStore.restartArmingTimer() }
    fun onAccountReset(previousUid: String?) {
        cancelJobs(); approvalStore.reset(); widgetPersistence.clear()
        syncLiveUpdate(null)
        if (!previousUid.isNullOrBlank()) {
            healthStore.forget(previousUid)
            memoryLockPersistence.forget(previousUid)
        }
        memoryLockEnabled = false; memoryUnlocked = true
    }
    fun onAccountSelected(uid: String?, lockIfChanged: Boolean) {
        healthStore.useAccount(uid); healthNotice = null
        val enabled = if (superpowersEnabled()) memoryLockPersistence.isEnabled(uid) else false
        memoryLockEnabled = enabled
        memoryUnlocked = if (enabled) false else !lockIfChanged || !enabled
    }
    fun onCrisis() {
        cancelJobs(); approvalStore.reset(); healthStore.suppressForCrisis(); widgetPersistence.clear()
        syncLiveUpdate(null)
    }
    fun clearAll() { cancelJobs(); syncLiveUpdate(null) }

    fun toggleMemoryLock(context: Context, enabled: Boolean) = toggleMemoryLockWithVerifier(enabled) { title, subtitle ->
        ownerVerifier(context, title, subtitle)
    }

    internal fun toggleMemoryLockWithVerifier(enabled: Boolean, verify: suspend (String, String) -> Boolean) {
        if (!superpowersEnabled() || hadCrisis()) return
        val uid = currentUid()?.trim()?.takeIf { it.isNotEmpty() } ?: return
        memoryJob?.cancel(); memoryJob = null
        if (enabled) {
            memoryLockPersistence.setEnabled(uid, true)
            memoryLockEnabled = true; memoryUnlocked = false
            return
        }
        if (!memoryLockEnabled) return
        memoryJob = scope.launch {
            if (verify("Disable Memory Lock", "Verify it's you to turn off Memory Lock.") &&
                currentUid() == uid && !hadCrisis()
            ) {
                memoryLockPersistence.setEnabled(uid, false)
                memoryLockEnabled = false; memoryUnlocked = true
            }
        }
    }

    fun unlockMemory(context: Context) = unlockMemoryWithVerifier { title, subtitle ->
        ownerVerifier(context, title, subtitle)
    }

    internal fun unlockMemoryWithVerifier(verify: suspend (String, String) -> Boolean) {
        if (!superpowersEnabled() || !memoryLockEnabled || hadCrisis()) return
        memoryJob?.cancel(); val uid = currentUid()
        memoryJob = scope.launch {
            if (verify("Unlock Ferni memories", "Verify it's you to view keepsakes.") &&
                memoryLockEnabled && currentUid() == uid && !hadCrisis()
            ) memoryUnlocked = true
        }
    }

    fun toggleHealthOptIn(enabled: Boolean) {
        healthStore.setOptIn(enabled, superpowersEnabled(), hadCrisis())
        healthNotice = healthStore.statusNotice
    }

    fun purgeHealthData() {
        if (!superpowersEnabled()) return
        healthJob?.cancel(); val uid = currentUid()
        healthJob = scope.launch {
            healthStore.disconnectAndPurge(bearerToken())
            if (currentUid() == uid) healthNotice = healthStore.statusNotice
        }
    }

    /** Routes a flag-gated `/p/:id` deep link into `loadPendingAction`; returns true when handled. */
    fun handleDeepLink(action: String?, uriString: String?): Boolean {
        if (!superpowersEnabled() || hadCrisis()) return false
        val actionId = PendingActionDeepLink.extractActionId(action, uriString, baseUrl) ?: return false
        loadPendingAction(actionId)
        return true
    }

    fun loadPendingAction(actionId: String) {
        if (!superpowersEnabled() || hadCrisis()) return
        if (!PendingActionApprovalStore.isValidActionId(actionId)) return
        approvalJob?.cancel()
        syncLiveUpdate(LiveUpdateStage.DRAFTING)
        approvalJob = scope.launch { approvalStore.load(actionId, bearerToken(), hadCrisis()) }
    }

    fun decidePendingAction(context: Context, decision: ApprovalDecision) = decidePendingActionWithVerifier(decision) { title ->
        ownerVerifier(context, "Approve Ferni action", title)
    }

    internal fun decidePendingActionWithVerifier(decision: ApprovalDecision, verify: suspend (String) -> Boolean) {
        if (!superpowersEnabled() || hadCrisis()) return
        val title = approvalStore.state.item?.title ?: return
        approvalJob?.cancel()
        approvalJob = scope.launch {
            val res = approvalStore.decide(decision, bearerToken(), hadCrisis()) { verify(title) }
            if (res == ApprovalDecisionResult.Approved || res == ApprovalDecisionResult.Declined) syncLiveUpdate(LiveUpdateStage.DONE)
        }
    }

    fun dismissPendingAction() { approvalJob?.cancel(); approvalJob = null; approvalStore.reset(); syncLiveUpdate(null) }

    fun syncWidgetSnapshot(playState: PlayAndRitualsUiState) {
        if (!superpowersEnabled() || currentUid() == null || hadCrisis()) { widgetPersistence.clear(); return }
        val done = playState.rituals.count { it.completedToday }
        val best = maxOf(playState.longestStreak, playState.rituals.maxOfOrNull { it.currentStreak } ?: 0)
        widgetPersistence.save(DailyRhythmWidgetSnapshot(done, playState.rituals.size, best, DailyRhythmWidgetSnapshot.utcTodayIso()), false)
    }

    private fun restoreMemoryLockForAccount(uid: String?) {
        val enabled = if (superpowersEnabled()) memoryLockPersistence.isEnabled(uid) else false
        memoryLockEnabled = enabled
        memoryUnlocked = !enabled
    }

    private fun syncLiveUpdate(stage: LiveUpdateStage?) {
        val spec = AndroidLiveUpdateSpec.build(superpowersEnabled(), hadCrisis(), stage)
        liveUpdateSink(spec)
        appContext?.let { FerniLiveUpdateNotification.sync(it, spec) }
    }

    private fun cancelJobs() { memoryJob?.cancel(); memoryJob = null; healthJob?.cancel(); healthJob = null; approvalJob?.cancel(); approvalJob = null }
}
