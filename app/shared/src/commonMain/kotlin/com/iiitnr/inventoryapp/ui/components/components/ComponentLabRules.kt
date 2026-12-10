package com.iiitnr.inventoryapp.ui.components.components

import com.iiitnr.inventoryapp.data.models.Component
import com.iiitnr.inventoryapp.data.models.ComponentLocation
import com.iiitnr.inventoryapp.data.models.User
import com.iiitnr.inventoryapp.data.models.UserRole

fun allCatalogLocationLabels(): List<String> = ComponentLocation.labels

/** Catalog filter value that means "every lab this user manages". */
const val MY_LABS_FILTER = "My Labs"

/**
 * Lab chips for the catalog filter row. LAs with at least one assigned lab get a
 * leading "My Labs" chip; everyone else sees only the individual labs.
 */
fun catalogLocationFilterOptions(user: User?): List<String> =
    if (user?.role == UserRole.LA && manageableLocationLabels(user).isNotEmpty()) {
        listOf(MY_LABS_FILTER) + allCatalogLocationLabels()
    } else {
        allCatalogLocationLabels()
    }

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

/** Filters components by search query, category, and normalized lab location. */
fun filterComponents(
    components: List<Component>,
    searchQuery: String,
    categoryFilter: String?,
    locationFilter: String?,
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

        val matchesCategory = categoryFilter?.let { component.category == it } ?: true
        val matchesLocation =
            when (locationFilter) {
                null -> true
                MY_LABS_FILTER -> myLabs.any { ComponentLocation.matches(component.location, it) }
                else -> ComponentLocation.matches(component.location, locationFilter)
            }

        matchesQuery && matchesCategory && matchesLocation
    }
}
