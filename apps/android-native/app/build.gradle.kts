import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val companionShellEnabled =
    (findProperty("ferniCompanionShell") as? String)?.toBooleanStrictOrNull() ?: false
val androidSuperpowersEnabled =
    (findProperty("ferniAndroidSuperpowers") as? String)?.toBooleanStrictOrNull() ?: false
val frontierCoachingStudioEnabled =
    (findProperty("ferniFrontierCoachingStudio") as? String)?.toBooleanStrictOrNull() ?: false
val liveVisionEnabled =
    (findProperty("ferniLiveVision") as? String)?.toBooleanStrictOrNull() ?: false
val spatialPoseEnabled =
    (findProperty("ferniSpatialPose") as? String)?.toBooleanStrictOrNull() ?: false
val audioEnvelopeSpringEnabled =
    (findProperty("ferniAudioEnvelopeSpring") as? String)?.toBooleanStrictOrNull() ?: false

android {
    namespace = "ai.ferni.nativeapp"
    compileSdk = 36

    defaultConfig {
        applicationId = "ai.ferni.nativeapp"
        minSdk = 28
        targetSdk = 36
        versionCode = System.getenv("ANDROID_NATIVE_VERSION_CODE")?.toIntOrNull() ?: 1
        versionName = System.getenv("ANDROID_NATIVE_VERSION_NAME") ?: "0.1.0"
        buildConfigField("String", "FERNI_API_BASE_URL", "\"https://app.ferni.ai\"")
        buildConfigField("boolean", "COMPANION_SHELL_ENABLED", companionShellEnabled.toString())
        buildConfigField("boolean", "ANDROID_SUPERPOWERS_ENABLED", androidSuperpowersEnabled.toString())
        buildConfigField("boolean", "FRONTIER_COACHING_STUDIO_ENABLED", frontierCoachingStudioEnabled.toString())
        buildConfigField("boolean", "LIVE_VISION_ENABLED", liveVisionEnabled.toString())
        buildConfigField("boolean", "SPATIAL_POSE_ENABLED", spatialPoseEnabled.toString())
        buildConfigField("boolean", "AUDIO_ENVELOPE_SPRING_ENABLED", audioEnvelopeSpringEnabled.toString())
    }

    if (androidSuperpowersEnabled) {
        sourceSets.getByName("main").manifest.srcFile("src/superpowers/AndroidManifest.xml")
        sourceSets.getByName("main").java.srcDir("src/superpowers/java")
    } else {
        sourceSets.getByName("main").java.srcDir("src/standard/java")
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2025.02.00")
    implementation(composeBom)
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-ktx:2.8.7")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")

    if (androidSuperpowersEnabled) {
        implementation("io.livekit:livekit-android:2.23.4")
    }

    testImplementation("junit:junit:4.13.2")
}
