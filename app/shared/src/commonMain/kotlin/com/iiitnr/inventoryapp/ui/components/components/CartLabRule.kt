package com.iiitnr.inventoryapp.ui.components.components

import com.iiitnr.inventoryapp.data.models.Component
import com.iiitnr.inventoryapp.data.models.ComponentLocation

/**
 * A request may only contain items from one lab, so an item from a second
 * lab cannot join the cart. Returns the message to show, or `null` when the
 * item can be added. Removing items is never blocked.
 */
fun cartLabConflict(
    cartComponents: Collection<Component>,
    candidate: Component,
): String? {
    val candidateLab = ComponentLocation.fromRaw(candidate.location) ?: return null
    val cartLabs = cartComponents.mapNotNull { ComponentLocation.fromRaw(it.location) }.toSet()
    return if (cartLabs.isEmpty() || candidateLab in cartLabs) {
        null
    } else {
        "${candidate.name} is in ${candidateLab.label}, but your request already has items from " +
            "${cartLabs.joinToString { it.label }}. Submit it first, or make a separate request for this lab."
    }
}
