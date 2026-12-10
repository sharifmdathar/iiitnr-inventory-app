package com.iiitnr.inventoryapp.ui.components.requests

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.iiitnr.inventoryapp.data.models.ComponentLocation
import com.iiitnr.inventoryapp.ui.components.common.handCursor

@Composable
internal fun RequestLabFilterRow(
    labFilter: ComponentLocation?,
    onLabFilterChange: (ComponentLocation?) -> Unit,
    labOptions: List<ComponentLocation>,
    showMine: Boolean = false,
    onShowMineChange: ((Boolean) -> Unit)? = null,
) {
    val canFilterMine = onShowMineChange != null
    val options: List<ComponentLocation?> = listOf(null) + labOptions
    LazyRow(
        modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
        contentPadding = PaddingValues(0.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
    ) {
        if (canFilterMine) {
            item {
                MineFilterButton(
                    text = "My labs",
                    isSelected = isMyLabsChipSelected(showMine, labFilter),
                    onClick = {
                        onShowMineChange?.invoke(false)
                        onLabFilterChange(null)
                    },
                )
            }
            item {
                MineFilterButton(
                    text = "Mine",
                    isSelected = showMine,
                    onClick = {
                        onShowMineChange?.invoke(true)
                        onLabFilterChange(null)
                    },
                )
            }
            items(labOptions) { lab ->
                MineFilterButton(
                    text = lab.label,
                    isSelected = isLabChipSelected(showMine, labFilter, lab),
                    onClick = {
                        onShowMineChange?.invoke(false)
                        onLabFilterChange(lab)
                    },
                )
            }
        } else {
            items(options) { option ->
                MineFilterButton(
                    text = option?.label ?: "All labs",
                    isSelected = labFilter == option,
                    onClick = { onLabFilterChange(option) },
                )
            }
        }
    }
}

@Composable
private fun MineFilterButton(
    text: String,
    isSelected: Boolean,
    onClick: () -> Unit,
) {
    TextButton(onClick = onClick, modifier = Modifier.handCursor()) {
        Text(
            text = text,
            color =
                if (isSelected) {
                    MaterialTheme.colorScheme.primary
                } else {
                    MaterialTheme.colorScheme.onSurfaceVariant
                },
        )
    }
}
