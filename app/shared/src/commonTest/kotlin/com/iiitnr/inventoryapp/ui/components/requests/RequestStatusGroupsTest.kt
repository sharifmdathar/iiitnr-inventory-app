package com.iiitnr.inventoryapp.ui.components.requests

import com.iiitnr.inventoryapp.data.models.RequestStatus
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class RequestStatusGroupsTest {
    @Test
    fun everyStatusIsInExactlyOneGroup() {
        assertEquals(RequestStatus.entries.toSet(), REQUEST_STATUS_GROUPS.flatMap { it.statuses }.toSet())
        assertEquals(RequestStatus.entries.size, REQUEST_STATUS_GROUPS.sumOf { it.statuses.size })
    }

    @Test
    fun emptyFilterMatchesEveryStatus() {
        assertTrue(RequestStatus.entries.all { matchesStatusFilter(emptySet(), it) })
    }

    @Test
    fun filterMatchesOnlySelectedStatusesAcrossGroups() {
        val filter = setOf(RequestStatus.PENDING, RequestStatus.ISSUED)
        assertEquals(filter, RequestStatus.entries.filter { matchesStatusFilter(filter, it) }.toSet())
    }
}
