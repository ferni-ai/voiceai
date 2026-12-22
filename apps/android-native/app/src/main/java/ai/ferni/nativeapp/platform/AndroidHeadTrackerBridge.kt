package ai.ferni.nativeapp.platform

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build

/**
 * Opt-in Android 13+ (API 33+) earbud head-tracker bridge (`Sensor.TYPE_HEAD_TRACKER`).
 *
 * AOSP exposes Bluetooth/USB spatial earbuds as dynamic sensors via `getDynamicSensorList`
 * and `DynamicSensorCallback` (with static `getDefaultSensor` fallback). Requires zero extra
 * manifest permissions; remains completely inert on API < 33, when no head-tracking audio
 * device is active, or when `SPATIAL_POSE_ENABLED` is off.
 */
class AndroidHeadTrackerBridge(private val appContext: Context) {
    private var sensorManager: SensorManager? = null
    private var listener: SensorEventListener? = null
    private var attachedSensor: Sensor? = null
    private var dynamicCallback: SensorManager.DynamicSensorCallback? = null
    private var onYawCallback: ((Double) -> Unit)? = null

    val isActive: Boolean
        get() = listener != null || dynamicCallback != null

    fun start(enabled: Boolean, onYawRad: (Double) -> Unit): Boolean {
        if (!enabled || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            stop()
            return false
        }
        if (isActive) {
            onYawCallback = onYawRad
            return true
        }

        val manager = appContext.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
            ?: return false

        sensorManager = manager
        onYawCallback = onYawRad

        val initialSensor = manager.getDynamicSensorList(Sensor.TYPE_HEAD_TRACKER).firstOrNull()
            ?: manager.getDefaultSensor(Sensor.TYPE_HEAD_TRACKER)
        val attachedNow = initialSensor != null && attachSensor(manager, initialSensor)

        var watchingDynamic = false
        if (manager.isDynamicSensorDiscoverySupported) {
            val callback = object : SensorManager.DynamicSensorCallback() {
                override fun onDynamicSensorConnected(sensor: Sensor) {
                    if (sensor.type == Sensor.TYPE_HEAD_TRACKER && sensorManager === manager) {
                        attachSensor(manager, sensor)
                    }
                }

                override fun onDynamicSensorDisconnected(sensor: Sensor) {
                    if (sensor == attachedSensor) {
                        detachSensor(manager)
                    }
                }
            }
            watchingDynamic = runCatching {
                manager.registerDynamicSensorCallback(callback)
                dynamicCallback = callback
                true
            }.getOrDefault(false)
        }

        if (!attachedNow && !watchingDynamic) {
            stop()
            return false
        }
        return true
    }

    private fun attachSensor(manager: SensorManager, sensor: Sensor): Boolean {
        if (attachedSensor == sensor && listener != null) return true
        detachSensor(manager)

        val activeListener = object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent) {
                // TYPE_HEAD_TRACKER values[0..2] is an axis-angle rotation vector in radians;
                // values[2] approximates head yaw around the vertical axis for normal pitch/roll
                // within our 3-degree deadband.
                if (event.values.size < 3) return
                val yawRad = event.values[2].toDouble()
                if (yawRad.isFinite()) onYawCallback?.invoke(yawRad)
            }

            override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
        }
        val registered = runCatching {
            manager.registerListener(activeListener, sensor, SensorManager.SENSOR_DELAY_GAME)
        }.getOrDefault(false)
        if (!registered) return false

        listener = activeListener
        attachedSensor = sensor
        return true
    }

    private fun detachSensor(manager: SensorManager?) {
        val active = listener
        listener = null
        attachedSensor = null
        if (active != null && manager != null) {
            runCatching { manager.unregisterListener(active) }
        }
    }

    fun stop() {
        val manager = sensorManager
        onYawCallback = null
        val callback = dynamicCallback
        dynamicCallback = null
        if (callback != null && manager != null) {
            runCatching { manager.unregisterDynamicSensorCallback(callback) }
        }
        detachSensor(manager)
        sensorManager = null
    }
}
