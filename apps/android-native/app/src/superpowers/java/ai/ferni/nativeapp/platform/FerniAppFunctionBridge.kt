package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.BuildConfig
import ai.ferni.nativeapp.domain.AppFunctionIntentDispatcher
import ai.ferni.nativeapp.domain.AppFunctionOutcome
import ai.ferni.nativeapp.domain.AppFunctionShortcutHandler
import ai.ferni.nativeapp.domain.CoarseValence
import ai.ferni.nativeapp.domain.DistilledContextEnvelope
import ai.ferni.nativeapp.domain.DistilledNoteKind
import ai.ferni.nativeapp.domain.FerniAppFunction
import ai.ferni.nativeapp.domain.FerniAppFunctionRouter
import ai.ferni.nativeapp.domain.OfflineMemoTriagePersistence
import ai.ferni.nativeapp.domain.OfflineMemoTriageQueue
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject

/** Per-account SharedPreferences persistence for locally-distilled private notes (cleared on drain, sign-out, or crisis). */
class SharedPrefsOfflineMemoTriagePersistence(context: Context) : OfflineMemoTriagePersistence {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    override fun load(uid: String): List<DistilledContextEnvelope> {
        val raw = prefs.getString(KEY_PREFIX + uid, null) ?: return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            buildList(arr.length()) {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val id = obj.optString("id").trim()
                    val kind = runCatching { DistilledNoteKind.valueOf(obj.optString("kind")) }.getOrNull() ?: continue
                    val valence = runCatching { CoarseValence.valueOf(obj.optString("valence")) }.getOrNull() ?: CoarseValence.STEADY
                    val snippet = obj.optString("redactedSnippet")
                    val createdAtMs = obj.optLong("createdAtMs", 0L)
                    if (id.isEmpty() || snippet.isEmpty()) continue
                    val tagsArr = obj.optJSONArray("topicTags")
                    val tags = buildList {
                        if (tagsArr != null) {
                            for (j in 0 until tagsArr.length()) {
                                val t = tagsArr.optString(j).trim()
                                if (t.isNotEmpty()) add(t)
                            }
                        }
                    }
                    add(DistilledContextEnvelope(id, kind, valence, tags, snippet, createdAtMs))
                }
            }
        }.getOrDefault(emptyList())
    }

    override fun save(uid: String, items: List<DistilledContextEnvelope>) {
        if (items.isEmpty()) {
            forget(uid)
            return
        }
        val arr = JSONArray()
        for (item in items) {
            val obj = JSONObject()
                .put("id", item.id)
                .put("kind", item.kind.name)
                .put("valence", item.valence.name)
                .put("redactedSnippet", item.redactedSnippet)
                .put("createdAtMs", item.createdAtMs)
                .put("topicTags", JSONArray(item.topicTags))
            arr.put(obj)
        }
        prefs.edit().putString(KEY_PREFIX + uid, arr.toString()).apply()
    }

    override fun forget(uid: String) {
        if (uid.isNotBlank()) prefs.edit().remove(KEY_PREFIX + uid).apply()
    }

    companion object {
        private const val PREFS_NAME = "ferni_offline_triage"
        private const val KEY_PREFIX = "queue_"
    }
}

/** Superpowers provider exposing [FerniAppFunctionBridge] through the main-set [AppFunctionShortcutHandler] seam. */
object AppFunctionBridgeProvider {
    fun attachAppContext(context: Context) {
        FerniAppFunctionBridge.attachAppContext(context)
    }

    val handler: AppFunctionShortcutHandler = FerniAppFunctionBridge
}

/**
 * Superpowers-only bridge for Android AppFunctions / signed system shortcut intents (`#5382`).
 * Compiled exclusively when `-PferniAndroidSuperpowers=true` (zero footprint in default builds).
 */
object FerniAppFunctionBridge : AppFunctionShortcutHandler {
    const val EXTRA_FUNCTION_ID = AppFunctionIntentDispatcher.EXTRA_FUNCTION_ID
    const val EXTRA_PAYLOAD_TEXT = AppFunctionIntentDispatcher.EXTRA_PAYLOAD_TEXT

    override val isSupported: Boolean = true

    private val queue = OfflineMemoTriageQueue()
    private val router = FerniAppFunctionRouter(queue)

    fun attachAppContext(context: Context) {
        if (BuildConfig.ANDROID_SUPERPOWERS_ENABLED) {
            queue.attachPersistence(SharedPrefsOfflineMemoTriagePersistence(context.applicationContext))
        }
    }

    fun handleSignedIntent(intent: Intent?, hadCrisis: Boolean, uid: String?): AppFunctionOutcome =
        handleSignedShortcut(
            functionWireId = intent?.getStringExtra(EXTRA_FUNCTION_ID),
            payloadText = intent?.getStringExtra(EXTRA_PAYLOAD_TEXT),
            isAuthenticCaller = InternalIntentAuth.isAuthentic(intent),
            hadCrisis = hadCrisis,
            uid = uid,
        )

    override fun handleSignedShortcut(
        functionWireId: String?,
        payloadText: String?,
        isAuthenticCaller: Boolean,
        hadCrisis: Boolean,
        uid: String?,
    ): AppFunctionOutcome {
        if (!BuildConfig.ANDROID_SUPERPOWERS_ENABLED) {
            return AppFunctionOutcome.Blocked("System shortcuts are off in this build.")
        }
        if (!isAuthenticCaller) {
            return AppFunctionOutcome.Blocked("Request couldn't be verified.")
        }
        if (hadCrisis) {
            queue.reset()
            return AppFunctionOutcome.Blocked("Shortcuts pause during a difficult moment. Ferni is here when you're ready.")
        }
        val function = FerniAppFunction.fromWireId(functionWireId)
            ?: return AppFunctionOutcome.Blocked("Unknown Ferni shortcut.")
        val payload = payloadText?.take(FerniAppFunctionRouter.MAX_PAYLOAD_CHARS)
        return router.execute(
            function = function,
            superpowersEnabled = true,
            isAuthenticCaller = true,
            hadCrisis = hadCrisis,
            uid = uid,
            payloadText = payload,
        )
    }

    override fun queuedNotes(uid: String?, hadCrisis: Boolean): List<DistilledContextEnvelope> {
        if (!BuildConfig.ANDROID_SUPERPOWERS_ENABLED || hadCrisis) {
            if (hadCrisis) clearOnSignOutOrCrisis(uid)
            return emptyList()
        }
        queue.useAccount(uid)
        return queue.items
    }

    override fun drainQueuedNotes(uid: String?, hadCrisis: Boolean): List<DistilledContextEnvelope> {
        if (!BuildConfig.ANDROID_SUPERPOWERS_ENABLED) return emptyList()
        if (!hadCrisis) queue.useAccount(uid)
        return queue.drainForSync(uid, hadCrisis)
    }

    override fun clearOnSignOutOrCrisis(uid: String?) {
        if (!uid.isNullOrBlank()) queue.forget(uid)
        queue.reset()
    }
}
