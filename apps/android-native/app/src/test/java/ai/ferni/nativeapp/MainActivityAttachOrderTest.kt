package ai.ferni.nativeapp

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * CompanionViewModel needs a real Context and the main dispatcher, which plain JVM tests cannot
 * build, so this row pins the shape of its attachAppContext body in source.
 */
class MainActivityAttachOrderTest {
    private fun companionAttachAppContextLines(): List<String> {
        val source = listOf(
            "src/main/java/ai/ferni/nativeapp/MainActivity.kt",
            "app/src/main/java/ai/ferni/nativeapp/MainActivity.kt",
        ).map(::File).first { it.isFile }.readText()
        val start = source.indexOf("    fun attachAppContext(context: Context) {")
        assertTrue("CompanionViewModel.attachAppContext not found", start >= 0)
        val end = source.indexOf("\n    }\n", start)
        assertTrue("end of CompanionViewModel.attachAppContext not found", end > start)
        return source.substring(start, end).lines()
    }

    @Test
    fun trustGetsTheAppContextInEveryBuildAfterTheSessionIsRestored() {
        val lines = companionAttachAppContextLines()
        val trustCalls = lines.withIndex().filter { it.value.contains("trust.attachAppContext(") }
        assertEquals("one trust.attachAppContext call", 1, trustCalls.size)
        val (trustAt, trustLine) = trustCalls.single()

        // Main gives the trust coordinator its app context on every start, so in the default build
        // (both flags off) the call must not sit inside a block or after a flag early return.
        assertTrue("trust.attachAppContext is nested in a block", trustLine.startsWith("        trust."))
        val flagReturn = lines.indexOfFirst { it.contains("BuildConfig.") && it.trimEnd().endsWith("return") }
        assertTrue("a flag early return skips trust.attachAppContext", flagReturn < 0 || flagReturn > trustAt)

        // attachAppContext restores the memory lock for currentUid(), so it must run after the
        // vault restores the session; before it, the uid is null and the lock reads as off.
        val restoreAt = lines.indexOfFirst { it.contains("restoreToken()") }
        assertTrue("vault restore not found", restoreAt >= 0)
        assertTrue("trust.attachAppContext runs before the session is restored", trustAt > restoreAt)
    }
}
