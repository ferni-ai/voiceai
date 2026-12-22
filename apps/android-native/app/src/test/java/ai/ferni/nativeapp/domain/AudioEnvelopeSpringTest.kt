package ai.ferni.nativeapp.domain

import ai.ferni.nativeapp.BuildConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.math.abs

class AudioEnvelopeSpringTest {
    private val frame = 1.0 / 60.0

    /** `physics.audioEnvelope` from design-system/tokens/physics.json, found by walking up from the module. */
    private fun spec(): Map<*, *> {
        val start = File(System.getProperty("user.dir", ".")).absoluteFile
        var dir: File? = start
        while (dir != null && !File(dir, "design-system/tokens/physics.json").isFile) dir = dir.parentFile
        assertNotNull("design-system/tokens/physics.json not found above $start", dir)
        val root = VoiceJsonCodec.parseTopLevelObject(File(dir, "design-system/tokens/physics.json").readText())
        val block = (root["physics"] as? Map<*, *>)?.get("audioEnvelope") as? Map<*, *>
        assertNotNull("physics.audioEnvelope missing from physics.json", block)
        return block!!
    }

    private fun Map<*, *>.num(vararg path: String): Double {
        var node: Any? = this
        for (key in path) node = (node as? Map<*, *>)?.get(key)
        assertTrue("physics.audioEnvelope.${path.joinToString(".")} is not a number", node is Number)
        return (node as Number).toDouble()
    }

    private fun AudioEnvelopeSpring.run(seconds: Double, level: Double, speaking: Boolean = true): AudioEnvelopeSpring.Snapshot {
        var last = snapshot()
        repeat((seconds / frame).toInt()) { last = step(level, frame, speaking, reduceMotion = false, hadCrisis = false) }
        return last
    }

    @Test
    fun everyKotlinConstantEqualsTheSharedSpec() {
        val s = spec()
        val e = AudioEnvelopeSpring
        assertEquals(s.num("scale", "stiffness"), e.SCALE_STIFFNESS, 0.0)
        assertEquals(s.num("scale", "damping"), e.SCALE_DAMPING, 0.0)
        assertEquals(s.num("glow", "stiffness"), e.GLOW_STIFFNESS, 0.0)
        assertEquals(s.num("glow", "damping"), e.GLOW_DAMPING, 0.0)
        assertEquals(s.num("inhale", "stiffness"), e.INHALE_STIFFNESS, 0.0)
        assertEquals(s.num("inhale", "damping"), e.INHALE_DAMPING, 0.0)
        assertEquals(s.num("maxScaleDelta"), e.MAX_SCALE_DELTA, 0.0)
        assertEquals(s.num("inhaleImpulseVelocity"), e.INHALE_IMPULSE_VELOCITY, 0.0)
        assertEquals(s.num("substepSeconds"), e.SUBSTEP_SECONDS, 1e-12)
        assertEquals(s.num("maxDtSeconds"), e.MAX_DT_SECONDS, 0.0)
        assertEquals(s.num("settleEpsilon"), e.SETTLE_EPSILON, 0.0)
    }

    @Test
    fun speechRaisesTheBodyAndSilenceSettlesToRest() {
        val spring = AudioEnvelopeSpring()
        val loud = spring.run(seconds = 1.0, level = 0.5)
        assertEquals(0.5 * AudioEnvelopeSpring.MAX_SCALE_DELTA, loud.scaleDelta, 0.001)
        assertEquals(0.5, loud.glow, 0.02)

        val quiet = spring.run(seconds = 2.0, level = 0.0, speaking = false)
        assertTrue("settled: $quiet", quiet.settled)
        assertEquals(0.0, quiet.scaleDelta, AudioEnvelopeSpring.SETTLE_EPSILON)
        assertEquals(0.0, quiet.glow, AudioEnvelopeSpring.SETTLE_EPSILON)
    }

