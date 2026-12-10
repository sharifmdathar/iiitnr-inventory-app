package com.iiitnr.inventoryapp.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.iiitnr.inventoryapp.data.models.ComponentLocation
import com.iiitnr.inventoryapp.data.models.RequestStatus
import com.iiitnr.inventoryapp.ui.components.common.SearchBar
import com.iiitnr.inventoryapp.ui.components.common.WideContentWidth
import com.iiitnr.inventoryapp.ui.components.common.handCursor
import com.iiitnr.inventoryapp.ui.components.requests.RequestLabFilterRow
import com.iiitnr.inventoryapp.utils.requestStatusDisplayLabel

/** Search + status filters, centred and capped above a divider. */
@Composable
internal fun RequestsHeader(
    searchQuery: String,
    onSearchQueryChange: (String) -> Unit,
    statusFilter: RequestStatus?,
    onStatusFilterChange: (RequestStatus?) -> Unit,
    labFilter: ComponentLocation? = null,
    onLabFilterChange: (ComponentLocation?) -> Unit = {},
    labOptions: List<ComponentLocation> = emptyList(),
    showMine: Boolean = false,
    onShowMineChange: ((Boolean) -> Unit)? = null,
) {
    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            modifier =
                Modifier
                    .widthIn(max = WideContentWidth)
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            SearchBar(
                searchQuery = searchQuery,
                onSearchQueryChange = onSearchQueryChange,
                placeholder = "Search requests...",
                modifier = Modifier.fillMaxWidth(),
            )

            RequestStatusFilterRow(
                statusFilter = statusFilter,
                onStatusFilterChange = onStatusFilterChange,
            )

            if (labOptions.isNotEmpty() || onShowMineChange != null) {
                RequestLabFilterRow(
                    labFilter = labFilter,
                    onLabFilterChange = onLabFilterChange,
                    labOptions = labOptions,
                    showMine = showMine,
                    onShowMineChange = onShowMineChange,
                )
            }
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
    }
}

@Composable
private fun RequestStatusFilterRow(
    statusFilter: RequestStatus?,
    onStatusFilterChange: (RequestStatus?) -> Unit,
) {
    LazyRow(
        modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
        contentPadding = PaddingValues(0.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
    ) {
        items(REQUEST_STATUS_OPTIONS) { option ->
            val isSelected = statusFilter == option
            TextButton(
                onClick = { onStatusFilterChange(option) },
                modifier = Modifier.handCursor(),
            ) {
                Text(
                    text = if (option != null) requestStatusDisplayLabel(option) else "All",
                    color =
                        if (isSelected) {
                            MaterialTheme.colorScheme.primary
                        } else {
                            MaterialTheme.colorScheme.onSurfaceVariant
                        },
                )
            }
        }
    }
}

private val REQUEST_STATUS_OPTIONS: List<RequestStatus?> = listOf(null) + RequestStatus.entries
