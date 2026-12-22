package ai.ferni.nativeapp.ui

import ai.ferni.nativeapp.domain.AndroidAuthSession
import ai.ferni.nativeapp.domain.CompanionSurface
import ai.ferni.nativeapp.domain.DailyRitualCard
import ai.ferni.nativeapp.domain.DistilledContextEnvelope
import ai.ferni.nativeapp.domain.EchoDotColor
import ai.ferni.nativeapp.domain.EchoDotsEngine
import ai.ferni.nativeapp.domain.EchoDotsOutcome
import ai.ferni.nativeapp.domain.KeepsakeCard
import ai.ferni.nativeapp.domain.PlayAndRitualsUiState
import android.content.Intent
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Your World surface: Echo Dots tactile board + Daily Ritual check-ins (gated behind companion shell). */
@Composable
fun YourWorldScreen(
    playState: PlayAndRitualsUiState,
    hadCrisis: Boolean,
    reduceMotion: Boolean,
    uid: String?,
    initialEchoBest: Int,
    onEchoBestChanged: (Int) -> Unit,
    onSoftHaptic: () -> Unit,
    onCompleteRitual: (String) -> Unit,
    bearerTokenProvider: suspend () -> String? = { null },
    onStartVoiceRehearsal: () -> Unit = {},
    modifier: Modifier = Modifier,
) {
    SurfaceScaffoldColumn(CompanionSurface.YOUR_WORLD, modifier) {
        if (hadCrisis) { CalmCrisisCard(); return@SurfaceScaffoldColumn }
        FrontierCoachingStudioCard(uid, hadCrisis, bearerTokenProvider, onStartVoiceRehearsal)
        EchoDotsBoardCard(uid, initialEchoBest, reduceMotion, onEchoBestChanged, onSoftHaptic)
        DailyRitualsSection(playState.rituals, playState.completingRitualId, playState.notice, onCompleteRitual)
    }
}

@Composable
private fun SurfaceScaffoldColumn(surface: CompanionSurface, modifier: Modifier, content: @Composable () -> Unit) {
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Text(surface.title, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.semantics { heading() })
        Text(surface.subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        content()
    }
}

