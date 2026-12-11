// Grouh Management as an Android app: a Trusted Web Activity that opens the
// hosted PWA full screen in the phone's Chrome. Notifications are the site's
// web push (VAPID; no Firebase), shown under this app's name.
plugins {
    id("com.android.application")
}

// The hosted site. Override with -PwebHost=... if the domain changes.
val webHost = (project.findProperty("webHost") as String?) ?: "grouh-management.vercel.app"

android {
    namespace = "com.grouhacademy.management.twa"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.grouhacademy.management.twa"
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        manifestPlaceholders["webHost"] = webHost
        manifestPlaceholders["defaultUrl"] = "https://$webHost/dashboard"
        resValue("string", "asset_statements",
            "[{\\\"relation\\\": [\\\"delegate_permission/common.handle_all_urls\\\"], \\\"target\\\": {\\\"namespace\\\": \\\"web\\\", \\\"site\\\": \\\"https://$webHost\\\"}}]")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.5.0")
}
