package ai.ferni.nativeapp.ui

import ai.ferni.nativeapp.BuildConfig
import ai.ferni.nativeapp.domain.DecisionCapsuleDraft
import ai.ferni.nativeapp.domain.FrontierCoachingCopy
import ai.ferni.nativeapp.domain.FrontierCoachingStore
import ai.ferni.nativeapp.domain.FrontierCoachingUiState
import ai.ferni.nativeapp.domain.RehearsalStyle
import ai.ferni.nativeapp.platform.HttpFrontierCoachingClient
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.util.Locale

private enum class CoachingTab(val label: String) {
    PLAYBOOK("Playbook"), CAUSAL("What if"), WISDOM("Wisdom"), REHEARSE("Rehearse")
}

/**
 * Interactive Frontier Coaching Studio card embedded in `Your World` (`#5382`),
 * strictly gated behind `BuildConfig.FRONTIER_COACHING_STUDIO_ENABLED` (default off) and crisis suppression.
 */
@Composable
fun FrontierCoachingStudioCard(
    uid: String?,
    hadCrisis: Boolean,
    bearerTokenProvider: suspend () -> String?,
    onStartVoiceRehearsal: () -> Unit,
    modifier: Modifier = Modifier,
) {
    if (!BuildConfig.FRONTIER_COACHING_STUDIO_ENABLED || hadCrisis) return

    val scope = rememberCoroutineScope()
    var uiState by remember(uid) { mutableStateOf(FrontierCoachingUiState()) }
    val store = remember(uid) {
        FrontierCoachingStore(HttpFrontierCoachingClient(BuildConfig.FERNI_API_BASE_URL)) { uiState = it }
    }
    var activeJob by remember(uid) { mutableStateOf<Job?>(null) }
    var selectedTab by remember(uid) { mutableStateOf(CoachingTab.PLAYBOOK) }
    var sleepHours by remember(uid) { mutableFloatStateOf(8.0f) }
    var lateMeetings by remember(uid) { mutableFloatStateOf(1.0f) }
    var ruleDraft by remember(uid) { mutableStateOf("") }
    var horizonDays by remember(uid) { mutableIntStateOf(30) }
    var topicDraft by remember(uid) { mutableStateOf("boundary conversation") }
    var candidMode by remember(uid) { mutableStateOf(true) }

    DisposableEffect(uid, hadCrisis) {
        onDispose {
            activeJob?.cancel(); activeJob = null
            store.reset()
        }
    }

    suspend fun safeBearerToken(): String? = try {
        bearerTokenProvider()
    } catch (ce: CancellationException) {
        throw ce
    } catch (_: Exception) {
        null
    }

    fun runTask(block: suspend () -> Unit) {
        activeJob?.cancel()
        activeJob = scope.launch { block() }
    }

    Card(modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Coaching studio", style = MaterialTheme.typography.titleMedium, modifier = Modifier.semantics { heading() })
            Text(
                FrontierCoachingCopy.STUDIO_SUBTITLE,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                CoachingTab.entries.forEach { tab ->
                    FilterChip(
                        selected = selectedTab == tab,
                        onClick = { selectedTab = tab },
                        label = { Text(tab.label, style = MaterialTheme.typography.labelSmall) },
                    )
                }
            }
            when (selectedTab) {
                CoachingTab.PLAYBOOK -> {
                    Text(FrontierCoachingCopy.PLAYBOOK_BADGE, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                    Text(FrontierCoachingCopy.PLAYBOOK_DESCRIPTION, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    uiState.playbookNotice?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    uiState.playbook?.nextDayBrief?.forEach { Text(it, style = MaterialTheme.typography.bodySmall) }
                    uiState.playbook?.playbooks?.forEach { pb ->
                        Text(pb.triggerLabel, style = MaterialTheme.typography.titleSmall)
                        pb.steps.forEach { Text("• $it", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    }
                    Button(
                        onClick = { runTask { store.refreshMorningPlaybook(safeBearerToken(), hadCrisis) } },
                        enabled = !uiState.isLoading,
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(if (uiState.isLoading) "Running preview…" else FrontierCoachingCopy.PLAYBOOK_BUTTON) }
                }
                CoachingTab.CAUSAL -> {
                    Text(FrontierCoachingCopy.CAUSAL_BADGE, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                    Text(FrontierCoachingCopy.CAUSAL_DESCRIPTION, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("Sleep: ${String.format(Locale.US, "%.1f", sleepHours)}h", style = MaterialTheme.typography.bodySmall)
                    Slider(
                        value = sleepHours, onValueChange = { sleepHours = it }, valueRange = 5.5f..9.5f, steps = 7,
                        modifier = Modifier.semantics { contentDescription = "Target sleep hours" },
                    )
                    Text("Late meetings: ${lateMeetings.toInt()}", style = MaterialTheme.typography.bodySmall)
                    Slider(
                        value = lateMeetings, onValueChange = { lateMeetings = it }, valueRange = 0f..4f, steps = 3,
                        modifier = Modifier.semantics { contentDescription = "Target late meetings" },
                    )
                    uiState.counterfactual?.deltas?.let { d ->
                        val f = d["focus"]; val e = d["energy"]
                        if (f != null && e != null) {
                            Text(
                                "Focus ${String.format(Locale.US, "%+.1f", f)} · Energy ${String.format(Locale.US, "%+.1f", e)}",
                                style = MaterialTheme.typography.titleSmall,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                    uiState.causalDrivers.forEach { drv ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(drv.cause.replace('_', ' '), style = MaterialTheme.typography.bodySmall)
                            Text(String.format(Locale.US, "%+.2f / unit", drv.totalEffectPerUnit), style = MaterialTheme.typography.labelSmall)
                        }
                    }
                    uiState.causalNotice?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    Button(
                        onClick = { runTask { store.runCounterfactual(sleepHours.toDouble(), lateMeetings.toDouble(), safeBearerToken(), hadCrisis) } },
                        enabled = !uiState.isLoading,
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(FrontierCoachingCopy.CAUSAL_BUTTON) }
                }
                CoachingTab.WISDOM -> {
                    Text(FrontierCoachingCopy.WISDOM_SESSION_NOTE, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    OutlinedTextField(
                        value = ruleDraft, onValueChange = { ruleDraft = it },
                        label = { Text("Your rule for future you") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    )
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(30, 90, 365).forEach { days ->
                            FilterChip(selected = horizonDays == days, onClick = { horizonDays = days }, label = { Text("${days}d") })
                        }
                    }
                    uiState.wisdomLessons.forEach { lesson ->
                        Text("${lesson.domain} · ${lesson.horizonDays}d: ${lesson.personalRule}", style = MaterialTheme.typography.bodySmall)
                    }
                    uiState.wisdomNotice?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    Button(
                        onClick = {
                            val clean = ruleDraft.trim(); ruleDraft = ""
                            val draft = if (clean.isEmpty()) null else DecisionCapsuleDraft("career", clean, horizonDays)
                            runTask { store.evaluateDecisionWisdom(draft, "career", safeBearerToken(), hadCrisis) }
                        },
                        enabled = !uiState.isLoading,
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text("Seal decision capsule") }
                }
                CoachingTab.REHEARSE -> {
                    OutlinedTextField(
                        value = topicDraft, onValueChange = { topicDraft = it },
                        label = { Text("Conversation topic") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    )
                    Row(
                        Modifier.fillMaxWidth().toggleable(value = candidMode, role = Role.Switch, onValueChange = { candidMode = it }),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text("Candid pushback mode", style = MaterialTheme.typography.bodyMedium)
                        Switch(checked = candidMode, onCheckedChange = null)
                    }
                    uiState.rehearsalAssessment?.let { res ->
                        Text(res.stance.replace('_', ' '), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                        Text(res.calibratedFrictionDirective, style = MaterialTheme.typography.bodySmall)
                    }
                    uiState.rehearsalNotice?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = {
                                val style = if (candidMode) RehearsalStyle.CANDID_PRESSURE_TEST else RehearsalStyle.WARM_SPARRING
                                runTask { store.runHonestMirror(topicDraft, style, safeBearerToken(), hadCrisis) }
                            },
                            enabled = !uiState.isLoading,
                            modifier = Modifier.weight(1f),
                        ) { Text("Check blind spots") }
                        OutlinedButton(onClick = onStartVoiceRehearsal, modifier = Modifier.weight(1f)) { Text("Rehearse aloud") }
                    }
                }
            }
        }
    }
}
