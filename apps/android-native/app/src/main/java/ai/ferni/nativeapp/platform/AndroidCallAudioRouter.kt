package ai.ferni.nativeapp.platform

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build

/** Manages call audio focus and speaker/headset routing during an active voice session. */
interface CallAudioRouter {
    fun activateForCall()
    fun setSpeakerEnabled(enabled: Boolean)
    fun deactivateAfterCall()
}

object NoOpCallAudioRouter : CallAudioRouter {
    override fun activateForCall() = Unit
    override fun setSpeakerEnabled(enabled: Boolean) = Unit
    override fun deactivateAfterCall() = Unit
}

/**
 * Configures Android voice-communication audio mode, audio focus, and Bluetooth/wired/speaker
 * routing on call start, and restores normal audio mode cleanly on teardown.
 */
class AndroidCallAudioRouter(context: Context) : CallAudioRouter {
    private val audioManager =
        context.applicationContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    private var focusRequest: AudioFocusRequest? = null
    private var active = false

    override fun activateForCall() {
        val manager = audioManager ?: return
        if (active) return
        active = true
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setAcceptsDelayedFocusGain(false)
            .build()
        focusRequest = request
        runCatching { manager.requestAudioFocus(request) }
        runCatching { manager.mode = AudioManager.MODE_IN_COMMUNICATION }
        routePreferredDevice(manager, preferSpeaker = true)
    }

    override fun setSpeakerEnabled(enabled: Boolean) {
        val manager = audioManager ?: return
        if (!active) return
        routePreferredDevice(manager, preferSpeaker = enabled)
    }

    override fun deactivateAfterCall() {
        val manager = audioManager ?: return
        if (!active) return
        active = false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            runCatching { manager.clearCommunicationDevice() }
        } else {
            @Suppress("DEPRECATION")
            runCatching { manager.isSpeakerphoneOn = false }
        }
        runCatching { manager.mode = AudioManager.MODE_NORMAL }
        focusRequest?.let { req -> runCatching { manager.abandonAudioFocusRequest(req) } }
        focusRequest = null
    }

    private fun routePreferredDevice(manager: AudioManager, preferSpeaker: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val devices = runCatching { manager.availableCommunicationDevices }.getOrDefault(emptyList())
            val headset = devices.firstOrNull { it.type in HEADSET_TYPES }
            val speaker = devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
            val earpiece = devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
            val chosen = when {
                headset != null -> headset
                preferSpeaker && speaker != null -> speaker
                earpiece != null -> earpiece
                else -> speaker
            }
            if (chosen != null) {
                runCatching { manager.setCommunicationDevice(chosen) }
            }
        } else {
            @Suppress("DEPRECATION")
            runCatching { manager.isSpeakerphoneOn = preferSpeaker }
        }
    }

    private companion object {
        val HEADSET_TYPES = setOf(
            AudioDeviceInfo.TYPE_BLE_HEADSET,
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
            AudioDeviceInfo.TYPE_USB_HEADSET,
            AudioDeviceInfo.TYPE_WIRED_HEADSET,
        )
    }
}
