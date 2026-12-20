plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

fun apiUrl(name: String) = "\"${providers.gradleProperty(name).get()}\""

android {
    namespace = "com.whaixiao.sobres"
    compileSdk { version = release(37) { minorApiLevel = 2 } }

    defaultConfig {
        applicationId = "com.whaixiao.sobres"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
    }

    signingConfigs {
        // La clave vive fuera del repo (~/.gradle/gradle.properties); sin ella el release queda sin firmar.
        providers.gradleProperty("sobres.signing.file").orNull?.let { file ->
            create("release") {
                storeFile = file(file)
                storePassword = providers.gradleProperty("sobres.signing.password").get()
                keyAlias = "sobres"
                keyPassword = storePassword
            }
        }
    }

    buildTypes {
        debug {
            buildConfigField("String", "API_URL", apiUrl("sobres.debugApiUrl"))
        }
        release {
            buildConfigField("String", "API_URL", apiUrl("sobres.releaseApiUrl"))
            isMinifyEnabled = false
            signingConfigs.findByName("release")?.let { signingConfig = it }
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    val composeBom = platform(libs.compose.bom)
    implementation(composeBom)
    implementation(libs.compose.material3)
    implementation(libs.compose.ui.tooling.preview)
    debugImplementation(libs.compose.ui.tooling)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.okhttp)

    testImplementation(libs.junit)
    testImplementation(libs.okhttp.mockwebserver)
    testImplementation(libs.kotlinx.coroutines.test)
}