@Composable
private fun CalmCrisisCard() {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Taking it slow", style = MaterialTheme.typography.titleMedium)
            Text("Playful games and check-ins stay tucked away right after a heavy moment. Ferni is here whenever you want to talk quietly.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun EchoDotsBoardCard(
    uid: String?,
    initialBest: Int,
    reduceMotion: Boolean,
    onBestChanged: (Int) -> Unit,
    onSoftHaptic: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val engine = remember(uid) { EchoDotsEngine(seed = System.nanoTime(), bestStreak = initialBest) }
    var round by remember(uid) { mutableIntStateOf(engine.round) }
    var best by remember(uid) { mutableIntStateOf(engine.bestStreak) }
    var litColor by remember(uid) { mutableStateOf<EchoDotColor?>(null) }
    var isPlaying by remember(uid) { mutableStateOf(false) }
    var status by remember(uid) { mutableStateOf("Tap Replay to see the gentle pattern, then echo it back.") }
    var playbackJob by remember { mutableStateOf<Job?>(null) }
    var flashJob by remember { mutableStateOf<Job?>(null) }

    DisposableEffect(uid) {
        onDispose { playbackJob?.cancel(); playbackJob = null; flashJob?.cancel(); flashJob = null }
    }

    fun replay(leadPauseMs: Long = 0L) {
        playbackJob?.cancel(); flashJob?.cancel()
        val seq = engine.sequence; isPlaying = true
        if (leadPauseMs == 0L) status = "Watch the pattern…"
        var launched: Job? = null
        launched = scope.launch {
            try {
                if (leadPauseMs > 0L) { delay(leadPauseMs); status = "Watch the pattern…" }
                for (step in seq) { litColor = step; delay(if (reduceMotion) 520L else 420L); litColor = null; delay(180L) }
                status = "Your turn (${seq.size} notes)."
            } finally {
                if (playbackJob === launched) { litColor = null; isPlaying = false }
            }
        }
        playbackJob = launched
    }

    fun onTap(color: EchoDotColor) {
        onSoftHaptic()
        flashJob?.cancel(); litColor = color
        flashJob = scope.launch { delay(160L); if (litColor == color) litColor = null }
        when (val out = engine.tap(color)) {
            is EchoDotsOutcome.Matched -> status = "${out.step} of ${out.total} matched."
            is EchoDotsOutcome.RoundCleared -> {
                round = out.nextRound; best = out.bestStreak; onBestChanged(out.bestStreak)
                status = "Lovely. Round ${out.nextRound} is ready."; replay(leadPauseMs = 550L)
            }
            is EchoDotsOutcome.TryAgain -> status = "No rush. Tap Replay to try round ${out.round} again."
        }
    }

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Echo Dots", style = MaterialTheme.typography.titleMedium)
                    Text("Round $round · Best $best", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                TextButton(onClick = { replay() }, enabled = !isPlaying) { Text(if (isPlaying) "Watching…" else "Replay") }
            }
            Text(status, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            EchoDotColor.entries.chunked(2).forEach { rowColors ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    rowColors.forEach { color ->
                        val isLit = litColor == color
                        val scale by animateFloatAsState(if (isLit && !reduceMotion) 1.04f else 1f, label = "echo_orb")
                        val fill = when (color) {
                            EchoDotColor.SAGE -> MaterialTheme.colorScheme.primary
                            EchoDotColor.TERRACOTTA -> Color(0xFF9E402E)
                            EchoDotColor.AMBER -> Color(0xFF8C5914)
                            EchoDotColor.MIST -> Color(0xFF2E5266)
                        }
                        val labelColor = if (color == EchoDotColor.SAGE) MaterialTheme.colorScheme.onPrimary else Color.White
                        Surface(
                            onClick = { onTap(color) }, enabled = !isPlaying, shape = RoundedCornerShape(18.dp),
                            color = fill.copy(alpha = if (isLit) 1f else 0.88f),
                            modifier = Modifier.weight(1f).height(78.dp).scale(scale).semantics { contentDescription = "${color.label} orb" },
                        ) { Box(contentAlignment = Alignment.Center) { Text(color.label, style = MaterialTheme.typography.labelLarge, color = labelColor) } }
                    }
                }
            }
        }
    }
}

