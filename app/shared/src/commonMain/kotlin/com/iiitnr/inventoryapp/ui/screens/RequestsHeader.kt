package com.iiitnr.inventoryapp.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.iiitnr.inventoryapp.data.models.ComponentLocation
import com.iiitnr.inventoryapp.ui.components.common.SearchBar
import com.iiitnr.inventoryapp.ui.components.common.WideContentWidth
import com.iiitnr.inventoryapp.ui.components.requests.FilterCheckToggle
import com.iiitnr.inventoryapp.ui.components.requests.LabFilterDropdown
import com.iiitnr.inventoryapp.ui.components.requests.RequestFilterOption
import com.iiitnr.inventoryapp.ui.components.requests.RequestStatusFilterRow

/** Search + status filters, centred and capped above a divider. */
@Composable
internal fun RequestsHeader(
    searchQuery: String,
    onSearchQueryChange: (String) -> Unit,
    statusFilter: Set<RequestFilterOption>,
    onStatusFilterChange: (Set<RequestFilterOption>) -> Unit,
    labFilter: Set<ComponentLocation> = emptySet(),
    onLabFilterChange: (Set<ComponentLocation>) -> Unit = {},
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
                extraFilterActive = labFilter.isNotEmpty() || showMine,
                onClearExtraFilters = {
                    onShowMineChange?.invoke(false)
                    onLabFilterChange(emptySet())
                },
            ) {
                if (labOptions.isNotEmpty()) {
                    LabFilterDropdown(
                        labFilter = labFilter,
                        onLabFilterChange = onLabFilterChange,
                        labOptions = labOptions,
                    )
                }
                if (onShowMineChange != null) {
                    FilterCheckToggle(text = "My requests", selected = showMine, onSelectedChange = onShowMineChange)
                }
            }
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
    }
}