    // The timeout turns an unclamped frame time (sub-stepping 1e9 s) into a red row, not a hung worker.
    @Test(timeout = 10_000)
    fun anyLevelOrFrameTimeStaysInsideTheBoundAndStillSettles() {
        val spring = AudioEnvelopeSpring()
        val levels = listOf(Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY, -3.0, 0.0, 0.4, 1.0, 7.5)
        val dts = listOf(Double.NaN, Double.POSITIVE_INFINITY, -1.0, 0.0, 0.001, frame, 0.05, 2.0, 1e9)
        var peak = 0.0
        for (level in levels) for (dt in dts) repeat(5) {
            val snap = spring.step(level, dt, isSpeaking = true, reduceMotion = false, hadCrisis = false)
            assertTrue("level=$level dt=$dt -> $snap", abs(snap.scaleDelta) <= AudioEnvelopeSpring.MAX_SCALE_DELTA)
            assertTrue("glow level=$level dt=$dt -> $snap", snap.glow in 0.0..1.0)
            assertTrue("inhale level=$level dt=$dt -> $snap", snap.inhale in 0.0..1.0)
            peak = maxOf(peak, abs(snap.scaleDelta))
        }
        assertEquals("a full-voice step reaches the bound", AudioEnvelopeSpring.MAX_SCALE_DELTA, peak, 0.0)
        assertTrue(spring.run(seconds = 3.0, level = 0.0, speaking = false).settled)
    }

    @Test
    fun aHoldOrReduceMotionReturnsExactlyZeroAndLeavesTheSpringAtRest() {
        for ((reduceMotion, hadCrisis) in listOf(true to false, false to true, true to true)) {
            val spring = AudioEnvelopeSpring()
            spring.run(seconds = 0.5, level = 1.0)
            val snap = spring.step(1.0, frame, isSpeaking = true, reduceMotion = reduceMotion, hadCrisis = hadCrisis)
            assertEquals(AudioEnvelopeSpring.Snapshot(0.0, 0.0, 0.0, settled = true), snap)
            assertTrue("reduceMotion=$reduceMotion hadCrisis=$hadCrisis", spring.isAtRest)
        }
    }

    @Test
    fun theInhaleKicksOnlyWhenSpeakingStarts() {
        val spring = AudioEnvelopeSpring()
        val first = spring.step(0.0, frame, isSpeaking = true, reduceMotion = false, hadCrisis = false)
        assertTrue("inhale after the first speaking frame: $first", first.inhale > 0.001)
        // Still speaking: no new kick, so the inhale settles back to 0.
        val held = spring.run(seconds = 2.0, level = 0.0)
        assertEquals(0.0, held.inhale, AudioEnvelopeSpring.SETTLE_EPSILON)
        // Silent, then speaking again: a second kick.
        spring.run(seconds = 0.5, level = 0.0, speaking = false)
        val again = spring.step(0.0, frame, isSpeaking = true, reduceMotion = false, hadCrisis = false)
        assertTrue("inhale after speaking restarts: $again", again.inhale > 0.001)
    }

    @Test
    fun theFlagIsOffByDefaultAndAnOffPresenceNeverMoves() {
        // Gradle property ferniAudioEnvelopeSpring -> BuildConfig.AUDIO_ENVELOPE_SPRING_ENABLED, default false.
        assertFalse(BuildConfig.AUDIO_ENVELOPE_SPRING_ENABLED)

        val off = AudioPresence(enabled = false)
        val on = AudioPresence(enabled = true)
        var onPeak = 0f
        var t = 1_000_000_000L
        for (i in 0 until 240) {
            val level = ((i % 40) / 39f)
            assertEquals("off, frame $i", 0f, off.onFrame(t, level, isSpeaking = true, reduceMotion = false, hadCrisis = false), 0f)
            onPeak = maxOf(onPeak, on.onFrame(t, level, isSpeaking = true, reduceMotion = false, hadCrisis = false))
            t += 16_666_667L
        }
        assertTrue("the off presence never stepped its spring", off.spring.isAtRest)
        assertTrue("the same sweep moves an on presence: $onPeak", onPeak > 0.01f)
    }

    @Test
    fun theFirstFrameIsNotAJumpAndLaterFramesUseRealTime() {
        val presence = AudioPresence(enabled = true)
        assertEquals(0f, presence.onFrame(5_000_000_000L, 1f, isSpeaking = true, reduceMotion = false, hadCrisis = false), 0f)
        val reference = AudioEnvelopeSpring()
        reference.step(1.0, 0.0, isSpeaking = true, reduceMotion = false, hadCrisis = false)
        val expected = reference.step(1.0, 0.032, isSpeaking = true, reduceMotion = false, hadCrisis = false).scaleDelta.toFloat()
        assertEquals(expected, presence.onFrame(5_032_000_000L, 1f, isSpeaking = true, reduceMotion = false, hadCrisis = false), 1e-6f)
    }
}
