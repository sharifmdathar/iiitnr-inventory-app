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
import com.iiitnr.inventoryapp.data.models.RequestStatus
import com.iiitnr.inventoryapp.ui.components.common.handCursor
import com.iiitnr.inventoryapp.ui.theme.inventoryColors
import com.iiitnr.inventoryapp.utils.requestStatusDisplayLabel

private val FilterButtonPadding = PaddingValues(horizontal = 6.dp)

// Lines the first label up with the search bar's left edge.
private val FirstFilterButtonPadding = PaddingValues(start = 0.dp, end = 6.dp)

/**
 * One multi-select dropdown per status group on a single, start-aligned line. The selected count
 * replaces the chevron in a same-sized square and Clear stays in place (grey when empty), so
 * nothing shifts or changes width as the selection changes.
 */
@Composable
fun RequestStatusFilterRow(
    statusFilter: Set<RequestStatus>,
    onStatusFilterChange: (Set<RequestStatus>) -> Unit,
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
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                softWrap = false,
            )
        }
    }
}

/** Chevron when nothing is selected, otherwise the count in a square of the same size. */
@Composable
internal fun FilterIndicator(count: Int) {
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
        Icon(Icons.Filled.KeyboardArrowDown, contentDescription = null, modifier = Modifier.size(18.dp))
    }
}

@Composable
private fun StatusGroupDropdown(
    group: RequestStatusGroup,
    statusFilter: Set<RequestStatus>,
    onStatusFilterChange: (Set<RequestStatus>) -> Unit,
    contentPadding: PaddingValues,
) {
    var expanded by remember { mutableStateOf(false) }
    val selectedCount = group.statuses.count { it in statusFilter }

    Box {
        TextButton(
            onClick = { expanded = true },
            contentPadding = contentPadding,
            modifier = Modifier.handCursor(),
        ) {
            Text(
                text = group.title,
                style = MaterialTheme.typography.labelMedium,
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
            FilterIndicator(selectedCount)
        }
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            modifier = Modifier.widthIn(min = 200.dp),
        ) {
            group.statuses.forEach { status ->
                val checked = status in statusFilter
                DropdownMenuItem(
                    text = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(10.dp).background(filterDotColor(status), CircleShape))
                            Spacer(Modifier.width(8.dp))
                            Text(requestStatusDisplayLabel(status))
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

/** Distinct dot per status inside a group, so options are easy to tell apart in the menu. */
@Composable
private fun filterDotColor(status: RequestStatus): Color {
    val colors = MaterialTheme.inventoryColors
    return when (status) {
        RequestStatus.PENDING -> colors.warning
        RequestStatus.APPROVED -> colors.info
        RequestStatus.REJECTED -> colors.danger
        RequestStatus.ISSUED -> colors.success
        RequestStatus.PARTIALLY_ISSUED -> colors.actionCyan
        RequestStatus.RENEWED -> colors.actionPurple
        RequestStatus.REQUESTED_RENEW -> colors.warning
        RequestStatus.PARTIALLY_RETURNED -> colors.pending
        RequestStatus.RETURNED -> colors.neutral
        RequestStatus.EXPIRED -> colors.danger
    }
}
