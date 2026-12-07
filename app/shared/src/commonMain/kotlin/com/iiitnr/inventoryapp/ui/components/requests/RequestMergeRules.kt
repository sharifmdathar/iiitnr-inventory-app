package com.iiitnr.inventoryapp.ui.components.requests

import com.iiitnr.inventoryapp.data.models.Request
import com.iiitnr.inventoryapp.data.models.RequestStatus
import com.iiitnr.inventoryapp.data.models.User
import com.iiitnr.inventoryapp.utils.formatDisplayDate

/**
 * The requests a fresh submission can be merged into: the current user's own
 * PENDING requests, newest first. Anything else the server lists (another
 * user's request, or a faculty inbox) is never a merge target.
 */
internal fun mergeCandidateRequests(
    requests: List<Request>,
    currentUserId: String?,
): List<Request> {
    if (currentUserId == null) return emptyList()
    return requests
        .filter { it.userId == currentUserId && it.status == RequestStatus.PENDING }
        .sortedByDescending { it.createdAt }
}

/** The line shown under a candidate's title: "Guide · 3 item(s) · 1 Feb 2026". */
internal fun mergeCandidateDetails(
    request: Request,
    facultyOptions: List<User>,
): String {
    val facultyName =
        facultyOptions.find { it.id == request.targetFacultyId }?.let { it.name ?: it.email }
    return listOfNotNull(
        facultyName,
        "${request.items.size} item(s)",
        formatDisplayDate(request.createdAt).ifBlank { null },
    ).joinToString(" · ")
}
