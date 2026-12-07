package com.iiitnr.inventoryapp.utils

import com.iiitnr.inventoryapp.data.models.Request
import com.iiitnr.inventoryapp.data.models.RequestStatus
import kotlin.test.Test
import kotlin.test.assertEquals

class RequestResolutionTest {
    @Test
    fun expiredWithoutReturnIsNotReturned() {
        val request = request(status = RequestStatus.EXPIRED, returnedAt = null)

        assertEquals(RequestResolution.NOT_RETURNED, requestResolution(request))
    }

    @Test
    fun activeLoanIsNotReturned() {
        val request = request(status = RequestStatus.ISSUED, returnedAt = null)

        assertEquals(RequestResolution.NOT_RETURNED, requestResolution(request))
    }

    @Test
    fun returnedWithFinalizedUnsettledFineIsFineDue() {
        val request =
            request(
                status = RequestStatus.EXPIRED,
                returnedAt = "2026-03-01T00:00:00Z",
                fineFinalizedAt = "2026-03-01T00:00:00Z",
                fineSettledAt = null,
            )

        assertEquals(RequestResolution.FINE_DUE, requestResolution(request))
    }

    @Test
    fun returnedAndSettledIsResolved() {
        val request =
            request(
                status = RequestStatus.RETURNED,
                returnedAt = "2026-03-01T00:00:00Z",
                fineFinalizedAt = "2026-03-01T00:00:00Z",
                fineSettledAt = "2026-03-05T00:00:00Z",
            )

        assertEquals(RequestResolution.RESOLVED, requestResolution(request))
    }

    @Test
    fun returnedWithZeroFineIsResolved() {
        // No fineFinalizedAt means the fee was never frozen: there is nothing
        // left to pay, so the request is fully resolved.
        val request =
            request(
                status = RequestStatus.RETURNED,
                returnedAt = "2026-03-01T00:00:00Z",
                fineFinalizedAt = null,
                fineSettledAt = null,
            )

        assertEquals(RequestResolution.RESOLVED, requestResolution(request))
    }

    private fun request(
        status: RequestStatus,
        returnedAt: String?,
        fineFinalizedAt: String? = null,
        fineSettledAt: String? = null,
    ) = Request(
        id = "req-1",
        userId = "student-1",
        targetFacultyId = "faculty-1",
        projectTitle = "IoT weather station",
        status = status,
        createdAt = "2026-02-01T00:00:00Z",
        updatedAt = "2026-02-01T00:00:00Z",
        returnedAt = returnedAt,
        fineFinalizedAt = fineFinalizedAt,
        fineSettledAt = fineSettledAt,
    )
}
