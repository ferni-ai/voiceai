package ai.ferni.nativeapp.ui

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/** Verified, static Play Store compliance and crisis safety URIs (D2-clean). */
object ComplianceLinks {
    const val CALL_988_URI = "tel:988"
    const val TEXT_988_URI = "sms:988"
    const val PRIVACY_POLICY_URL = "https://ferni.ai/privacy/"
    const val TERMS_URL = "https://ferni.ai/terms/"
    const val DELETE_ACCOUNT_URL = "https://ferni.ai/delete-account/"
    const val HELP_URL = "https://ferni.ai/help/"

    val allWebUrls: List<String> = listOf(
        PRIVACY_POLICY_URL,
        TERMS_URL,
        DELETE_ACCOUNT_URL,
        HELP_URL,
    )
}

/** Play Store compliance & 988-first crisis support sheet. */
@Composable
fun ComplianceSupportDialog(
    context: Context,
    onDismiss: () -> Unit,
) {
    fun openExternal(action: String, uri: String) {
        val intent = Intent(action, Uri.parse(uri)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(intent) }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Privacy, safety & account") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "If you are in crisis or need immediate support, reach the 988 Suicide & Crisis Lifeline 24/7.",
                    style = MaterialTheme.typography.bodyMedium,
                )
                Button(
                    onClick = { openExternal(Intent.ACTION_DIAL, ComplianceLinks.CALL_988_URI) },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Call 988 Lifeline")
                }
                OutlinedButton(
                    onClick = { openExternal(Intent.ACTION_SENDTO, ComplianceLinks.TEXT_988_URI) },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Text 988")
                }
                OutlinedButton(
                    onClick = { openExternal(Intent.ACTION_VIEW, ComplianceLinks.PRIVACY_POLICY_URL) },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Privacy policy")
                }
                OutlinedButton(
                    onClick = { openExternal(Intent.ACTION_VIEW, ComplianceLinks.TERMS_URL) },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Terms of service")
                }
                OutlinedButton(
                    onClick = { openExternal(Intent.ACTION_VIEW, ComplianceLinks.DELETE_ACCOUNT_URL) },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Delete account & data")
                }
                OutlinedButton(
                    onClick = { openExternal(Intent.ACTION_VIEW, ComplianceLinks.HELP_URL) },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Help & support")
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text("Close") }
        },
    )
}
