package ai.ferni.nativeapp.domain

import java.nio.charset.StandardCharsets
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Quantized, PII-free head-yaw packet matching `src/agents/multi-agent/spatial-yaw-bridge.ts`
 * and iOS `HeadYawPacket` (`type: "head_yaw"`, clamped `-90..90` deg).
 */
data class HeadYawPacket(
    val yawDeg: Int,
    val ts: Long,
) {
    val clampedYawDeg: Int = yawDeg.coerceIn(-90, 90)
    val safeTs: Long = ts.coerceAtLeast(0L)

    fun toJsonString(): String = "{\"type\":\"head_yaw\",\"yawDeg\":$clampedYawDeg,\"ts\":$safeTs}"

    fun toJsonBytes(): ByteArray = toJsonString().toByteArray(StandardCharsets.UTF_8)
}

/**
 * Pure JVM spatial head-yaw filter mirroring iOS `HeadMotionDetector` + `HeadYawEmissionGate`:
 * tracks a gently adapting forward baseline, converts radians to clamped degrees (`-90..90`),
 * enforces `>= 100 ms` rate limit and `>= 3 deg` deadband, and fails closed when flag off or in crisis.
 */
class SpatialPoseGate(
    private val minIntervalMs: Long = DEFAULT_MIN_INTERVAL_MS,
    private val minDeltaDeg: Int = DEFAULT_MIN_DELTA_DEG,
) {
    private var baselineYawRad: Double? = null
    private var lastEmitMs: Long? = null
    private var lastYawDeg: Int? = null
    var hasEmittedThisCall: Boolean = false
        private set

    fun reset() {
        baselineYawRad = null
        lastEmitMs = null
        lastYawDeg = null
        hasEmittedThisCall = false
    }

    fun nextPacket(
        yawRad: Double,
        enabled: Boolean,
        hadCrisis: Boolean,
        nowMs: Long,
    ): HeadYawPacket? {
        if (hadCrisis) {
            reset()
            return null
        }
        if (!enabled || !yawRad.isFinite() || nowMs < 0L) return null

        val base = baselineYawRad ?: yawRad.also { baselineYawRad = it }
        val relYaw = wrapAngle(yawRad - base)
        if (abs(relYaw) < 0.38) {
            baselineYawRad = wrapAngle(base + 0.02 * relYaw)
        }

        val yawDeg = (relYaw * 180.0 / PI).roundToInt().coerceIn(-90, 90)
        val prevMs = lastEmitMs
        val prevYaw = lastYawDeg
        if (prevMs != null && prevYaw != null) {
            if (nowMs - prevMs < minIntervalMs) return null
            if (abs(yawDeg - prevYaw) < minDeltaDeg) return null
        }

        lastEmitMs = nowMs
        lastYawDeg = yawDeg
        hasEmittedThisCall = true
        return HeadYawPacket(yawDeg = yawDeg, ts = nowMs)
    }

    /** Clears state and returns a single center (`0 deg`) packet for crisis or stop recentering. */
    fun recenterPacket(nowMs: Long): HeadYawPacket {
        reset()
        return HeadYawPacket(yawDeg = 0, ts = nowMs.coerceAtLeast(0L))
    }

    companion object {
        const val DEFAULT_MIN_INTERVAL_MS: Long = 100L
        const val DEFAULT_MIN_DELTA_DEG: Int = 3
        const val SPATIAL_POSE_TOPIC: String = "ferni.spatial_pose"

        private fun wrapAngle(rad: Double): Double {
            var a = rad
            while (a > PI) a -= 2.0 * PI
            while (a < -PI) a += 2.0 * PI
            return a
        }
    }
}
