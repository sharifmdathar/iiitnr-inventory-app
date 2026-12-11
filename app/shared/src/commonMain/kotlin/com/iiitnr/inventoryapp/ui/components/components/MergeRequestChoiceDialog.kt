package com.iiitnr.inventoryapp.ui.components.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.iiitnr.inventoryapp.data.models.Request
import com.iiitnr.inventoryapp.data.models.User
import com.iiitnr.inventoryapp.ui.components.common.handCursor
import com.iiitnr.inventoryapp.ui.components.requests.mergeCandidateDetails

/**
 * Offers the choice between adding the cart to an existing PENDING request and
 * submitting it as a separate request. Merging keeps the chosen request's
 * project title and target faculty.
 */
@Composable
fun MergeRequestChoiceDialog(
    pendingRequests: List<Request>,
    selectedRequestId: String?,
    facultyOptions: List<User>,
    isSubmitting: Boolean,
    onSelectRequest: (String) -> Unit,
    onMerge: () -> Unit,
    onCreateNew: () -> Unit,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Merge Into a Pending Request?") },
        text = {
            Column(
                modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
            ) {
                Text(
                    text =
                        "You already have a pending request. Add these items to it, or submit " +
                            "them as a separate request. Merging keeps that request's project " +
                            "title and target faculty.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                Spacer(modifier = Modifier.height(12.dp))

                pendingRequests.forEach { request ->
                    MergeCandidateRow(
                        request = request,
                        details = mergeCandidateDetails(request, facultyOptions),
                        selected = request.id == selectedRequestId,
                        onSelect = { onSelectRequest(request.id) },
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = onMerge,
                enabled = !isSubmitting && selectedRequestId != null,
            ) {
                if (isSubmitting) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        color = LocalContentColor.current,
                        strokeWidth = 2.dp,
                    )
                } else {
                    Text("Merge Items")
                }
            }
        },
        dismissButton = {
            Row {
                TextButton(onClick = onCreateNew, enabled = !isSubmitting) {
                    Text("New Request")
                }
                TextButton(onClick = onDismiss, enabled = !isSubmitting) {
                    Text("Cancel")
                }
            }
        },
    )
}

@Composable
private fun MergeCandidateRow(
    request: Request,
    details: String,
    selected: Boolean,
    onSelect: () -> Unit,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.fillMaxWidth().handCursor().clickable(onClick = onSelect),
    ) {
        RadioButton(
            selected = selected,
            onClick = onSelect,
        )
        Column {
            Text(
                text = request.projectTitle,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Medium,
            )
            if (details.isNotBlank()) {
                Text(
                    text = details,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}
