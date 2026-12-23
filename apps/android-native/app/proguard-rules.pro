# Keep Ferni domain models, BuildConfig, and voice transport intact under R8.
-keep class ai.ferni.nativeapp.BuildConfig { *; }
-keep class ai.ferni.nativeapp.domain.** { *; }

# Keep LiveKit Android SDK and WebRTC JNI callbacks invoked from native C++.
-keep class io.livekit.android.** { *; }
-keep class livekit.** { *; }
-keep class org.webrtc.** { *; }
-dontwarn org.webrtc.**
-dontwarn io.livekit.android.**

# Keep Kotlin Coroutines Main dispatcher service loader.
-keepnames class kotlinx.coroutines.android.AndroidDispatcherFactory
-keepnames class kotlinx.coroutines.internal.MainDispatcherFactory
-keepclassmembers class kotlinx.coroutines.** {
    volatile <fields>;
}
