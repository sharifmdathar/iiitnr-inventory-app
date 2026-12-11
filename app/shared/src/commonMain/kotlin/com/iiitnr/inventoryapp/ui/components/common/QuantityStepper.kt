package com.iiitnr.inventoryapp.ui.components.common

import androidx.compose.foundation.layout.Row
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight

/** Horizontal `-  N  +` stepper clamped to [minValue]..[maxValue]. */
@Composable
fun QuantityStepper(
    value: Int,
    maxValue: Int,
    onValueChange: (Int) -> Unit,
    modifier: Modifier = Modifier,
    minValue: Int = 0,
) {
    Row(modifier = modifier, verticalAlignment = Alignment.CenterVertically) {
        TooltipIconButton(
            tooltip = "Decrease quantity",
            onClick = { onValueChange((value - 1).coerceAtLeast(minValue)) },
            enabled = value > minValue,
        ) {
            Icon(
                Icons.Default.Remove,
                contentDescription = "Decrease quantity",
            )
        }
        Text(
            text = value.toString(),
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.primary,
        )
        TooltipIconButton(
            tooltip = "Increase quantity",
            onClick = { onValueChange((value + 1).coerceAtMost(maxValue)) },
            enabled = value < maxValue,
        ) {
            Icon(
                Icons.Default.Add,
                contentDescription = "Increase quantity",
            )
        }
    }
}
