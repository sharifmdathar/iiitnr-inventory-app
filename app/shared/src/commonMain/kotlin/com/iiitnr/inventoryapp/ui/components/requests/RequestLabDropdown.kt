package com.iiitnr.inventoryapp.ui.components.requests

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.LocalMinimumInteractiveComponentSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.iiitnr.inventoryapp.data.models.ComponentLocation
import com.iiitnr.inventoryapp.ui.components.common.SelectAllDropdownItem
import com.iiitnr.inventoryapp.ui.components.common.groupToggleState
import com.iiitnr.inventoryapp.ui.components.common.handCursor
import com.iiitnr.inventoryapp.ui.components.common.toggleGroup

@Composable
internal fun LabFilterDropdown(
    labFilter: Set<ComponentLocation>,
    onLabFilterChange: (Set<ComponentLocation>) -> Unit,
    labOptions: List<ComponentLocation>,
) {
    var expanded by remember { mutableStateOf(false) }

    Box {
        TextButton(
            onClick = { expanded = true },
            contentPadding = PaddingValues(horizontal = 6.dp),
            modifier = Modifier.handCursor(),
        ) {
            Text(
                text = "Labs",
                style = MaterialTheme.typography.labelLarge,
                maxLines = 1,
                softWrap = false,
                color =
                    if (labFilter.isNotEmpty()) {
                        MaterialTheme.colorScheme.primary
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
            )
            Spacer(Modifier.width(2.dp))
            FilterIndicator(labFilter.size, expanded)
        }
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            modifier = Modifier.widthIn(min = 200.dp),
        ) {
            if (labOptions.isNotEmpty()) {
                SelectAllDropdownItem(
                    state = groupToggleState(labOptions, labFilter),
                    onClick = { onLabFilterChange(toggleGroup(labOptions, labFilter)) },
                )
            }
            labOptions.forEach { lab ->
                DropdownMenuItem(
                    text = { Text(lab.label) },
                    leadingIcon = { Checkbox(checked = lab in labFilter, onCheckedChange = null) },
                    onClick = { onLabFilterChange(toggleLab(labFilter, lab)) },
                    modifier = Modifier.handCursor(),
                )
            }
        }
    }
}

@Composable
internal fun FilterCheckToggle(
    text: String,
    selected: Boolean,
    onSelectedChange: (Boolean) -> Unit,
) {
    TextButton(
        onClick = { onSelectedChange(!selected) },
        contentPadding = PaddingValues(horizontal = 6.dp),
        modifier = Modifier.handCursor(),
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.labelLarge,
            maxLines = 1,
            softWrap = false,
            color =
                if (selected) {
                    MaterialTheme.colorScheme.primary
                } else {
                    MaterialTheme.colorScheme.onSurfaceVariant
                },
        )
        Spacer(Modifier.width(4.dp))
        CompositionLocalProvider(LocalMinimumInteractiveComponentSize provides Dp.Unspecified) {
            Checkbox(checked = selected, onCheckedChange = null)
        }
    }
}
