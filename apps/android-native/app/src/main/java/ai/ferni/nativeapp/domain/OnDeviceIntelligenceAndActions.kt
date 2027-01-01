package ai.ferni.nativeapp.domain

import java.util.Locale
import java.util.UUID

enum class DistilledNoteKind { PROMISE, REHEARSAL, ENERGY, REFLECTION }

enum class CoarseValence { BRIGHT, STEADY, STRETCHED }

/** Local distilled summary produced strictly on-device; strips emails, phones, URLs, and currency figures locally and stays strictly on-device. */
data class DistilledContextEnvelope(
    val id: String,
    val kind: DistilledNoteKind,
    val valence: CoarseValence,
    val topicTags: List<String>,
    val redactedSnippet: String,
    val createdAtMs: Long,
)

/** Extension seam for ML Kit GenAI / Gemini Nano on-device distillation without ever sending raw text to the cloud. */
interface OnDeviceDistiller {
    fun distill(rawText: String, id: String = UUID.randomUUID().toString(), nowMs: Long = System.currentTimeMillis()): DistilledContextEnvelope?
}

/** Deterministic zero-network on-device privacy distiller (`#5382`) using strict whole-word classification. */
class DeterministicOnDeviceDistiller : OnDeviceDistiller {
    override fun distill(rawText: String, id: String, nowMs: Long): DistilledContextEnvelope? {
        val trimmed = rawText.trim()
        if (trimmed.isEmpty()) return null
        val redacted = redactPII(trimmed)
        val tokens = wholeWords(redacted)
        val kind = classifyKind(tokens)
        val valence = classifyValence(tokens)
        val tags = extractTopics(tokens)
        val snippet = redacted.split(WHITESPACE_REGEX).filter { it.isNotEmpty() }.joinToString(" ").take(MAX_SNIPPET_CHARS)
        return DistilledContextEnvelope(id, kind, valence, tags, snippet, nowMs)
    }

    companion object {
        const val MAX_SNIPPET_CHARS = 160
        private val WHITESPACE_REGEX = Regex("\\s+")
        private val NON_WORD_REGEX = Regex("[^\\p{L}\\p{N}]+")
        private val URL_REGEX = Regex("(?:https?://\\S+|www\\.\\S+)", RegexOption.IGNORE_CASE)
        private val EMAIL_REGEX = Regex("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}", RegexOption.IGNORE_CASE)
        private val CURRENCY_REGEX = Regex(
            "(?:[$€£¥]\\s?\\d[\\d,.]*(?:\\s?[kKmMbB]\\b)?|\\b(?:USD|EUR|GBP|CAD|AUD)\\s?\\d[\\d,.]*(?:\\s?[kKmMbB]\\b)?|\\b\\d[\\d,.]*\\s?(?:USD|EUR|GBP|CAD|AUD)\\b)",
            RegexOption.IGNORE_CASE,
        )
        private val PHONE_REGEX = Regex(
            "(?:\\(\\d{3}\\)[\\s.-]?\\d{3}[\\s.-]?\\d{4}|\\+?\\d[\\d\\s().-]{5,}\\d)(?:\\s*(?:ext\\.?|x)\\s*\\d{1,6})?",
            RegexOption.IGNORE_CASE,
        )

        private val PROMISE_WORDS = setOf("promise", "commit", "committed", "deliver", "deadline", "follow", "remind", "send", "call", "tomorrow", "friday")
        private val REHEARSAL_WORDS = setOf("rehearse", "practice", "conversation", "negotiate", "boundary", "feedback", "salary", "pitch", "apologize", "hard")
        private val ENERGY_WORDS = setOf("sleep", "tired", "exhausted", "rest", "walk", "run", "workout", "energy", "focus", "burned", "overwhelmed")
        private val BRIGHT_WORDS = setOf("excited", "grateful", "proud", "energized", "happy", "glad", "calm", "clear", "ready", "good")
        private val STRETCHED_WORDS = setOf("stressed", "anxious", "exhausted", "overwhelmed", "stuck", "worried", "tense", "nervous", "drained", "tired")
        private val TOPICS = linkedMapOf(
            "decisions" to setOf("decide", "decision", "offer", "choice", "tradeoff", "plan", "commit"),
            "health" to setOf("sleep", "walk", "run", "workout", "rest", "energy", "breath", "water"),
            "relationships" to setOf("family", "friend", "partner", "mom", "dad", "sister", "brother", "boundary"),
            "work" to setOf("work", "meeting", "team", "manager", "project", "deadline", "launch", "review"),
        )

        /** Redacts URLs, emails, currency amounts, and phone numbers (including extensions & 7-digit numbers). */
        fun redactPII(text: String): String {
            var out = URL_REGEX.replace(text, "[link]")
            out = EMAIL_REGEX.replace(out, "[email]")
            out = CURRENCY_REGEX.replace(out, "[amount]")
            out = PHONE_REGEX.replace(out, "[number]")
            return out
        }

        fun wholeWords(text: String): Set<String> =
            text.lowercase(Locale.US).split(NON_WORD_REGEX).filterTo(HashSet()) { it.isNotEmpty() }

        private fun classifyKind(tokens: Set<String>): DistilledNoteKind {
            val rehearsal = tokens.count { it in REHEARSAL_WORDS }
            val promise = tokens.count { it in PROMISE_WORDS }
            val energy = tokens.count { it in ENERGY_WORDS }
            return when {
                rehearsal > 0 && rehearsal >= promise && rehearsal >= energy -> DistilledNoteKind.REHEARSAL
                promise > 0 && promise >= energy -> DistilledNoteKind.PROMISE
                energy > 0 -> DistilledNoteKind.ENERGY
                else -> DistilledNoteKind.REFLECTION
            }
        }

        private fun classifyValence(tokens: Set<String>): CoarseValence {
            val stretched = tokens.count { it in STRETCHED_WORDS }
            val bright = tokens.count { it in BRIGHT_WORDS }
            return when {
                stretched > bright -> CoarseValence.STRETCHED
                bright > stretched -> CoarseValence.BRIGHT
                else -> CoarseValence.STEADY
            }
        }

        private fun extractTopics(tokens: Set<String>): List<String> =
            TOPICS.entries.filter { (_, words) -> words.any { it in tokens } }.map { it.key }
    }
}

