package ai.ferni.nativeapp.platform

import android.content.Context
import android.content.Intent
import android.net.Uri

/**
 * Opens an `https://app.ferni.ai` URL in an external browser while explicitly excluding this app's
 * own package so Android App Links never loop back into `MainActivity`.
 */
object ExternalBrowserLauncher {
    fun openExcludingSelf(context: Context, url: String): Boolean {
        val uri = Uri.parse(url)
        val probe = Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com"))
            .addCategory(Intent.CATEGORY_BROWSABLE)
        val browserPackage = context.packageManager
            .queryIntentActivities(probe, 0)
            .mapNotNull { it.activityInfo?.packageName }
            .firstOrNull { it != context.packageName }
            ?: return false

        val launch = Intent(Intent.ACTION_VIEW, uri)
            .addCategory(Intent.CATEGORY_BROWSABLE)
            .setPackage(browserPackage)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return runCatching {
            context.startActivity(launch)
            true
        }.getOrDefault(false)
    }
}
