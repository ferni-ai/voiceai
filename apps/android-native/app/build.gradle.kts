plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "ai.ferni.nativeapp"
    compileSdk = 36

    defaultConfig {
        applicationId = "ai.ferni.nativeapp"
        minSdk = 28
        targetSdk = 36
        versionCode = (System.getenv("ANDROID_NATIVE_VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("ANDROID_NATIVE_VERSION_NAME") ?: "0.1.0"
        buildConfigField("String", "FERNI_API_BASE_URL", "\"https://app.ferni.ai\"")
        buildConfigField("boolean", "COMPANION_SHELL_ENABLED", "false")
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
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2025.02.00")
    implementation(composeBom)
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")

    testImplementation("junit:junit:4.13.2")
}
