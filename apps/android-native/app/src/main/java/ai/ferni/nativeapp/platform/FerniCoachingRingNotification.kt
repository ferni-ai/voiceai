package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.BuildConfig
import ai.ferni.nativeapp.MainActivity
import ai.ferni.nativeapp.domain.CoachingRingDecision
import ai.ferni.nativeapp.domain.CoachingRingPolicy
import ai.ferni.nativeapp.domain.CoachingRingRequest
import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Person
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import androidx.core.content.ContextCompat

import java.util.Calendar

/**
 * Opt-in Android incoming coaching ring (`TELECOM_RING_ENABLED`, off by default).
 * Posts a lock-screen-safe `CATEGORY_CALL` incoming notification using Android 12+
 * `Notification.CallStyle.forIncomingCall` (with standard fallback on API 28-30).
 * Reads real OS Do Not Disturb / Focus status (`currentInterruptionFilter`) and local
 * quiet-hours / opt-in preferences before ringing. Answer opens `MainActivity` with a
 * nonce-signed quick-talk intent; Decline dismisses cleanly.
 */
object FerniCoachingRingNotification {
    const val CHANNEL_ID: String = "ferni_coaching_ring"
    const val NOTIFICATION_ID: Int = 4120
    const val ACTION_INCOMING_RING: String = "ai.ferni.nativeapp.action.INCOMING_COACHING_RING"
    const val ACTION_DECLINE_RING: String = "ai.ferni.nativeapp.action.DECLINE_COACHING_RING"
    private const val PREFS_NAME: String = "ferni_coaching_ring"
    private const val KEY_OPTED_IN: String = "opted_in"
    private const val KEY_HAD_CRISIS: String = "had_crisis"
    private const val KEY_QUIET_START: String = "quiet_start_hour"
    private const val KEY_QUIET_END: String = "quiet_end_hour"
    private const val TAG: String = "FerniCoachingRing"
    private const val REQUEST_ANSWER: Int = 4121
    private const val REQUEST_DECLINE: Int = 4122

    fun cancel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.cancel(NOTIFICATION_ID)
    }

    /** Real Android OS Focus / DND state; fails closed (`true`) if NotificationManager is unavailable. */
    fun isDeviceFocusActive(context: Context): Boolean {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return true
        return manager.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL
    }

    /** Entry point invoked by `FerniCoachingRingReceiver` and FCM push delivery. */
    fun handleIncomingRingData(
        context: Context,
        data: Map<String, String>,
        callActive: Boolean = false,
        enabled: Boolean = BuildConfig.TELECOM_RING_ENABLED,
    ): Boolean {
        val request = CoachingRingRequest.parse(data) ?: return false
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val optedIn = prefs.getBoolean(KEY_OPTED_IN, false)
        val hadCrisis = prefs.getBoolean(KEY_HAD_CRISIS, false)
        val quietStart = prefs.getInt(KEY_QUIET_START, 22)
        val quietEnd = prefs.getInt(KEY_QUIET_END, 8)
        val localHour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        return showIfEligible(
            context = context,
            request = request,
            optedIn = optedIn,
            hadCrisis = hadCrisis,
            focusActive = isDeviceFocusActive(context),
            inQuietHours = CoachingRingPolicy.isInQuietHours(localHour, quietStart, quietEnd),
            callActive = callActive,
            enabled = enabled,
        )
    }

    fun showIfEligible(
        context: Context,
        request: CoachingRingRequest,
        optedIn: Boolean,
        hadCrisis: Boolean,
        focusActive: Boolean = false,
        inQuietHours: Boolean = false,
        callActive: Boolean = false,
        enabled: Boolean = BuildConfig.TELECOM_RING_ENABLED,
    ): Boolean {
        val decision = CoachingRingPolicy.evaluate(
            enabled = enabled,
            optedIn = optedIn,
            hadCrisis = hadCrisis,
            focusActive = focusActive,
            inQuietHours = inQuietHours,
            callActive = callActive,
        )
        if (decision != CoachingRingDecision.ALLOW) {
            cancel(context)
            return false
        }
        val manager = context.getSystemService(NotificationManager::class.java) ?: return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return false
        }
        ensureChannel(manager)
        return try {
            manager.notify(NOTIFICATION_ID, buildIncomingNotification(context, request))
            true
        } catch (e: SecurityException) {
            Log.w(TAG, "Coaching ring notification blocked: ${e.message}")
            false
        } catch (e: IllegalArgumentException) {
            Log.w(TAG, "Coaching ring notification rejected: ${e.message}")
            false
        }
    }

    private fun buildIncomingNotification(context: Context, request: CoachingRingRequest): Notification {
        val answerIntent = answerPendingIntent(context)
        val declineIntent = declinePendingIntent(context)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val caller = Person.Builder().setName(request.callerName).setImportant(true).build()
            val callStyle = Notification.CallStyle.forIncomingCall(caller, declineIntent, answerIntent)
            return Notification.Builder(context, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle(request.callerName)
                .setContentText("Scheduled check-in")
                .setContentIntent(answerIntent)
                .setCategory(Notification.CATEGORY_CALL)
                .setAutoCancel(true)
                .setStyle(callStyle)
                .build()
        }
        return Notification.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle(request.callerName)
            .setContentText("Scheduled check-in")
            .setContentIntent(answerIntent)
            .setCategory(Notification.CATEGORY_CALL)
            .setAutoCancel(true)
            .addAction(Notification.Action.Builder(null, "Answer", answerIntent).build())
            .addAction(Notification.Action.Builder(null, "Decline", declineIntent).build())
            .build()
    }

    private fun ensureChannel(manager: NotificationManager) {
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Scheduled check-in calls",
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = "Opt-in incoming voice check-in rings from Ferni"
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        manager.createNotificationChannel(channel)
    }

    private fun answerPendingIntent(context: Context): PendingIntent {
        val intent = InternalIntentAuth.sign(
            Intent(context, MainActivity::class.java).apply {
                action = FerniQuickSettingsTileService.ACTION_QUICK_TALK
                putExtra(FerniQuickSettingsTileService.EXTRA_START_TALK, true)
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
        )
        return PendingIntent.getActivity(
            context,
            REQUEST_ANSWER,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun declinePendingIntent(context: Context): PendingIntent {
        val intent = InternalIntentAuth.sign(
            Intent(context, MainActivity::class.java).apply {
                action = ACTION_DECLINE_RING
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
        )
        return PendingIntent.getActivity(
            context,
            REQUEST_DECLINE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }
}
