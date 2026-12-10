package com.iiitnr.inventoryapp.ui.components.components

import com.iiitnr.inventoryapp.data.models.Component
import com.iiitnr.inventoryapp.data.models.ComponentLocation
import com.iiitnr.inventoryapp.data.models.User
import com.iiitnr.inventoryapp.data.models.UserRole

fun allCatalogLocationLabels(): List<String> = ComponentLocation.labels

/** Lab labels a user may create or edit components in (empty for non-staff). */
fun manageableLocationLabels(user: User?): List<String> =
    when (user?.role) {
        UserRole.ADMIN -> ComponentLocation.labels
        UserRole.LA ->
            ComponentLocation.entries
                .filter { location -> user.labs.any { ComponentLocation.fromRaw(it) == location } }
                .map { it.label }

        else -> emptyList()
    }

/** True when [user] is allowed to edit or delete [component]. */
fun canUserManageComponent(
    user: User?,
    component: Component,
): Boolean =
    when (user?.role) {
        UserRole.ADMIN -> true
        UserRole.LA -> {
            val lab = ComponentLocation.fromRaw(component.location) ?: return false
            user.labs.any { ComponentLocation.fromRaw(it) == lab }
        }

        else -> false
    }

/** Validates a component's lab before create/edit submission; returns an error message or null. */
fun validateComponentLocation(
    location: String?,
    user: User?,
): String? {
    val parsed = ComponentLocation.fromRaw(location)
    return when {
        parsed == null -> "Please select a lab location"
        user?.role == UserRole.LA && user.labs.none { ComponentLocation.fromRaw(it) == parsed } ->
            "You can only manage components in your assigned labs"

        else -> null
    }
}

/** True when [location] in the component dialog satisfies required + allowed lab rules. */
fun isValidLocationSelection(
    location: String,
    options: List<String>,
    canChange: Boolean,
): Boolean {
    val parsed = ComponentLocation.fromRaw(location) ?: return false
    return !canChange || options.any { ComponentLocation.fromRaw(it) == parsed }
}

/** Filters components by search query, selected categories, selected labs, and optionally only the user's own labs. */
fun filterComponents(
    components: List<Component>,
    searchQuery: String,
    categoryFilter: Set<String>,
    locationFilter: Set<ComponentLocation>,
    myLabsOnly: Boolean = false,
    myLabs: List<String> = emptyList(),
): List<Component> {
    val query = searchQuery.trim().lowercase()
    return components.filter { component ->
        val matchesQuery =
            query.isEmpty() ||
                component.name.lowercase().contains(query) ||
                component.description?.lowercase()?.contains(query) == true ||
                component.category?.lowercase()?.contains(query) == true ||
                component.location?.lowercase()?.contains(query) == true ||
                component.location?.let { ComponentLocation.labelOf(it).lowercase().contains(query) } == true

        val matchesCategory = categoryFilter.isEmpty() || component.category in categoryFilter
        val matchesSelectedLabs =
            locationFilter.isEmpty() || ComponentLocation.fromRaw(component.location) in locationFilter
        val matchesMyLabs = !myLabsOnly || myLabs.any { ComponentLocation.matches(component.location, it) }

        matchesQuery && matchesCategory && matchesSelectedLabs && matchesMyLabs
    }
}
