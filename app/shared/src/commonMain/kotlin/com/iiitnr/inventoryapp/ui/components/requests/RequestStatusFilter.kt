package com.iiitnr.inventoryapp.ui.components.requests

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.iiitnr.inventoryapp.ui.components.common.SelectAllDropdownItem
import com.iiitnr.inventoryapp.ui.components.common.groupToggleState
import com.iiitnr.inventoryapp.ui.components.common.handCursor
import com.iiitnr.inventoryapp.ui.components.common.toggleGroup
import com.iiitnr.inventoryapp.ui.theme.inventoryColors

private val FilterButtonPadding = PaddingValues(horizontal = 6.dp)

// Lines the first label up with the search bar's left edge.
internal val FirstFilterButtonPadding = PaddingValues(start = 0.dp, end = 6.dp)

/**
 * One multi-select dropdown per status group on a single, start-aligned line. The selected count
 * replaces the chevron in a same-sized square and Clear stays in place (grey when empty), so
 * nothing shifts or changes width as the selection changes.
 */
@Composable
fun RequestStatusFilterRow(
    statusFilter: Set<RequestFilterOption>,
    onStatusFilterChange: (Set<RequestFilterOption>) -> Unit,
    extraFilterActive: Boolean = false,
    onClearExtraFilters: () -> Unit = {},
    trailingFilters: @Composable RowScope.() -> Unit = {},
) {
    Row(
        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(vertical = 2.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        REQUEST_STATUS_GROUPS.forEachIndexed { index, group ->
            StatusGroupDropdown(
                group = group,
                statusFilter = statusFilter,
                onStatusFilterChange = onStatusFilterChange,
                contentPadding = if (index == 0) FirstFilterButtonPadding else FilterButtonPadding,
            )
        }
        trailingFilters()
        TextButton(
            onClick = {
                onStatusFilterChange(emptySet())
                onClearExtraFilters()
            },
            contentPadding = FilterButtonPadding,
            modifier = Modifier.handCursor(),
        ) {
            Text(
                text = "Clear",
                color =
                    if (statusFilter.isEmpty() && !extraFilterActive) {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    } else {
                        MaterialTheme.colorScheme.primary
                    },
                style = MaterialTheme.typography.labelLarge,
                maxLines = 1,
                softWrap = false,
            )
        }
    }
}

/** Chevron when nothing is selected, otherwise the count in a square of the same size. */
@Composable
internal fun FilterIndicator(
    count: Int,
    expanded: Boolean = false,
) {
    if (count > 0) {
        Box(
            modifier = Modifier.size(18.dp).background(MaterialTheme.colorScheme.primary, RoundedCornerShape(4.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = count.toString(),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onPrimary,
            )
        }
    } else {
        Icon(
            imageVector = if (expanded) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown,
            contentDescription = null,
            modifier = Modifier.size(18.dp),
        )
    }
}

@Composable
private fun StatusGroupDropdown(
    group: RequestStatusGroup,
    statusFilter: Set<RequestFilterOption>,
    onStatusFilterChange: (Set<RequestFilterOption>) -> Unit,
    contentPadding: PaddingValues,
) {
    var expanded by remember { mutableStateOf(false) }
    val selectedCount = group.options.count { it in statusFilter }

    Box {
        TextButton(
            onClick = { expanded = true },
            contentPadding = contentPadding,
            modifier = Modifier.handCursor(),
        ) {
            Text(
                text = group.title,
                style = MaterialTheme.typography.labelLarge,
                maxLines = 1,
                softWrap = false,
                color =
                    if (selectedCount > 0) {
                        MaterialTheme.colorScheme.primary
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
            )
            Spacer(Modifier.width(2.dp))
            FilterIndicator(selectedCount, expanded)
        }
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            modifier = Modifier.widthIn(min = 200.dp),
        ) {
            SelectAllDropdownItem(
                state = groupToggleState(group.options, statusFilter),
                onClick = { onStatusFilterChange(toggleGroup(group.options, statusFilter)) },
            )
            group.options.forEach { status ->
                val checked = status in statusFilter
                DropdownMenuItem(
                    text = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(10.dp).background(filterDotColor(status), CircleShape))
                            Spacer(Modifier.width(8.dp))
                            Text(status.label)
                        }
                    },
                    leadingIcon = { Checkbox(checked = checked, onCheckedChange = null) },
                    onClick = { onStatusFilterChange(if (checked) statusFilter - status else statusFilter + status) },
                    modifier = Modifier.handCursor(),
                )
            }
        }
    }
}

/** Distinct dot per option inside a group, so options are easy to tell apart in the menu. */
@Composable
private fun filterDotColor(option: RequestFilterOption): Color {
    val colors = MaterialTheme.inventoryColors
    return when (option) {
        RequestFilterOption.PENDING -> colors.warning
        RequestFilterOption.APPROVED -> colors.info
        RequestFilterOption.REJECTED -> MaterialTheme.colorScheme.error
        RequestFilterOption.ISSUED -> colors.success
        RequestFilterOption.PARTIALLY_ISSUED -> colors.actionCyan
        RequestFilterOption.RENEWED -> colors.actionPurple
        RequestFilterOption.REQUESTED_RENEW -> colors.warning
        RequestFilterOption.PARTIALLY_RETURNED -> colors.pending
        RequestFilterOption.RETURNED -> colors.neutral
        RequestFilterOption.EXPIRED -> colors.danger
        RequestFilterOption.SETTLED -> colors.neutral
        RequestFilterOption.FINE_DUE -> colors.warning
    }
}
