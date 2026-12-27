package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.domain.AndroidCallNotificationSpec
import android.Manifest
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Non-exported microphone foreground service (`foregroundServiceType="microphone"`, declared only
 * in `src/superpowers/AndroidManifest.xml`). Posts Android 12+ `Notification.CallStyle.forOngoingCall`
 * safely inside `startForeground`.
 */
class FerniCallForegroundService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!InternalIntentAuth.isAuthentic(intent)) { stopSelf(startId); return START_NOT_STICKY }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            Log.w(TAG, "Cannot start microphone foreground service without RECORD_AUDIO")
            stopSelf(startId)
            return START_NOT_STICKY
        }
        val persona = intent?.getStringExtra(EXTRA_PERSONA).orEmpty().ifBlank { "Ferni" }
        val status = intent?.getStringExtra(EXTRA_STATUS).orEmpty().ifBlank { "Talking with $persona" }
        val muteLabel = intent?.getStringExtra(EXTRA_MUTE_LABEL).orEmpty().ifBlank { "Mute" }
        val spec = AndroidCallNotificationSpec(persona, status, muteLabel, shouldShow = true)
        val notification = FerniCallNotification.buildForegroundCallNotification(this, spec)
        try {
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
            ServiceCompat.startForeground(this, AndroidCallNotificationSpec.NOTIFICATION_ID, notification, type)
        } catch (e: SecurityException) {
            Log.w(TAG, "Foreground service start blocked: ${e.message}"); stopSelf(startId)
        } catch (e: IllegalStateException) {
            Log.w(TAG, "Foreground service start rejected in current app state: ${e.message}"); stopSelf(startId)
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    companion object {
        private const val TAG = "FerniCallFGS"
        private const val ACTION_START_OR_UPDATE = "ai.ferni.nativeapp.fgs.START_OR_UPDATE"
        private const val EXTRA_PERSONA = "ai.ferni.nativeapp.fgs.EXTRA_PERSONA"
        private const val EXTRA_STATUS = "ai.ferni.nativeapp.fgs.EXTRA_STATUS"
        private const val EXTRA_MUTE_LABEL = "ai.ferni.nativeapp.fgs.EXTRA_MUTE_LABEL"

        fun sync(context: Context, spec: AndroidCallNotificationSpec) {
            val appContext = context.applicationContext
            if (!spec.shouldShow) {
                appContext.stopService(Intent(appContext, FerniCallForegroundService::class.java))
                FerniCallNotification.cancel(appContext)
                return
            }
            if (ContextCompat.checkSelfPermission(appContext, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                FerniCallNotification.sync(appContext, spec)
                return
            }
            val intent = InternalIntentAuth.sign(
                Intent(appContext, FerniCallForegroundService::class.java).apply {
                    action = ACTION_START_OR_UPDATE
                    putExtra(EXTRA_PERSONA, spec.personaName)
                    putExtra(EXTRA_STATUS, spec.statusText)
                    putExtra(EXTRA_MUTE_LABEL, spec.muteActionLabel)
                }
            )
            try {
                ContextCompat.startForegroundService(appContext, intent)
            } catch (e: SecurityException) {
                Log.w(TAG, "Unable to start foreground service: ${e.message}")
            } catch (e: IllegalStateException) {
                Log.w(TAG, "Foreground service launch blocked from background: ${e.message}")
            }
        }
    }
}
