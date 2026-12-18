package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.BuildConfig
import ai.ferni.nativeapp.domain.AppFunctionOutcome
import ai.ferni.nativeapp.domain.FerniAppFunction
import ai.ferni.nativeapp.domain.FerniAppFunctionRouter
import ai.ferni.nativeapp.domain.OfflineMemoTriageQueue
import android.content.Intent

/**
 * Superpowers-only bridge for Android AppFunctions / signed system shortcut intents (`#5382`).
 * Compiled exclusively when `-PferniAndroidSuperpowers=true` (zero footprint in default builds).
 */
object FerniAppFunctionBridge {
    const val EXTRA_FUNCTION_ID = "ai.ferni.nativeapp.extra.APP_FUNCTION_ID"
    const val EXTRA_PAYLOAD_TEXT = "ai.ferni.nativeapp.extra.APP_FUNCTION_TEXT"

    private val queue = OfflineMemoTriageQueue()
    private val router = FerniAppFunctionRouter(queue)

    fun handleSignedIntent(intent: Intent?, hadCrisis: Boolean, uid: String?): AppFunctionOutcome {
        if (!BuildConfig.ANDROID_SUPERPOWERS_ENABLED) {
            return AppFunctionOutcome.Blocked("System shortcuts are off in this build.")
        }
        if (!InternalIntentAuth.isAuthentic(intent)) {
            return AppFunctionOutcome.Blocked("Request couldn't be verified.")
        }
        if (hadCrisis) {
            queue.clear()
            return AppFunctionOutcome.Blocked("Shortcuts pause during a difficult moment. Ferni is here when you're ready.")
        }
        val function = FerniAppFunction.fromWireId(intent?.getStringExtra(EXTRA_FUNCTION_ID))
            ?: return AppFunctionOutcome.Blocked("Unknown Ferni shortcut.")
        val payload = intent?.getStringExtra(EXTRA_PAYLOAD_TEXT)?.take(FerniAppFunctionRouter.MAX_PAYLOAD_CHARS)
        return router.execute(
            function = function,
            superpowersEnabled = true,
            isAuthenticCaller = true,
            hadCrisis = false,
            uid = uid,
            payloadText = payload,
        )
    }

    fun drainQueuedNotes(uid: String?, hadCrisis: Boolean) = queue.drainForSync(uid, hadCrisis)

    fun clearOnSignOutOrCrisis() {
        queue.reset()
    }
}
