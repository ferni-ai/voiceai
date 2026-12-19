package ai.ferni.nativeapp.platform

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build

/**
 * Opt-in Android 13+ (API 33+) earbud head-tracker bridge (`Sensor.TYPE_HEAD_TRACKER`).
 * Requires zero extra manifest permissions; remains completely inert on API < 33,
 * when no head-tracking audio device is active, or when `SPATIAL_POSE_ENABLED` is off.
 */
class AndroidHeadTrackerBridge(private val appContext: Context) {
    private var sensorManager: SensorManager? = null
    private var listener: SensorEventListener? = null

    val isActive: Boolean
        get() = listener != null

    fun start(enabled: Boolean, onYawRad: (Double) -> Unit): Boolean {
        if (!enabled || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            stop()
            return false
        }
        if (listener != null) return true

        val manager = appContext.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
            ?: return false
        val sensor = manager.getDefaultSensor(Sensor.TYPE_HEAD_TRACKER) ?: return false

        val activeListener = object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent) {
                // TYPE_HEAD_TRACKER values[0..2] are Euler rotation vector (X, Y, Z) in radians;
                // Z is head yaw (rotation around vertical axis).
                if (event.values.size < 3) return
                val yawRad = event.values[2].toDouble()
                if (yawRad.isFinite()) onYawRad(yawRad)
            }

            override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
        }
        val registered = runCatching {
            manager.registerListener(activeListener, sensor, SensorManager.SENSOR_DELAY_GAME)
        }.getOrDefault(false)
        if (!registered) return false

        sensorManager = manager
        listener = activeListener
        return true
    }

    fun stop() {
        val active = listener ?: return
        listener = null
        runCatching { sensorManager?.unregisterListener(active) }
        sensorManager = null
    }
}
