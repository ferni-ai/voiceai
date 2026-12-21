package ai.ferni.nativeapp.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AndroidAppLinkTest {
    @Test
    fun growLinkReachesHandlerWithReferralCodeIntactAndHandsOffCanonicalUrl() {
        val handler = AndroidAppLinkHandler()
        val openedUrls = mutableListOf<String>()

        val result = handler.handle("https://app.ferni.ai/grow/k3j9x2-meadow?utm_source=sms") { url ->
            openedUrls += url
            true
        }

        assertEquals(AndroidAppLink.Referral("k3j9x2-meadow"), result)
        assertEquals("k3j9x2-meadow", handler.pendingReferralCode)
        assertEquals(listOf("https://app.ferni.ai/grow/k3j9x2-meadow"), openedUrls)
    }

    @Test
    fun approvalLinkReachesHandlerWithIdIntact() {
        val handler = AndroidAppLinkHandler()
        val openedUrls = mutableListOf<String>()

        val result = handler.handle("https://app.ferni.ai/p/pending_42") { url ->
            openedUrls += url
            true
        }

        assertEquals(AndroidAppLink.Approval("pending_42"), result)
        assertEquals("pending_42", handler.pendingApprovalId)
        assertEquals(listOf("https://app.ferni.ai/p/pending_42"), openedUrls)
    }

    @Test
    fun rejectsInsecureForeignEmptyAndTraversalUrlsWithoutOpeningBrowser() {
        val handler = AndroidAppLinkHandler()
        val openedUrls = mutableListOf<String>()

        val rejected = listOf(
            null,
            "",
            "http://app.ferni.ai/grow/k3j9x2-meadow",
            "https://evil.example/grow/k3j9x2-meadow",
            "https://app.ferni.ai/",
            "https://app.ferni.ai/grow/",
            "https://app.ferni.ai/p/",
            "https://app.ferni.ai/grow/../admin",
            "https://app.ferni.ai/grow/code/extra",
            "https://app.ferni.ai/grow/ab",
            "https://app.ferni.ai/settings/profile",
        )

        for (raw in rejected) {
            assertNull("Expected rejection for $raw", handler.handle(raw) { openedUrls += it; true })
        }
        assertEquals(emptyList<String>(), openedUrls)
        assertNull(handler.pendingReferralCode)
        assertNull(handler.pendingApprovalId)
    }

    @Test
    fun refusesApprovalLinkWhenDeferredToNativeFlowOrDuringCrisisWithoutOpeningBrowser() {
        val handler = AndroidAppLinkHandler()
        val openedUrls = mutableListOf<String>()

        // When native superpowers owns /p/ approvals (including when refused under crisis lock),
        // handleAppLink must NEVER fall back to opening the approval URL in an external browser.
        assertNull(
            handler.handle(
                rawUri = "https://app.ferni.ai/p/pending_99",
                deferApprovalToNative = true,
                hadCrisis = false,
            ) { openedUrls += it; true }
        )
        assertNull(
            handler.handle(
                rawUri = "https://app.ferni.ai/p/pending_99",
                deferApprovalToNative = false,
                hadCrisis = true,
            ) { openedUrls += it; true }
        )
        assertEquals(emptyList<String>(), openedUrls)
        assertNull(handler.pendingApprovalId)

        // Referral /grow/ links still route cleanly when superpowers is on
        val referral = handler.handle(
            rawUri = "https://app.ferni.ai/grow/k3j9x2-meadow",
            deferApprovalToNative = true,
            hadCrisis = false,
        ) { openedUrls += it; true }
        assertEquals(AndroidAppLink.Referral("k3j9x2-meadow"), referral)
        assertEquals(listOf("https://app.ferni.ai/grow/k3j9x2-meadow"), openedUrls)
    }
}
