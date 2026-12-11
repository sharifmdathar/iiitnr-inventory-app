package com.iiitnr.inventoryapp.ui.components.components

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.ui.unit.dp
import com.iiitnr.inventoryapp.data.models.ComponentCategory
import com.iiitnr.inventoryapp.data.models.ComponentLocation
import com.iiitnr.inventoryapp.ui.components.common.SelectAllDropdownItem
import com.iiitnr.inventoryapp.ui.components.common.groupToggleState
import com.iiitnr.inventoryapp.ui.components.common.handCursor
import com.iiitnr.inventoryapp.ui.components.common.toggleGroup
import com.iiitnr.inventoryapp.ui.components.requests.FilterCheckToggle
import com.iiitnr.inventoryapp.ui.components.requests.FilterIndicator
import com.iiitnr.inventoryapp.ui.components.requests.FirstFilterButtonPadding
import com.iiitnr.inventoryapp.ui.components.requests.LabFilterDropdown

@Composable
fun ComponentFilterBar(
    categoryFilter: Set<String>,
    onCategoryFilterChange: (Set<String>) -> Unit,
    labFilter: Set<ComponentLocation>,
    onLabFilterChange: (Set<ComponentLocation>) -> Unit,
    labOptions: List<ComponentLocation>,
    myLabsOnly: Boolean,
    onMyLabsOnlyChange: ((Boolean) -> Unit)?,
) {
    val anyActive = categoryFilter.isNotEmpty() || labFilter.isNotEmpty() || myLabsOnly
    Row(
        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(vertical = 2.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CategoryFilterDropdown(selected = categoryFilter, onSelectedChange = onCategoryFilterChange)
        LabFilterDropdown(labFilter = labFilter, onLabFilterChange = onLabFilterChange, labOptions = labOptions)
        if (onMyLabsOnlyChange != null) {
            FilterCheckToggle(text = "My labs", selected = myLabsOnly, onSelectedChange = onMyLabsOnlyChange)
        }
        TextButton(
            onClick = {
                onCategoryFilterChange(emptySet())
                onLabFilterChange(emptySet())
                onMyLabsOnlyChange?.invoke(false)
            },
            contentPadding = PaddingValues(horizontal = 6.dp),
            modifier = Modifier.handCursor(),
        ) {
            Text(
                text = "Clear",
                color =
                    if (anyActive) {
                        MaterialTheme.colorScheme.primary
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
                style = MaterialTheme.typography.labelLarge,
                maxLines = 1,
                softWrap = false,
            )
        }
    }
}

@Composable
private fun CategoryFilterDropdown(
    selected: Set<String>,
    onSelectedChange: (Set<String>) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        TextButton(
            onClick = { expanded = true },
            contentPadding = FirstFilterButtonPadding,
            modifier = Modifier.handCursor(),
        ) {
            Text(
                text = "Category",
                style = MaterialTheme.typography.labelLarge,
                maxLines = 1,
                softWrap = false,
                color =
                    if (selected.isNotEmpty()) {
                        MaterialTheme.colorScheme.primary
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
            )
            Spacer(Modifier.width(2.dp))
            FilterIndicator(selected.size, expanded)
        }
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            modifier = Modifier.widthIn(min = 200.dp),
        ) {
            if (ComponentCategory.labels.isNotEmpty()) {
                SelectAllDropdownItem(
                    state = groupToggleState(ComponentCategory.labels, selected),
                    onClick = { onSelectedChange(toggleGroup(ComponentCategory.labels, selected)) },
                )
            }
            ComponentCategory.labels.forEach { label ->
                val checked = label in selected
                DropdownMenuItem(
                    text = { Text(label) },
                    leadingIcon = { Checkbox(checked = checked, onCheckedChange = null) },
                    onClick = { onSelectedChange(if (checked) selected - label else selected + label) },
                    modifier = Modifier.handCursor(),
                )
            }
        }
    }
}
