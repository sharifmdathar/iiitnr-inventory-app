package com.iiitnr.inventoryapp.ui.components.requests

import com.iiitnr.inventoryapp.data.models.Request
import com.iiitnr.inventoryapp.data.models.RequestItem
import com.iiitnr.inventoryapp.data.models.RequestStatus

internal fun requestPeopleLine(request: Request): String? {
    val student = request.user?.name?.takeIf { it.isNotBlank() }
    val faculty = request.targetFaculty?.name?.takeIf { it.isNotBlank() }
    return if (student != null && faculty != null) "$student ← $faculty" else student ?: faculty
}

internal fun returnSummary(item: RequestItem): String =
    buildString {
        append("Borrowed: ${item.fulfilledQuantity} • Returned: ${item.returnedQuantity}")
        if (item.consumedQuantity > 0) append(" • Consumed: ${item.consumedQuantity}")
        if (item.lostQuantity > 0) append(" • Lost: ${item.lostQuantity}")
    }

internal fun issueSummary(item: RequestItem): String =
    buildString {
        append("Requested: ${item.quantity}")
        if (item.fulfilledQuantity > 0) append(" • Issued: ${item.fulfilledQuantity}")
    }

private val PRE_ISSUE_STATUSES = setOf(RequestStatus.PENDING, RequestStatus.APPROVED, RequestStatus.REJECTED)

internal fun itemQuantityLabel(
    status: RequestStatus,
    item: RequestItem,
): String {
    val issuedLabel = "${item.fulfilledQuantity}/${item.quantity} issued"
    return when {
        item.fulfilledQuantity == 0 && status in PRE_ISSUE_STATUSES -> "${item.quantity} requested"
        item.fulfilledQuantity == 0 -> issuedLabel
        status == RequestStatus.PARTIALLY_ISSUED && item.settledQuantity == 0 -> issuedLabel
        item.fulfilledQuantity < item.quantity && item.settledQuantity == 0 -> issuedLabel
        item.consumedQuantity > 0 || item.lostQuantity > 0 ->
            "${item.settledQuantity}/${item.fulfilledQuantity} settled"
        else -> "${item.returnedQuantity}/${item.fulfilledQuantity} returned"
    }
}