/** Per-account persistence seam for locally-distilled private notes (cleared on drain, sign-out/forget, and crisis). */
interface OfflineMemoTriagePersistence {
    fun load(uid: String): List<DistilledContextEnvelope>
    fun save(uid: String, items: List<DistilledContextEnvelope>)
    fun forget(uid: String)
}

class InMemoryOfflineMemoTriagePersistence : OfflineMemoTriagePersistence {
    private val byUid = LinkedHashMap<String, List<DistilledContextEnvelope>>()
    override fun load(uid: String): List<DistilledContextEnvelope> = byUid[uid].orEmpty()
    override fun save(uid: String, items: List<DistilledContextEnvelope>) {
        if (items.isEmpty()) byUid.remove(uid) else byUid[uid] = items.toList()
    }
    override fun forget(uid: String) { byUid.remove(uid) }
}

/**
 * Thread-safe, UID-isolated, bounded offline voice-memo & thought triage queue (`#5382`).
 * Persists locally-distilled envelopes per account via [OfflineMemoTriagePersistence] and clears
 * persisted data on drain, sign-out/forget, or crisis.
 */
class OfflineMemoTriageQueue(
    private val distiller: OnDeviceDistiller = DeterministicOnDeviceDistiller(),
    private val nowMs: () -> Long = { System.currentTimeMillis() },
    initialPersistence: OfflineMemoTriagePersistence = InMemoryOfflineMemoTriagePersistence(),
) {
    private val lock = Any()
    private val queue = ArrayDeque<DistilledContextEnvelope>()
    private var _activeUid: String? = null
    private var persistence: OfflineMemoTriagePersistence = initialPersistence

    val activeUid: String? get() = synchronized(lock) { _activeUid }
    val items: List<DistilledContextEnvelope> get() = synchronized(lock) { queue.toList() }

    fun attachPersistence(next: OfflineMemoTriagePersistence) {
        synchronized(lock) {
            persistence = next
            val uid = _activeUid
            if (uid != null) {
                queue.clear()
                persistence.load(uid).takeLast(MAX_QUEUED_ITEMS).forEach { queue.addLast(it) }
            }
        }
    }

    fun useAccount(uid: String?) {
        val clean = uid?.trim()?.takeIf { it.isNotEmpty() }
        synchronized(lock) {
            if (clean != _activeUid) {
                queue.clear()
                _activeUid = clean
                if (clean != null) {
                    persistence.load(clean).takeLast(MAX_QUEUED_ITEMS).forEach { queue.addLast(it) }
                }
            }
        }
    }

    fun capture(rawText: String, hadCrisis: Boolean): DistilledContextEnvelope? = synchronized(lock) {
        val uid = _activeUid
        if (hadCrisis || uid == null) {
            queue.clear()
            if (uid != null) persistence.forget(uid)
            return null
        }
        val envelope = distiller.distill(rawText, nowMs = nowMs()) ?: return null
        queue.addLast(envelope)
        while (queue.size > MAX_QUEUED_ITEMS) queue.removeFirst()
        persistence.save(uid, queue.toList())
        envelope
    }

    /** Atomically switches to `uid` (loading or scoping persisted items) and enqueues under the same lock. */
    fun captureForAccount(uid: String?, rawText: String, hadCrisis: Boolean): DistilledContextEnvelope? {
        val clean = uid?.trim()?.takeIf { it.isNotEmpty() }
        return synchronized(lock) {
            if (hadCrisis || clean == null) {
                queue.clear()
                _activeUid?.let { persistence.forget(it) }
                if (clean != null) persistence.forget(clean) else _activeUid = null
                return null
            }
            if (clean != _activeUid) {
                queue.clear()
                _activeUid = clean
                persistence.load(clean).takeLast(MAX_QUEUED_ITEMS).forEach { queue.addLast(it) }
            }
            val envelope = distiller.distill(rawText, nowMs = nowMs()) ?: return null
            queue.addLast(envelope)
            while (queue.size > MAX_QUEUED_ITEMS) queue.removeFirst()
            persistence.save(clean, queue.toList())
            envelope
        }
    }

    fun drainForSync(forUid: String?, hadCrisis: Boolean): List<DistilledContextEnvelope> {
        val clean = forUid?.trim()?.takeIf { it.isNotEmpty() }
        return synchronized(lock) {
            if (hadCrisis) {
                queue.clear()
                _activeUid?.let { persistence.forget(it) }
                if (clean != null) persistence.forget(clean)
                return emptyList()
            }
            if (_activeUid == null || clean == null || clean != _activeUid) return emptyList()
            val batch = queue.toList()
            queue.clear()
            persistence.forget(clean)
            batch
        }
    }

    fun forget(uid: String) {
        val clean = uid.trim()
        if (clean.isEmpty()) return
        synchronized(lock) {
            persistence.forget(clean)
            if (_activeUid == clean) {
                queue.clear()
                _activeUid = null
            }
        }
    }

    fun clear() {
        synchronized(lock) {
            queue.clear()
            _activeUid?.let { persistence.forget(it) }
        }
    }

    fun reset() {
        synchronized(lock) {
            _activeUid?.let { persistence.forget(it) }
            _activeUid = null
            queue.clear()
        }
    }

    companion object { const val MAX_QUEUED_ITEMS = 25 }
}

