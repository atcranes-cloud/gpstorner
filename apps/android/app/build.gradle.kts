plugins {
    id("com.android.application")
}

android {
    namespace = "cz.gpstorner.android"
    compileSdk = 36

    defaultConfig {
        applicationId = "cz.gpstorner.android"
        minSdk = 26
        targetSdk = 36
        versionCode = 2
        versionName = "0.2.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            // Unsigned by default. Sign with your own key:  see apps/android/README.md
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// No third-party dependencies: only the Android framework.
