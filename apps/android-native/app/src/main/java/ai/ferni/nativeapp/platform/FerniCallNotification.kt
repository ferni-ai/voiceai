package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.MainActivity
import ai.ferni.nativeapp.domain.AndroidCallNotificationSpec
import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import androidx.core.content.ContextCompat

/**
 * Ongoing `CATEGORY_CALL` notification with signed Mute/Unmute and End actions.
 * Deliberately uses a standard ongoing call notification rather than `Notification.CallStyle`
 * until the dedicated microphone foreground service lands, avoiding Android 14–16's
 * `IllegalArgumentException` when posting `CallStyle` outside a foreground service.
 */
object FerniCallNotification {
    const val ACTION_HANG_UP: String = "ai.ferni.nativeapp.action.HANG_UP"
    const val ACTION_TOGGLE_MUTE: String = "ai.ferni.nativeapp.action.TOGGLE_MUTE"
    private const val TAG: String = "FerniCallNotification"
    private const val REQUEST_OPEN: Int = 4110
    private const val REQUEST_TOGGLE_MUTE: Int = 4111
    private const val REQUEST_HANG_UP: Int = 4112

    fun sync(context: Context, spec: AndroidCallNotificationSpec) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (!spec.shouldShow) {
            manager.cancel(AndroidCallNotificationSpec.NOTIFICATION_ID)
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        ensureChannel(manager)
        try {
            manager.notify(AndroidCallNotificationSpec.NOTIFICATION_ID, buildNotification(context, spec))
        } catch (e: SecurityException) {
            Log.w(TAG, "Call notification blocked by permission: ${e.message}")
        } catch (e: IllegalArgumentException) {
            Log.w(TAG, "Call notification rejected by system: ${e.message}")
        }
    }

    private fun ensureChannel(manager: NotificationManager) {
        if (manager.getNotificationChannel(AndroidCallNotificationSpec.CHANNEL_ID) != null) return
        val channel = NotificationChannel(
            AndroidCallNotificationSpec.CHANNEL_ID,
            "Active call",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Shows when you are talking with Ferni."
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(context: Context, spec: AndroidCallNotificationSpec): Notification {
        val openIntent = PendingIntent.getActivity(
            context,
            REQUEST_OPEN,
            Intent(context, MainActivity::class.java).apply { addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP) },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val muteIntent = PendingIntent.getActivity(
            context,
            REQUEST_TOGGLE_MUTE,
            InternalIntentAuth.sign(
                Intent(context, MainActivity::class.java).apply {
                    action = ACTION_TOGGLE_MUTE
                    addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
                }
            ),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val hangUpIntent = PendingIntent.getActivity(
            context,
            REQUEST_HANG_UP,
            InternalIntentAuth.sign(
                Intent(context, MainActivity::class.java).apply {
                    action = ACTION_HANG_UP
                    addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
                }
            ),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        return Notification.Builder(context, AndroidCallNotificationSpec.CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle(spec.personaName)
            .setContentText(spec.statusText)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_CALL)
            .addAction(Notification.Action.Builder(null, spec.muteActionLabel, muteIntent).build())
            .addAction(Notification.Action.Builder(null, "End", hangUpIntent).build())
            .build()
    }
}
