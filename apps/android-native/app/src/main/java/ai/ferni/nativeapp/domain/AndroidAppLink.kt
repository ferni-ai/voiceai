package ai.ferni.nativeapp.domain

import java.net.URI

/**
 * Verified HTTPS App Links handled by `ai.ferni.nativeapp` (`https://app.ferni.ai/p/<id>` and `/grow/<code>`).
 * Keeps referral codes and approval IDs intact instead of dropping them on the home screen.
 */
sealed class AndroidAppLink {
    abstract val canonicalUrl: String

    data class Referral(val code: String) : AndroidAppLink() {
        override val canonicalUrl: String = "$ALLOWED_ORIGIN/grow/$code"
    }

    data class Approval(val approvalId: String) : AndroidAppLink() {
        override val canonicalUrl: String = "$ALLOWED_ORIGIN/p/$approvalId"
    }

    companion object {
        const val ALLOWED_HOST = "app.ferni.ai"
        const val ALLOWED_ORIGIN = "https://$ALLOWED_HOST"
        private val TOKEN_REGEX = Regex("^[A-Za-z0-9_-]{3,64}$")

        fun parse(rawUri: String?): AndroidAppLink? {
            val trimmed = rawUri?.trim().orEmpty()
            if (trimmed.isEmpty()) return null
            val uri = runCatching { URI(trimmed) }.getOrNull() ?: return null
            if (!uri.scheme.equals("https", ignoreCase = true)) return null
            if (!uri.host.equals(ALLOWED_HOST, ignoreCase = true)) return null
            if (uri.port != -1 && uri.port != 443) return null

            val rawPath = uri.rawPath.orEmpty()
            val segments = rawPath.split('/').filter { it.isNotEmpty() }
            if (segments.size != 2) return null
            val id = segments[1]
            if (!TOKEN_REGEX.matches(id)) return null

            return when (segments[0]) {
                "grow" -> Referral(code = id)
                "p" -> Approval(approvalId = id)
                else -> null
            }
        }
    }
}

/**
 * Retains parsed referral codes / approval IDs and hands the canonical URL to an external browser
 * until dedicated native screens replace the web flow, ensuring zero link paths are ever dropped.
 */
class AndroidAppLinkHandler {
    var pendingReferralCode: String? = null
        private set
    var pendingApprovalId: String? = null
        private set
    var lastHandledLink: AndroidAppLink? = null
        private set

    fun handle(
        rawUri: String?,
        deferApprovalToNative: Boolean = false,
        hadCrisis: Boolean = false,
        openInBrowser: (String) -> Boolean,
    ): AndroidAppLink? {
        val parsed = AndroidAppLink.parse(rawUri) ?: return null
        if (parsed is AndroidAppLink.Approval && (deferApprovalToNative || hadCrisis)) {
            return null
        }
        when (parsed) {
            is AndroidAppLink.Referral -> pendingReferralCode = parsed.code
            is AndroidAppLink.Approval -> pendingApprovalId = parsed.approvalId
        }
        lastHandledLink = parsed
        openInBrowser(parsed.canonicalUrl)
        return parsed
    }

    fun clearPending() {
        pendingReferralCode = null
        pendingApprovalId = null
        lastHandledLink = null
    }
}
