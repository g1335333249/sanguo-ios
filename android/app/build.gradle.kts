import java.util.Properties

plugins {
    id("com.android.application") version "8.9.2"
    id("org.jetbrains.kotlin.android") version "2.1.20"
}

val releaseInfo = Properties().apply {
    rootProject.file("../Release.xcconfig").inputStream().use { load(it) }
}

android {
    namespace = "dev.sanguo.hegemony"
    compileSdk = 35
    defaultConfig {
        applicationId = "dev.sanguo.hegemony"
        minSdk = 26
        targetSdk = 35
        versionCode = releaseInfo.getProperty("CURRENT_PROJECT_VERSION").toInt()
        versionName = releaseInfo.getProperty("MARKETING_VERSION")
    }
    sourceSets["main"].assets.srcDir(rootProject.file("../Game"))
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
kotlin { jvmToolchain(17) }
dependencies {
    implementation("androidx.core:core:1.15.0")
    implementation("androidx.webkit:webkit:1.12.1")
}
