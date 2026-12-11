package com.iiitnr.inventoryapp.ui.components.requests

import com.iiitnr.inventoryapp.data.models.RequestStatus
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class RequestActionRulesTest {
    @Test
    fun cannotIssueWhenThereAreNoItems() {
        assertFalse(canIssueItems(emptyMap()))
    }

    @Test
    fun cannotIssueWhenEveryQuantityIsZero() {
        assertFalse(canIssueItems(mapOf("a" to 0, "b" to 0)))
    }

    @Test
    fun cannotIssueWhenOnlyNegativeQuantitiesRemain() {
        assertFalse(canIssueItems(mapOf("a" to -1, "b" to 0)))
    }

    @Test
    fun canIssueWhenOneItemIsPositive() {
        assertTrue(canIssueItems(mapOf("a" to 0, "b" to 2)))
    }

    @Test
    fun canIssueWhenEveryItemIsPositive() {
        assertTrue(canIssueItems(mapOf("a" to 1, "b" to 3)))
    }

    @Test
    fun cannotReturnWhenThereAreNoItems() {
        assertFalse(canReturnItems(emptyMap()))
    }

    @Test
    fun cannotReturnWhenEveryQuantityIsZero() {
        assertFalse(canReturnItems(mapOf("a" to 0, "b" to 0)))
    }

    @Test
    fun cannotReturnWhenOnlyNegativeQuantitiesRemain() {
        assertFalse(canReturnItems(mapOf("a" to -1, "b" to 0)))
    }

    @Test
    fun canReturnWhenOneItemIsPositive() {
        assertTrue(canReturnItems(mapOf("a" to 0, "b" to 2)))
    }

    @Test
    fun canReturnWhenEveryItemIsPositive() {
        assertTrue(canReturnItems(mapOf("a" to 1, "b" to 3)))
    }

    @Test
    fun rejectingAnApprovedRequestNeedsAReason() {
        assertTrue(requiresRejectionReason(RequestStatus.APPROVED))
    }

    @Test
    fun rejectingAPendingRequestNeedsNoReason() {
        assertFalse(requiresRejectionReason(RequestStatus.PENDING))
    }

    @Test
    fun noOtherStatusNeedsARejectionReason() {
        RequestStatus.entries
            .filter { it != RequestStatus.APPROVED }
            .forEach { status ->
                assertFalse(requiresRejectionReason(status), "$status should not require a reason")
            }
    }

    @Test
    fun blankRejectionReasonsAreInvalid() {
        assertFalse(isValidRejectionReason(""))
        assertFalse(isValidRejectionReason("   "))
        assertFalse(isValidRejectionReason("\n\t"))
    }

    @Test
    fun nonBlankRejectionReasonsAreValid() {
        assertTrue(isValidRejectionReason("Out of stock"))
        assertTrue(isValidRejectionReason("  padded  "))
    }
}
