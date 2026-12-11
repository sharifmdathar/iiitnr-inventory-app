package com.iiitnr.inventoryapp.ui.components.requests

import com.iiitnr.inventoryapp.data.models.RequestStatus

/** Issuing needs at least one item above zero; the server rejects an empty issue with a 400. */
internal fun canIssueItems(quantities: Map<String, Int>): Boolean = quantities.values.any { it > 0 }

internal fun canReturnItems(quantities: Map<String, Int>): Boolean = quantities.values.any { it > 0 }

/** Only rejecting an APPROVED request needs a reason; faculty reject PENDING without one. */
internal fun requiresRejectionReason(status: RequestStatus): Boolean = status == RequestStatus.APPROVED

internal fun isValidRejectionReason(reason: String): Boolean = reason.trim().isNotEmpty()
