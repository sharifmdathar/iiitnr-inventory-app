package com.iiitnr.inventoryapp.utils

import com.iiitnr.inventoryapp.data.models.Request

/**
 * How an ended request actually stands, derived from its lifecycle
 * timestamps. A single status like EXPIRED covers several very different
 * outcomes (never returned, returned with a fine still due, fully settled);
 * this separates them for display.
 */
enum class RequestResolution {
    /** The items were never returned. */
    NOT_RETURNED,

    /** Returned, but a finalized fine is still unpaid. */
    FINE_DUE,

    /** Returned and fully settled: nothing outstanding. */
    RESOLVED,
}

fun requestResolution(request: Request): RequestResolution =
    when {
        request.returnedAt == null -> RequestResolution.NOT_RETURNED
        request.fineFinalizedAt != null && request.fineSettledAt == null -> RequestResolution.FINE_DUE
        else -> RequestResolution.RESOLVED
    }
