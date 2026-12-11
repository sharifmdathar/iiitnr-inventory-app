package com.iiitnr.inventoryapp.ui.components.requests

import com.iiitnr.inventoryapp.data.models.RequestItem
import com.iiitnr.inventoryapp.data.models.RequestStatus
import kotlin.test.Test
import kotlin.test.assertEquals

class RequestItemQuantityLabelTest {
    private fun item(
        quantity: Int,
        fulfilled: Int,
        returned: Int,
        consumed: Int,
        lost: Int,
    ) = RequestItem(
        id = "i",
        quantity = quantity,
        fulfilledQuantity = fulfilled,
        returnedQuantity = returned,
        consumedQuantity = consumed,
        lostQuantity = lost,
    )

    @Test
    fun pendingShowsRequestedQuantity() {
        assertEquals("5 requested", itemQuantityLabel(RequestStatus.PENDING, item(5, 0, 0, 0, 0)))
    }

    @Test
    fun approvedShowsRequestedQuantity() {
        assertEquals("5 requested", itemQuantityLabel(RequestStatus.APPROVED, item(5, 0, 0, 0, 0)))
    }

    @Test
    fun rejectedShowsRequestedQuantity() {
        assertEquals("2 requested", itemQuantityLabel(RequestStatus.REJECTED, item(2, 0, 0, 0, 0)))
    }

    @Test
    fun partiallyIssuedWithNothingSettledShowsIssued() {
        assertEquals("2/5 issued", itemQuantityLabel(RequestStatus.PARTIALLY_ISSUED, item(5, 2, 0, 0, 0)))
    }

    @Test
    fun skippedItemOnIssuedRequestShowsZeroIssued() {
        assertEquals("0/1 issued", itemQuantityLabel(RequestStatus.ISSUED, item(1, 0, 0, 0, 0)))
    }

    @Test
    fun skippedItemOnReturnedRequestShowsZeroIssued() {
        assertEquals("0/1 issued", itemQuantityLabel(RequestStatus.RETURNED, item(1, 0, 0, 0, 0)))
    }

    @Test
    fun fullyIssuedShowsReturnedCount() {
        assertEquals("0/1 returned", itemQuantityLabel(RequestStatus.ISSUED, item(1, 1, 0, 0, 0)))
    }

    @Test
    fun partiallyReturnedShowsReturnedCount() {
        assertEquals("3/5 returned", itemQuantityLabel(RequestStatus.PARTIALLY_RETURNED, item(5, 5, 3, 0, 0)))
    }

    @Test
    fun returnedShowsAllReturned() {
        assertEquals("5/5 returned", itemQuantityLabel(RequestStatus.RETURNED, item(5, 5, 5, 0, 0)))
    }

    @Test
    fun returnedWithConsumedShowsSettled() {
        assertEquals("5/5 settled", itemQuantityLabel(RequestStatus.RETURNED, item(5, 5, 3, 2, 0)))
    }

    @Test
    fun partiallySettledWithLostShowsSettled() {
        assertEquals("2/5 settled", itemQuantityLabel(RequestStatus.PARTIALLY_RETURNED, item(5, 5, 1, 0, 1)))
    }

    @Test
    fun partialIssueWithReturnsShowsReturned() {
        assertEquals("1/3 returned", itemQuantityLabel(RequestStatus.PARTIALLY_ISSUED, item(5, 3, 1, 0, 0)))
    }
}
