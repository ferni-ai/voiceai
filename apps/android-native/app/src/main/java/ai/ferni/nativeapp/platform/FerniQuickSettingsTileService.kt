package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.BuildConfig
import ai.ferni.nativeapp.MainActivity
import ai.ferni.nativeapp.R
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/**
 * Android Quick Settings Tile ("Talk with Ferni") that launches the Room surface with one tap.
 * Signs its launch intent with [InternalIntentAuth], unlocks the keyguard cleanly when locked,
 * and stays disabled via manifest placeholder when `ANDROID_SUPERPOWERS_ENABLED` is off.
 */
class FerniQuickSettingsTileService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        val tile = qsTile ?: return
        tile.label = getString(R.string.qs_tile_talk)
        tile.state = if (BuildConfig.ANDROID_SUPERPOWERS_ENABLED) Tile.STATE_INACTIVE else Tile.STATE_UNAVAILABLE
        tile.updateTile()
    }

    override fun onClick() {
        super.onClick()
        if (!BuildConfig.ANDROID_SUPERPOWERS_ENABLED) return
        val launch = {
            val launchIntent = InternalIntentAuth.sign(
                Intent(this, MainActivity::class.java).apply {
                    action = ACTION_QUICK_TALK
                    putExtra(EXTRA_START_TALK, true)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                }
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                val pending = PendingIntent.getActivity(
                    this,
                    REQUEST_CODE,
                    launchIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )
                startActivityAndCollapse(pending)
            } else {
                @Suppress("DEPRECATION")
                startActivityAndCollapse(launchIntent)
            }
        }
        if (isLocked) unlockAndRun(launch) else launch()
    }

    companion object {
        const val ACTION_QUICK_TALK: String = "ai.ferni.nativeapp.action.QUICK_TALK"
        const val EXTRA_START_TALK: String = "ai.ferni.nativeapp.extra.START_TALK"
        private const val REQUEST_CODE: Int = 4102
    }
}