/** Canonical Android AppFunctions / system shortcut actions exposed behind `-PferniAndroidSuperpowers=true`. */
enum class FerniAppFunction(val wireId: String, val displayTitle: String) {
    CAPTURE_PROMISE("capturePromise", "Capture a promise"),
    REHEARSE_REPLY("rehearseReply", "Rehearse a reply"),
    START_BRIEFING("startBriefing", "Start morning briefing"),
    CHECK_RITUALS("checkRituals", "Check daily rituals");

    companion object {
        fun fromWireId(id: String?): FerniAppFunction? {
            val clean = id?.trim() ?: return null
            return entries.firstOrNull { it.wireId == clean }
        }
    }
}

sealed class AppFunctionOutcome {
    data class Captured(val envelope: DistilledContextEnvelope, val summary: String) : AppFunctionOutcome()
    data class RouteToSurface(val surface: CompanionSurface, val startTalk: Boolean, val summary: String) : AppFunctionOutcome()
    data class Blocked(val reason: String) : AppFunctionOutcome()
}

/**
 * Pure JVM-testable router for Android AppFunctions & system shortcuts (`#5382`).
 * Strictly enforces flag-off invariance, caller authenticity, crisis suppression, and atomic account scoping.
 */
class FerniAppFunctionRouter(private val triageQueue: OfflineMemoTriageQueue) {
    fun execute(
        function: FerniAppFunction,
        superpowersEnabled: Boolean,
        isAuthenticCaller: Boolean,
        hadCrisis: Boolean,
        uid: String?,
        payloadText: String? = null,
    ): AppFunctionOutcome {
        if (!superpowersEnabled) return AppFunctionOutcome.Blocked("System shortcuts are off in this build.")
        if (!isAuthenticCaller) return AppFunctionOutcome.Blocked("Request couldn't be verified.")
        if (hadCrisis) {
            triageQueue.clear()
            return AppFunctionOutcome.Blocked("Shortcuts pause during a difficult moment. Ferni is here when you're ready.")
        }
        val cleanUid = uid?.trim()?.takeIf { it.isNotEmpty() }
        if (cleanUid == null) {
            triageQueue.reset()
            return AppFunctionOutcome.Blocked("Sign in to Ferni before running that shortcut.")
        }
        return when (function) {
            FerniAppFunction.CAPTURE_PROMISE -> {
                val raw = payloadText?.trim().orEmpty().take(MAX_PAYLOAD_CHARS)
                val saved = triageQueue.captureForAccount(cleanUid, raw, hadCrisis = false)
                    ?: return AppFunctionOutcome.Blocked("Share a short note so Ferni can note it for now.")
                AppFunctionOutcome.Captured(saved, "Noted for now as a private ${saved.kind.name.lowercase(Locale.US)}.")
            }
            FerniAppFunction.REHEARSE_REPLY -> {
                triageQueue.useAccount(cleanUid)
                AppFunctionOutcome.RouteToSurface(CompanionSurface.YOUR_WORLD, startTalk = false, summary = "Opening Honest Mirror rehearsal.")
            }
            FerniAppFunction.START_BRIEFING -> {
                triageQueue.useAccount(cleanUid)
                AppFunctionOutcome.RouteToSurface(CompanionSurface.THE_ROOM, startTalk = true, summary = "Starting your morning check-in with Ferni.")
            }
            FerniAppFunction.CHECK_RITUALS -> {
                triageQueue.useAccount(cleanUid)
                AppFunctionOutcome.RouteToSurface(CompanionSurface.YOUR_WORLD, startTalk = false, summary = "Opening your daily rituals.")
            }
        }
    }

