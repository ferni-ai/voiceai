package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.domain.AppFunctionOutcome
import ai.ferni.nativeapp.domain.AppFunctionShortcutHandler
import ai.ferni.nativeapp.domain.DistilledContextEnvelope
import android.content.Context

/**
 * Zero-footprint stub compiled when `-PferniAndroidSuperpowers` is off (default).
 * Keeps default builds completely decoupled from AppFunctions shortcut routing and persistence.
 */
object AppFunctionBridgeProvider {
    fun attachAppContext(@Suppress("UNUSED_PARAMETER") context: Context) {}

    val handler: AppFunctionShortcutHandler = object : AppFunctionShortcutHandler {
        override val isSupported: Boolean = false

        override fun handleSignedShortcut(
            functionWireId: String?,
            payloadText: String?,
            isAuthenticCaller: Boolean,
            hadCrisis: Boolean,
            uid: String?,
        ): AppFunctionOutcome = AppFunctionOutcome.Blocked("System shortcuts are off in this build.")

        override fun queuedNotes(uid: String?, hadCrisis: Boolean): List<DistilledContextEnvelope> = emptyList()

        override fun drainQueuedNotes(uid: String?, hadCrisis: Boolean): List<DistilledContextEnvelope> = emptyList()

        override fun clearOnSignOutOrCrisis(uid: String?) {}
    }
}
