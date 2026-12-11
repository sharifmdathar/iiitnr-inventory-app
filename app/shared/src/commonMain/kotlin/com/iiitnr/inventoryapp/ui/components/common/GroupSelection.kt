package com.iiitnr.inventoryapp.ui.components.common

import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.material3.TriStateCheckbox
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.state.ToggleableState

internal fun <T> groupToggleState(
    options: List<T>,
    selected: Set<T>,
): ToggleableState {
    val count = options.count { it in selected }
    return when (count) {
        0 -> ToggleableState.Off
        options.size -> ToggleableState.On
        else -> ToggleableState.Indeterminate
    }
}

internal fun <T> toggleGroup(
    options: List<T>,
    selected: Set<T>,
): Set<T> =
    if (groupToggleState(options, selected) == ToggleableState.On) {
        selected - options.toSet()
    } else {
        selected + options.toSet()
    }

@Composable
internal fun SelectAllDropdownItem(
    state: ToggleableState,
    onClick: () -> Unit,
) {
    DropdownMenuItem(
        text = { Text("All") },
        leadingIcon = { TriStateCheckbox(state = state, onClick = null) },
        onClick = onClick,
        modifier = Modifier.handCursor(),
    )
    HorizontalDivider()
}