@Composable
private fun DailyRitualsSection(rituals: List<DailyRitualCard>, completingId: String?, notice: String?, onComplete: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("Daily rituals", style = MaterialTheme.typography.titleMedium, modifier = Modifier.semantics { heading() })
        if (notice != null) Text(notice, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
        rituals.forEach { r ->
            Card(Modifier.fillMaxWidth()) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Column(Modifier.weight(1f)) {
                        Text(r.title, style = MaterialTheme.typography.titleSmall)
                        Text(r.subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (r.currentStreak > 0) Text("${r.currentStreak}d", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    IconButton(onClick = { onComplete(r.id) }, enabled = !r.completedToday && completingId == null) {
                        Icon(
                            imageVector = if (r.completedToday) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked,
                            contentDescription = if (r.completedToday) "${r.title} completed today" else "Complete ${r.title}",
                            tint = MaterialTheme.colorScheme.primary,
                        )
                    }
                }
            }
        }
    }
}

/** Our Story surface: Keepsake Postcards with Android share sheet + session sign-in bridge. */
@Composable
fun OurStoryScreen(
    session: AndroidAuthSession?,
    playState: PlayAndRitualsUiState,
    hadCrisis: Boolean,
    authNotice: String?,
    onSignInWithToken: (String) -> Unit,
    onSignOut: () -> Unit,
    onRefresh: () -> Unit,
    queuedPrivateNotes: List<DistilledContextEnvelope> = emptyList(),
    onDrainQueuedPrivateNotes: () -> Unit = {},
    memoryLocked: Boolean = false,
    onUnlockMemory: () -> Unit = {},
    trustContent: @Composable () -> Unit = {},
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    var tokenDraft by remember { mutableStateOf("") }

    SurfaceScaffoldColumn(CompanionSurface.OUR_STORY, modifier) {
        if (hadCrisis) { CalmCrisisCard(); return@SurfaceScaffoldColumn }
        trustContent()
        if (session != null && !memoryLocked && queuedPrivateNotes.isNotEmpty()) {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Private captured notes (${queuedPrivateNotes.size})", style = MaterialTheme.typography.titleMedium)
                    queuedPrivateNotes.forEach { note ->
                        Text("${note.kind.name.lowercase()}: ${note.redactedSnippet}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    OutlinedButton(onClick = onDrainQueuedPrivateNotes) { Text("Mark reviewed & clear") }
                }
            }
        }
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Your Ferni session", style = MaterialTheme.typography.titleMedium)
                if (session != null) {
                    Text("Connected as ${session.displayLabel}. Voice calls, rituals, and keepsakes sync to your account.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedButton(onClick = onRefresh) { Text("Refresh") }
                        OutlinedButton(onClick = onSignOut) { Text("Sign out") }
                    }
                } else {
                    Text("Attach your Ferni session token to enable live voice calls, daily ritual sync, and keepsake postcards.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    OutlinedTextField(
                        value = tokenDraft, onValueChange = { tokenDraft = it }, label = { Text("Session token") },
                        singleLine = true, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth(),
                    )
                    if (authNotice != null) Text(authNotice, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                    Button(onClick = { val s = tokenDraft.trim(); tokenDraft = ""; onSignInWithToken(s) }, enabled = tokenDraft.trim().isNotEmpty()) { Text("Connect account") }
                }
            }
        }
        if (memoryLocked) {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Memories locked", style = MaterialTheme.typography.titleMedium)
                    Text("Unlock with your fingerprint, face, or device PIN to view your keepsake postcards.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Button(onClick = onUnlockMemory) { Text("Unlock memories") }
                }
            }
            return@SurfaceScaffoldColumn
        }
        val keepsakes = playState.keepsakes
        if (keepsakes == null || keepsakes.isEmpty) {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Keepsakes gather here", style = MaterialTheme.typography.titleSmall)
                    Text(
                        if (session == null) "Sign in above to see your post-call reflections and monthly letters."
                        else "After your next conversation, Ferni saves a short keepsake postcard here.",
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        } else {
            keepsakes.cards.forEach { card ->
                KeepsakePostcardItem(card) {
                    val share = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"; putExtra(Intent.EXTRA_SUBJECT, card.title); putExtra(Intent.EXTRA_TEXT, card.shareText())
                    }
                    context.startActivity(Intent.createChooser(share, "Share keepsake"))
                }
            }
            keepsakes.letters.forEach { letter ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(letter.monthLabel, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                        Text(letter.title, style = MaterialTheme.typography.titleMedium)
                        letter.paragraphs.forEach { Text(it, style = MaterialTheme.typography.bodyMedium) }
                    }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
    }
}

@Composable
private fun KeepsakePostcardItem(card: KeepsakeCard, onShare: () -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    if (card.dateIso.isNotBlank()) Text(card.dateIso, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(card.title, style = MaterialTheme.typography.titleMedium)
                }
                IconButton(onClick = onShare) { Icon(Icons.Rounded.Share, contentDescription = "Share ${card.title}") }
            }
            Text("Named: ${card.whatWeNamed}", style = MaterialTheme.typography.bodyMedium)
            Text("Shifted: ${card.whatShifted}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (!card.oneTinyStep.isNullOrBlank()) Text("Tiny step: ${card.oneTinyStep}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
        }
    }
}
