package com.iiitnr.inventoryapp.ui.screens.payment

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.iiitnr.inventoryapp.data.models.Payment
import com.iiitnr.inventoryapp.ui.components.common.handCursor

/**
 * Shown after the student asked to pay cash at the office: the payment is
 * marked CASH and waits for an LA to confirm the hand-over. Mirrors
 * [SubmittedScreen] plus the cancel affordances.
 */
@Composable
fun CashRequestedScreen(
    payment: Payment,
    onDone: () -> Unit,
    onCancelRequest: () -> Unit,
    onCancelAndPayUpi: () -> Unit,
    modifier: Modifier = Modifier,
    showUpiOption: Boolean = true,
) {
    var cancelConfirmVisible by remember { mutableStateOf(false) }
    var upiConfirmVisible by remember { mutableStateOf(false) }

    Column(
        modifier = modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        CashRequestedSummary(payment = payment)
        Spacer(Modifier.height(24.dp))
        Button(onClick = onDone, modifier = Modifier.handCursor()) {
            Text("Back to Fines")
        }
        TextButton(
            onClick = { cancelConfirmVisible = true },
            modifier = Modifier.handCursor(),
        ) {
            Text("Cancel request")
        }
        if (showUpiOption) {
            TextButton(
                onClick = { upiConfirmVisible = true },
                modifier = Modifier.handCursor(),
            ) {
                Text("Cancel and pay by UPI instead")
            }
        }
    }

    if (cancelConfirmVisible) {
        CancelCashRequestConfirmDialog(
            onConfirm = {
                cancelConfirmVisible = false
                onCancelRequest()
            },
            onDismiss = { cancelConfirmVisible = false },
        )
    }

    if (upiConfirmVisible) {
        CancelAndPayUpiConfirmDialog(
            onConfirm = {
                upiConfirmVisible = false
                onCancelAndPayUpi()
            },
            onDismiss = { upiConfirmVisible = false },
        )
    }
}

/** Icon, heading and hand-over instructions of the cash-requested screen. */
@Composable
private fun CashRequestedSummary(payment: Payment) {
    Icon(
        imageVector = Icons.Default.CheckCircle,
        contentDescription = null,
        tint = MaterialTheme.colorScheme.primary,
        modifier = Modifier.size(48.dp),
    )
    Spacer(Modifier.height(12.dp))
    Text(
        text = "Cash payment requested",
        style = MaterialTheme.typography.titleLarge,
    )
    Spacer(Modifier.height(8.dp))
    Text(
        text = "₹${payment.amount} · ref ${payment.id}",
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Text(
        text = "Pay ₹${payment.amount} at the office. An LA will confirm receipt here.",
        style = MaterialTheme.typography.bodyMedium,
        textAlign = TextAlign.Center,
    )
}

/** Confirm dialog for swapping a cash request for the UPI flow. */
@Composable
private fun CancelAndPayUpiConfirmDialog(
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Pay by UPI Instead?") },
        text = {
            Text("This cancels your cash request and opens your UPI app.")
        },
        confirmButton = {
            Button(
                onClick = onConfirm,
                modifier = Modifier.handCursor(),
            ) {
                Text("Pay by UPI")
            }
        },
        dismissButton = {
            TextButton(
                onClick = onDismiss,
                modifier = Modifier.handCursor(),
            ) {
                Text("Keep")
            }
        },
    )
}

/** Shared cancel confirm used by the cash screen and the fines list. */
@Composable
internal fun CancelCashRequestConfirmDialog(
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Cancel Cash Request?") },
        text = {
            Text("Cancel this cash payment request? The LA will no longer expect cash for these fines.")
        },
        confirmButton = {
            Button(onClick = onConfirm, modifier = Modifier.handCursor()) {
                Text("Cancel request")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, modifier = Modifier.handCursor()) {
                Text("Keep")
            }
        },
    )
}
