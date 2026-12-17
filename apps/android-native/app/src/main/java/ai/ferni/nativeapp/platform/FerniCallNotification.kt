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
import androidx.core.content.ContextCompat

/**
 * Android 12+ `Notification.CallStyle` ongoing call notification helper (with API 28–30 fallback).
 * Strictly no-ops when `spec.shouldShow` is false or `POST_NOTIFICATIONS` is not granted on API 33+.
 */
object FerniCallNotification {
    const val ACTION_HANG_UP: String = "ai.ferni.nativeapp.action.HANG_UP"
    private const val REQUEST_OPEN: Int = 4110
    private const val REQUEST_HANG_UP: Int = 4111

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
        manager.notify(AndroidCallNotificationSpec.NOTIFICATION_ID, buildNotification(context, spec))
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
            Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val hangUpIntent = PendingIntent.getActivity(
            context,
            REQUEST_HANG_UP,
            Intent(context, MainActivity::class.java).apply {
                action = ACTION_HANG_UP
                addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val builder = Notification.Builder(context, AndroidCallNotificationSpec.CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle(spec.personaName)
            .setContentText(spec.statusText)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_CALL)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val caller = Person.Builder()
                .setName(spec.personaName)
                .setImportant(true)
                .build()
            builder.setStyle(Notification.CallStyle.forOngoingCall(caller, hangUpIntent))
        } else {
            @Suppress("DEPRECATION")
            builder.addAction(
                Notification.Action.Builder(null, "End", hangUpIntent).build()
            )
        }
        return builder.build()
    }
}
