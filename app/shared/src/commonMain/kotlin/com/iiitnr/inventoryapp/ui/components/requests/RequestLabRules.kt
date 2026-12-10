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

fun toggleLab(
    selected: Set<ComponentLocation>,
    lab: ComponentLocation,
): Set<ComponentLocation> = if (lab in selected) selected - lab else selected + lab

/** Filters requests by status, lab, and free-text query across titles, users, and items. */
fun filterRequests(
    requests: List<Request>,
    searchQuery: String,
    statusFilter: Set<RequestStatus>,
    labFilter: Set<ComponentLocation>,
): List<Request> {
    val query = searchQuery.trim()
    return requests.filter { request ->
        val matchesStatus = matchesStatusFilter(statusFilter, request.status)
        val matchesLab = labFilter.isEmpty() || ComponentLocation.fromRaw(request.lab) in labFilter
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
