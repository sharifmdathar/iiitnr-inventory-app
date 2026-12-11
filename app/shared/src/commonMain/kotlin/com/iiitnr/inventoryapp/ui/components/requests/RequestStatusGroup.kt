package com.iiitnr.inventoryapp.ui.components.requests

import com.iiitnr.inventoryapp.data.models.Request
import com.iiitnr.inventoryapp.data.models.RequestStatus
import com.iiitnr.inventoryapp.utils.RequestResolution
import com.iiitnr.inventoryapp.utils.requestResolution

enum class RequestFilterOption(
    val label: String,
    val status: RequestStatus?,
) {
    PENDING("Pending", RequestStatus.PENDING),
    APPROVED("Approved", RequestStatus.APPROVED),
    REJECTED("Rejected", RequestStatus.REJECTED),
    ISSUED("Issued", RequestStatus.ISSUED),
    PARTIALLY_ISSUED("Partially Issued", RequestStatus.PARTIALLY_ISSUED),
    RENEWED("Renewed", RequestStatus.RENEWED),
    REQUESTED_RENEW("Renewal Requested", RequestStatus.REQUESTED_RENEW),
    PARTIALLY_RETURNED("Partially Returned", RequestStatus.PARTIALLY_RETURNED),
    RETURNED("Returned", RequestStatus.RETURNED),
    EXPIRED("Expired", RequestStatus.EXPIRED),
    SETTLED("Settled", null),
    FINE_DUE("Fine Due", null),
    ;

    /** Mirrors the badge a card shows, so each card matches exactly the option named on its badge. */
    fun matches(request: Request): Boolean {
        val resolution = requestResolution(request)
        val ended = request.status == RequestStatus.RETURNED || request.status == RequestStatus.EXPIRED
        return when (this) {
            FINE_DUE -> ended && resolution == RequestResolution.FINE_DUE
            SETTLED -> request.status == RequestStatus.EXPIRED && resolution == RequestResolution.RESOLVED
            EXPIRED -> request.status == RequestStatus.EXPIRED && resolution == RequestResolution.NOT_RETURNED
            RETURNED -> request.status == RequestStatus.RETURNED && resolution != RequestResolution.FINE_DUE
            else -> status == request.status
        }
    }
}

data class RequestStatusGroup(
    val title: String,
    val options: List<RequestFilterOption>,
)

val REQUEST_STATUS_GROUPS =
    listOf(
        RequestStatusGroup(
            "Requests",
            listOf(RequestFilterOption.PENDING, RequestFilterOption.APPROVED, RequestFilterOption.REJECTED),
        ),
        RequestStatusGroup(
            "Issued",
            listOf(
                RequestFilterOption.ISSUED,
                RequestFilterOption.PARTIALLY_ISSUED,
                RequestFilterOption.RENEWED,
                RequestFilterOption.REQUESTED_RENEW,
                RequestFilterOption.PARTIALLY_RETURNED,
            ),
        ),
        RequestStatusGroup(
            "Completed",
            listOf(
                RequestFilterOption.RETURNED,
                RequestFilterOption.EXPIRED,
                RequestFilterOption.SETTLED,
                RequestFilterOption.FINE_DUE,
            ),
        ),
    )

/** An empty selection means "all statuses". */
fun matchesStatusFilter(
    filter: Set<RequestFilterOption>,
    request: Request,
): Boolean = filter.isEmpty() || filter.any { it.matches(request) }
