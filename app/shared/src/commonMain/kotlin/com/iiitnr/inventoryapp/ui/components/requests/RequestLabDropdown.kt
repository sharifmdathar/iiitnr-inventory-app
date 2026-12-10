package com.iiitnr.inventoryapp.ui.components.requests

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.iiitnr.inventoryapp.data.models.ComponentLocation
import com.iiitnr.inventoryapp.ui.components.common.handCursor

@Composable
internal fun LabFilterDropdown(
    labFilter: ComponentLocation?,
    onLabFilterChange: (ComponentLocation?) -> Unit,
    labOptions: List<ComponentLocation>,
    showMine: Boolean,
    onShowMineChange: ((Boolean) -> Unit)?,
) {
    var expanded by remember { mutableStateOf(false) }
    val isActive = isLabFilterActive(showMine, labFilter)

    fun select(
        mine: Boolean,
        lab: ComponentLocation?,
    ) {
        onShowMineChange?.invoke(mine)
        onLabFilterChange(lab)
        expanded = false
    }

    Box {
        TextButton(
            onClick = { expanded = true },
            contentPadding = PaddingValues(horizontal = 6.dp),
            modifier = Modifier.handCursor(),
        ) {
            Text(
                text = labFilterButtonTitle(showMine, labFilter),
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                softWrap = false,
                color =
                    if (isActive) {
                        MaterialTheme.colorScheme.primary
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
            )
            Spacer(Modifier.width(2.dp))
            Icon(Icons.Filled.KeyboardArrowDown, contentDescription = null, modifier = Modifier.size(18.dp))
        }
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            modifier = Modifier.widthIn(min = 200.dp),
        ) {
            if (onShowMineChange != null) {
                LabMenuItem("My labs", isMyLabsChipSelected(showMine, labFilter)) { select(false, null) }
                LabMenuItem("Mine", showMine) { select(true, null) }
            } else {
                LabMenuItem("All labs", isMyLabsChipSelected(showMine, labFilter)) { select(false, null) }
            }
            if (labOptions.isNotEmpty()) HorizontalDivider()
            labOptions.forEach { lab ->
                LabMenuItem(lab.label, isLabChipSelected(showMine, labFilter, lab)) { select(false, lab) }
            }
        }
    }
}

@Composable
private fun LabMenuItem(
    text: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    DropdownMenuItem(
        text = { Text(text) },
        leadingIcon = { RadioButton(selected = selected, onClick = null) },
        onClick = onClick,
        modifier = Modifier.handCursor(),
    )
}
