package com.iiitnr.inventoryapp.ui.screens.payment

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.iiitnr.inventoryapp.ui.components.common.handCursor

/**
 * First step of the payment flow when both methods are available: one option
 * per method with a one-line explanation. Cash-only deployments skip this
 * entirely (the ViewModel goes straight to the cash path).
 */
@Composable
fun MethodChooserContent(
    onPayUpi: () -> Unit,
    onPayCash: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Text(
            text = "How would you like to pay?",
            style = MaterialTheme.typography.titleLarge,
        )
        Spacer(Modifier.height(16.dp))
        MethodOptionCard(
            title = "Pay by UPI",
            description = "Opens your UPI app",
            onClick = onPayUpi,
        )
        Spacer(Modifier.height(12.dp))
        MethodOptionCard(
            title = "Pay cash at the office",
            description = "An LA confirms receipt when you hand over the cash",
            onClick = onPayCash,
        )
    }
}

@Composable
private fun MethodOptionCard(
    title: String,
    description: String,
    onClick: () -> Unit,
) {
    Card(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().handCursor(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(modifier = Modifier.fillMaxWidth().padding(16.dp)) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.primary,
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = description,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
