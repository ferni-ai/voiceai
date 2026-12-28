package ai.ferni.nativeapp.ui

import ai.ferni.nativeapp.domain.ApprovalDecision
import ai.ferni.nativeapp.domain.PendingActionApprovalStore
import ai.ferni.nativeapp.domain.PendingActionUiState
import ai.ferni.nativeapp.domain.TrustControlsCopy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

/** Privacy, biometric Memory Lock, Health Connect 35-day controls, and native `/p/:id` Approval Card. */
@Composable
fun TrustControlsCard(
    superpowersEnabled: Boolean,
    hadCrisis: Boolean,
    isSignedIn: Boolean,
    memoryLockEnabled: Boolean,
    healthOptIn: Boolean,
    healthNotice: String?,
    onToggleMemoryLock: (Boolean) -> Unit,
    onToggleHealthOptIn: (Boolean) -> Unit,
    onPurgeHealth: () -> Unit,
) {
    if (!superpowersEnabled || hadCrisis) return
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Privacy & controls", style = MaterialTheme.typography.titleMedium)
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Memory Lock", style = MaterialTheme.typography.titleSmall)
                    Text(
                        if (isSignedIn) "Require device unlock to view keepsakes and reflections."
                        else "Sign in to turn on per-account Memory Lock.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Switch(checked = isSignedIn && memoryLockEnabled, onCheckedChange = onToggleMemoryLock, enabled = isSignedIn)
            }
            if (isSignedIn) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(TrustControlsCopy.HEALTH_CONNECT_TITLE, style = MaterialTheme.typography.titleSmall)
                        Text(TrustControlsCopy.HEALTH_CONNECT_SUBTITLE, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Switch(checked = false, onCheckedChange = {}, enabled = false)
                }
                OutlinedButton(onClick = onPurgeHealth) { Text(TrustControlsCopy.HEALTH_CONNECT_PURGE_LABEL) }
                if (healthNotice != null) Text(healthNotice, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
fun PendingActionApprovalCard(
    superpowersEnabled: Boolean,
    hadCrisis: Boolean,
    uiState: PendingActionUiState,
    onDecide: (ApprovalDecision) -> Unit,
    onDismiss: () -> Unit,
) {
    if (!superpowersEnabled || hadCrisis) return
    val item = uiState.item
    if (item == null && uiState.statusMessage == null && !uiState.isLoading) return
    var armed by remember(item?.actionId, uiState.armedAtMs) { mutableStateOf(false) }

    LaunchedEffect(item?.actionId, uiState.armedAtMs) {
        armed = false
        if (item != null && !uiState.isTerminal) { delay(PendingActionApprovalStore.ARMING_DELAY_MS); armed = true }
    }

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Action approval", style = MaterialTheme.typography.titleMedium)
            if (uiState.isLoading) Text("Loading request…", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            else if (item != null) {
                Text(item.title, style = MaterialTheme.typography.titleSmall)
                if (!item.recipient.isNullOrBlank()) Text("To: ${item.recipient}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                Text(item.summary, style = MaterialTheme.typography.bodyMedium)
                if (!uiState.isTerminal) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(onClick = { onDecide(ApprovalDecision.APPROVE) }, enabled = armed && !uiState.isSubmitting) { Text(if (armed) "Approve" else "Hold…") }
                        OutlinedButton(onClick = { onDecide(ApprovalDecision.DECLINE) }, enabled = !uiState.isSubmitting) { Text("Decline") }
                    }
                }
            }
            if (uiState.statusMessage != null) Text(uiState.statusMessage, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (uiState.isTerminal || item == null) OutlinedButton(onClick = onDismiss) { Text("Close") }
        }
    }
}
