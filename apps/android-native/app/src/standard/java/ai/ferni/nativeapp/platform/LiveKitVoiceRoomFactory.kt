package ai.ferni.nativeapp.platform

import ai.ferni.nativeapp.domain.VoiceRoomClient
import android.content.Context

/**
 * Zero-dependency stub compiled when `-PferniAndroidSuperpowers` is off (default),
 * preserving zero LiveKit/WebRTC APK bloat and byte-identical flag-off parity.
 */
object LiveKitVoiceRoomFactory {
    const val IS_SUPPORTED: Boolean = false

    fun create(@Suppress("UNUSED_PARAMETER") context: Context): VoiceRoomClient {
        throw UnsupportedOperationException("LiveKit voice transport requires -PferniAndroidSuperpowers=true.")
    }
}
