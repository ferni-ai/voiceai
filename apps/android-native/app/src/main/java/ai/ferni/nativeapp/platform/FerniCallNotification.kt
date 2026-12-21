package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.MainActivity
import ai.ferni.nativeapp.domain.AndroidCallNotificationSpec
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

/**
 * Ongoing `CATEGORY_CALL` notification with signed Mute/Unmute and End actions.
 * - [buildForegroundCallNotification] uses real Android 12+ `Notification.CallStyle.forOngoingCall`
 *   when posted inside [FerniCallForegroundService.startForeground].
 * - [sync] uses a standard ongoing call notification when running outside a foreground service.
 */
object FerniCallNotification {
    const val ACTION_HANG_UP: String = "ai.ferni.nativeapp.action.HANG_UP"
    const val ACTION_TOGGLE_MUTE: String = "ai.ferni.nativeapp.action.TOGGLE_MUTE"
    private const val TAG: String = "FerniCallNotification"
    private const val REQUEST_OPEN: Int = 4110
    private const val REQUEST_TOGGLE_MUTE: Int = 4111
    private const val REQUEST_HANG_UP: Int = 4112

    fun cancel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.cancel(AndroidCallNotificationSpec.NOTIFICATION_ID)
    }

    fun sync(context: Context, spec: AndroidCallNotificationSpec, liveUpdate: LiveUpdateState? = null) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (!spec.shouldShow || liveUpdate?.suppressed == true) {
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
            val notification = liveUpdate?.let { buildLiveUpdateNotification(context, spec, it) }
                ?: buildStandardNotification(context, spec)
            manager.notify(AndroidCallNotificationSpec.NOTIFICATION_ID, notification)
        } catch (e: SecurityException) {
            Log.w(TAG, "Call notification blocked by permission: ${e.message}")
        } catch (e: IllegalArgumentException) {
            Log.w(TAG, "Call notification rejected by system: ${e.message}")
        }
    }

    /** Builds an Android 16 `Notification.ProgressStyle` Live Update (or <= 15 progress fallback). */
    fun buildLiveUpdateNotification(context: Context, spec: AndroidCallNotificationSpec, state: LiveUpdateState): Notification {
        context.getSystemService(NotificationManager::class.java)?.let(::ensureChannel)
        val builder = Notification.Builder(context, AndroidCallNotificationSpec.CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentIntent(openPendingIntent(context))
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_CALL)
        FerniLiveUpdateProgress.applyToBuilder(builder, state)
        if (!state.suppressed) {
            builder.addAction(Notification.Action.Builder(null, spec.muteActionLabel, mutePendingIntent(context)).build())
            builder.addAction(Notification.Action.Builder(null, "End", hangUpPendingIntent(context)).build())
        }
        return builder.build()
    }

    /** Builds the FGS call notification, using Android 12+ `Notification.CallStyle.forOngoingCall` on API 31+. */
    fun buildForegroundCallNotification(context: Context, spec: AndroidCallNotificationSpec): Notification {
        context.getSystemService(NotificationManager::class.java)?.let(::ensureChannel)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val caller = Person.Builder().setName(spec.personaName).setImportant(true).build()
            val callStyle = Notification.CallStyle.forOngoingCall(caller, hangUpPendingIntent(context))
            return Notification.Builder(context, AndroidCallNotificationSpec.CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle(spec.personaName)
                .setContentText(spec.statusText)
                .setContentIntent(openPendingIntent(context))
                .setOngoing(true)
                .setCategory(Notification.CATEGORY_CALL)
                .setStyle(callStyle)
                .addAction(Notification.Action.Builder(null, spec.muteActionLabel, mutePendingIntent(context)).build())
                .build()
        }
        return buildStandardNotification(context, spec)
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

    private fun openPendingIntent(context: Context): PendingIntent =
        PendingIntent.getActivity(
            context,
            REQUEST_OPEN,
            Intent(context, MainActivity::class.java).apply { addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP) },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    private fun mutePendingIntent(context: Context): PendingIntent =
        PendingIntent.getActivity(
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

    private fun hangUpPendingIntent(context: Context): PendingIntent =
        PendingIntent.getActivity(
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

    private fun buildStandardNotification(context: Context, spec: AndroidCallNotificationSpec): Notification =
        Notification.Builder(context, AndroidCallNotificationSpec.CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle(spec.personaName)
            .setContentText(spec.statusText)
            .setContentIntent(openPendingIntent(context))
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_CALL)
            .addAction(Notification.Action.Builder(null, spec.muteActionLabel, mutePendingIntent(context)).build())
            .addAction(Notification.Action.Builder(null, "End", hangUpPendingIntent(context)).build())
            .build()
}
