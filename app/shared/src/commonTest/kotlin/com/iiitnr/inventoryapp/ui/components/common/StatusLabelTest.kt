package com.iiitnr.inventoryapp.ui.components.common

import com.iiitnr.inventoryapp.data.models.RequestStatus
import com.iiitnr.inventoryapp.utils.RequestResolution
import kotlin.test.Test
import kotlin.test.assertEquals

class StatusLabelTest {
    @Test
    fun statusLabelFormatsKnownRequestStatuses() {
        assertEquals("Pending", requestStatusLabel(RequestStatus.PENDING))
        assertEquals("Approved", requestStatusLabel(RequestStatus.APPROVED))
        assertEquals("Issued", requestStatusLabel(RequestStatus.ISSUED))
        assertEquals("Returned", requestStatusLabel(RequestStatus.RETURNED))
        assertEquals("Renewed", requestStatusLabel(RequestStatus.RENEWED))
        assertEquals("Expired", requestStatusLabel(RequestStatus.EXPIRED))
    }

    @Test
    fun statusLabelUsesSpecialRenewalCopy() {
        assertEquals("Renewal Requested", requestStatusLabel(RequestStatus.REQUESTED_RENEW))
    }

    @Test
    fun endedRequestsLabelHowTheyEnded() {
        assertEquals(
            "Expired · not returned",
            requestStatusLabel(RequestStatus.EXPIRED, RequestResolution.NOT_RETURNED),
        )
        assertEquals(
            "Expired · fine due",
            requestStatusLabel(RequestStatus.EXPIRED, RequestResolution.FINE_DUE),
        )
        assertEquals(
            "Expired · resolved",
            requestStatusLabel(RequestStatus.EXPIRED, RequestResolution.RESOLVED),
        )
        assertEquals(
            "Returned · fine due",
            requestStatusLabel(RequestStatus.RETURNED, RequestResolution.FINE_DUE),
        )
        assertEquals("Returned", requestStatusLabel(RequestStatus.RETURNED, RequestResolution.RESOLVED))
    }

    @Test
    fun otherStatusesIgnoreTheResolution() {
        assertEquals("Issued", requestStatusLabel(RequestStatus.ISSUED, RequestResolution.NOT_RETURNED))
        assertEquals("Pending", requestStatusLabel(RequestStatus.PENDING, RequestResolution.RESOLVED))
    }
}
