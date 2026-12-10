package com.iiitnr.inventoryapp.ui.components.requests

import com.iiitnr.inventoryapp.data.models.RequestStatus

data class RequestStatusGroup(
    val title: String,
    val statuses: List<RequestStatus>,
)

val REQUEST_STATUS_GROUPS =
    listOf(
        RequestStatusGroup(
            "Requests",
            listOf(RequestStatus.PENDING, RequestStatus.APPROVED, RequestStatus.REJECTED),
        ),
        RequestStatusGroup(
            "Issued",
            listOf(
                RequestStatus.ISSUED,
                RequestStatus.PARTIALLY_ISSUED,
                RequestStatus.RENEWED,
                RequestStatus.REQUESTED_RENEW,
                RequestStatus.PARTIALLY_RETURNED,
            ),
        ),
        RequestStatusGroup(
            "Completed",
            listOf(RequestStatus.RETURNED, RequestStatus.EXPIRED),
        ),
    )

/** An empty selection means "all statuses". */
fun matchesStatusFilter(
    filter: Set<RequestStatus>,
    status: RequestStatus,
): Boolean = filter.isEmpty() || status in filter
