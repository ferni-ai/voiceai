package ai.ferni.nativeapp.platform

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Non-exported internal receiver for opt-in incoming coaching rings (`TELECOM_RING_ENABLED`).
 * Verifies process-scoped nonce signatures via `InternalIntentAuth` before reading OS Focus/DND,
 * local quiet hours, opt-in state, and posting or cancelling the `CallStyle` incoming ring.
 */
class FerniCoachingRingReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent == null || !InternalIntentAuth.isAuthentic(intent)) return
        when (intent.action) {
            FerniCoachingRingNotification.ACTION_DECLINE_RING -> {
                FerniCoachingRingNotification.cancel(context)
            }
            FerniCoachingRingNotification.ACTION_INCOMING_RING -> {
                val data = buildMap<String, String> {
                    intent.getStringExtra("kind")?.let { put("kind", it) }
                    intent.getStringExtra("ringId")?.let { put("ringId", it) }
                    intent.getStringExtra("callerName")?.let { put("callerName", it) }
                    intent.getStringExtra("personaId")?.let { put("personaId", it) }
                }
                FerniCoachingRingNotification.handleIncomingRingData(
                    context = context,
                    data = data,
                    callActive = intent.getBooleanExtra("callActive", false),
                )
            }
        }
    }
}
