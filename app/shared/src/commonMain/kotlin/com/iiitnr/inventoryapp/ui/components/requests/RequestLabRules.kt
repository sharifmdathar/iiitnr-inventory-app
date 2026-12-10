package com.iiitnr.inventoryapp.ui.components.requests

import com.iiitnr.inventoryapp.data.models.ComponentLocation
import com.iiitnr.inventoryapp.data.models.Request
import com.iiitnr.inventoryapp.data.models.RequestStatus
import com.iiitnr.inventoryapp.data.models.User
import com.iiitnr.inventoryapp.data.models.UserRole

/**
 * Lab filter options shown on the Requests screen. Returns empty while the user
 * is still loading or when an LA handles at most one lab (already scoped).
 */
fun visibleRequestLabsForUser(user: User?): List<ComponentLocation> {
    if (user == null) return emptyList()
    val labs =
        if (user.role == UserRole.LA) {
            ComponentLocation.entries.filter { location ->
                user.labs.any { ComponentLocation.fromRaw(it) == location }
            }
        } else {
            ComponentLocation.entries
        }
    return if (labs.size > 1) labs else emptyList()
}

fun isMyLabsChipSelected(
    showMine: Boolean,
    labFilter: ComponentLocation?,
): Boolean = !showMine && labFilter == null

fun isLabChipSelected(
    showMine: Boolean,
    labFilter: ComponentLocation?,
    lab: ComponentLocation,
): Boolean = !showMine && labFilter == lab

fun isLabFilterActive(
    showMine: Boolean,
    labFilter: ComponentLocation?,
): Boolean = showMine || labFilter != null

fun labFilterButtonTitle(
    showMine: Boolean,
    labFilter: ComponentLocation?,
): String =
    when {
        showMine -> "Mine"
        labFilter != null -> labFilter.label
        else -> "Labs"
    }

/** Filters requests by status, lab, and free-text query across titles, users, and items. */
fun filterRequests(
    requests: List<Request>,
    searchQuery: String,
    statusFilter: Set<RequestStatus>,
    labFilter: ComponentLocation?,
): List<Request> {
    val query = searchQuery.trim()
    return requests.filter { request ->
        val matchesStatus = matchesStatusFilter(statusFilter, request.status)
        val matchesLab = labFilter?.let { lab -> ComponentLocation.fromRaw(request.lab) == lab } ?: true
        val textMatches =
            listOfNotNull(
                request.projectTitle,
                request.user?.name,
                request.user?.email,
                request.targetFaculty?.name,
                request.targetFaculty?.email,
            ).any { it.contains(query, ignoreCase = true) }
        val itemMatches = request.items.any { it.component?.name?.contains(query, ignoreCase = true) == true }

        matchesStatus && matchesLab && (query.isBlank() || textMatches || itemMatches)
    }
}
