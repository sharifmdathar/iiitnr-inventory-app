package com.iiitnr.inventoryapp.ui.components.requests

import androidx.compose.ui.state.ToggleableState
import com.iiitnr.inventoryapp.ui.components.common.groupToggleState
import com.iiitnr.inventoryapp.ui.components.common.toggleGroup
import kotlin.test.Test
import kotlin.test.assertEquals

class RequestGroupSelectionTest {
    private val group = REQUEST_STATUS_GROUPS[0].options
    private val other = REQUEST_STATUS_GROUPS[1].options

    @Test
    fun stateIsOffWhenNothingInGroupIsSelected() {
        assertEquals(ToggleableState.Off, groupToggleState(group, emptySet()))
        assertEquals(ToggleableState.Off, groupToggleState(group, other.toSet()))
    }

    @Test
    fun stateIsIndeterminateWhenPartOfGroupIsSelected() {
        assertEquals(ToggleableState.Indeterminate, groupToggleState(group, setOf(RequestFilterOption.PENDING)))
    }

    @Test
    fun stateIsOnWhenWholeGroupIsSelected() {
        assertEquals(ToggleableState.On, groupToggleState(group, group.toSet()))
    }

    @Test
    fun togglingFromNoneSelectsWholeGroup() {
        assertEquals(group.toSet(), toggleGroup(group, emptySet()))
    }

    @Test
    fun togglingFromPartialSelectsWholeGroupAndKeepsOtherGroups() {
        val selected = setOf(RequestFilterOption.PENDING, RequestFilterOption.ISSUED)
        assertEquals(group.toSet() + RequestFilterOption.ISSUED, toggleGroup(group, selected))
    }

    @Test
    fun togglingWhenAllSelectedClearsOnlyThisGroup() {
        val selected = group.toSet() + RequestFilterOption.ISSUED
        assertEquals(setOf(RequestFilterOption.ISSUED), toggleGroup(group, selected))
    }

    @Test
    fun emptyOptionsAreOff() {
        assertEquals(ToggleableState.Off, groupToggleState(emptyList<RequestFilterOption>(), emptySet()))
    }
}