    companion object { const val MAX_PAYLOAD_CHARS = 500 }
}

/** Main-set seam implemented in `src/superpowers` (`FerniAppFunctionBridge`) and stubbed in `src/standard`. */
interface AppFunctionShortcutHandler {
    val isSupported: Boolean
    fun handleSignedShortcut(
        functionWireId: String?,
        payloadText: String?,
        isAuthenticCaller: Boolean,
        hadCrisis: Boolean,
        uid: String?,
    ): AppFunctionOutcome
    fun queuedNotes(uid: String?, hadCrisis: Boolean): List<DistilledContextEnvelope>
    fun drainQueuedNotes(uid: String?, hadCrisis: Boolean): List<DistilledContextEnvelope>
    fun clearOnSignOutOrCrisis(uid: String? = null)
}

/** Pure JVM-testable dispatcher wiring signed shortcut intents from `MainActivity` to [AppFunctionShortcutHandler]. */
object AppFunctionIntentDispatcher {
    const val EXTRA_FUNCTION_ID = "ai.ferni.nativeapp.extra.APP_FUNCTION_ID"
    const val EXTRA_PAYLOAD_TEXT = "ai.ferni.nativeapp.extra.APP_FUNCTION_TEXT"

    fun dispatchSignedShortcut(
        handler: AppFunctionShortcutHandler,
        superpowersEnabled: Boolean,
        isAuthenticCaller: Boolean,
        hadCrisis: Boolean,
        uid: String?,
        functionWireId: String?,
        payloadText: String?,
        onSelectSurface: (CompanionSurface) -> Unit,
        onRequestQuickTalk: () -> Unit,
        onNotice: (String) -> Unit,
    ): AppFunctionOutcome {
        if (!superpowersEnabled || !handler.isSupported) {
            return AppFunctionOutcome.Blocked("System shortcuts are off in this build.")
        }
        val outcome = handler.handleSignedShortcut(functionWireId, payloadText, isAuthenticCaller, hadCrisis, uid)
        when (outcome) {
            is AppFunctionOutcome.Captured -> onNotice(outcome.summary)
            is AppFunctionOutcome.RouteToSurface -> {
                onSelectSurface(outcome.surface)
                onNotice(outcome.summary)
                if (outcome.startTalk) onRequestQuickTalk()
            }
            is AppFunctionOutcome.Blocked -> onNotice(outcome.reason)
        }
        return outcome
    }
}
