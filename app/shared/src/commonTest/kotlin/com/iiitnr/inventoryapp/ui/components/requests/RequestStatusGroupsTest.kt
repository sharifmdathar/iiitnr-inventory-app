package com.iiitnr.inventoryapp.ui.components.requests

import androidx.compose.ui.state.ToggleableState
import com.iiitnr.inventoryapp.data.models.Request
import com.iiitnr.inventoryapp.data.models.RequestStatus
import com.iiitnr.inventoryapp.ui.components.common.groupToggleState
import com.iiitnr.inventoryapp.ui.components.common.toggleGroup
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class RequestStatusGroupsTest {
    private val stamp = "2026-01-01T00:00:00Z"

    private fun request(
        id: String,
        status: RequestStatus,
        returnedAt: String? = null,
        fineFinalizedAt: String? = null,
        fineSettledAt: String? = null,
    ) = Request(
        id = id,
        userId = "u",
        targetFacultyId = "f",
        projectTitle = "p",
        status = status,
        createdAt = stamp,
        updatedAt = stamp,
        returnedAt = returnedAt,
        fineFinalizedAt = fineFinalizedAt,
        fineSettledAt = fineSettledAt,
    )

    private val completed =
        listOf(
            request("returned", RequestStatus.RETURNED, returnedAt = stamp),
            request("returnedFine", RequestStatus.RETURNED, returnedAt = stamp, fineFinalizedAt = stamp),
            request("expired", RequestStatus.EXPIRED),
            request("expiredFine", RequestStatus.EXPIRED, returnedAt = stamp, fineFinalizedAt = stamp),
            request("settled", RequestStatus.EXPIRED, returnedAt = stamp),
            request(
                "settledAfterFine",
                RequestStatus.EXPIRED,
                returnedAt = stamp,
                fineFinalizedAt = stamp,
                fineSettledAt = stamp,
            ),
        )

    private fun matching(option: RequestFilterOption) = completed.filter { option.matches(it) }.map { it.id }

    @Test
    fun everyOptionIsInExactlyOneGroup() {
        assertEquals(RequestFilterOption.entries.toSet(), REQUEST_STATUS_GROUPS.flatMap { it.options }.toSet())
        assertEquals(RequestFilterOption.entries.size, REQUEST_STATUS_GROUPS.sumOf { it.options.size })
    }

    @Test
    fun everyStatusBelongsToAnOption() {
        assertEquals(RequestStatus.entries.toSet(), RequestFilterOption.entries.mapNotNull { it.status }.toSet())
    }

    @Test
    fun emptyFilterMatchesEveryRequest() {
        assertTrue(completed.all { matchesStatusFilter(emptySet(), it) })
        assertTrue(RequestStatus.entries.all { matchesStatusFilter(emptySet(), request(it.name, it)) })
    }

    @Test
    fun filterMatchesOnlySelectedOptionsAcrossGroups() {
        val filter = setOf(RequestFilterOption.PENDING, RequestFilterOption.ISSUED)
        val matched = RequestStatus.entries.filter { matchesStatusFilter(filter, request(it.name, it)) }
        assertEquals(listOf(RequestStatus.PENDING, RequestStatus.ISSUED), matched)
    }

    @Test
    fun returnedMatchesOnlyReturnedWithoutAFine() {
        assertEquals(listOf("returned"), matching(RequestFilterOption.RETURNED))
    }

    @Test
    fun expiredMatchesOnlyNeverReturnedRequests() {
        assertEquals(listOf("expired"), matching(RequestFilterOption.EXPIRED))
    }

    @Test
    fun settledMatchesExpiredRequestsThatAreFullyResolved() {
        assertEquals(listOf("settled", "settledAfterFine"), matching(RequestFilterOption.SETTLED))
    }

    @Test
    fun fineDueMatchesReturnedAndExpiredRequestsWithAnUnpaidFine() {
        assertEquals(listOf("returnedFine", "expiredFine"), matching(RequestFilterOption.FINE_DUE))
    }

    @Test
    fun completedAllToggleCoversTheFourCompletedOptions() {
        val options = REQUEST_STATUS_GROUPS.last().options
        assertEquals(4, options.size)
        assertEquals(options.toSet(), toggleGroup(options, emptySet()))
        assertEquals(ToggleableState.On, groupToggleState(options, options.toSet()))
        assertEquals(emptySet(), toggleGroup(options, options.toSet()))
    }
}
