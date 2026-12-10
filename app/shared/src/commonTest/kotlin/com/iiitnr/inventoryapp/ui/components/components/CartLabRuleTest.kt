package com.iiitnr.inventoryapp.ui.components.components

import com.iiitnr.inventoryapp.data.models.Component
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class CartLabRuleTest {
    private fun component(
        name: String,
        location: String?,
    ) = Component(
        id = name,
        name = name,
        totalQuantity = 5,
        availableQuantity = 5,
        location = location,
        createdAt = "",
        updatedAt = "",
    )

    @Test
    fun emptyCartAcceptsAnyLab() {
        assertNull(cartLabConflict(emptyList(), component("Resistor", "IoT_Lab")))
    }

    @Test
    fun sameLabIsAccepted() {
        val cart = listOf(component("Resistor", "IoT_Lab"))
        assertNull(cartLabConflict(cart, component("LED", "IoT_Lab")))
    }

    @Test
    fun otherLabIsRejectedWithHumanLabelMessage() {
        val cart = listOf(component("Resistor", "IoT_Lab"))
        val message = cartLabConflict(cart, component("Motor", "Robo_Lab"))
        assertNotNull(message)
        assertContains(message, "Motor is in Robo Lab")
        assertContains(message, "IoT Lab")
        assertContains(message, "separate request")
    }

    @Test
    fun componentWithoutLabIsNotBlocked() {
        val cart = listOf(component("Resistor", "IoT_Lab"))
        assertNull(cartLabConflict(cart, component("Legacy", null)))
    }

    @Test
    fun sameLabMatchesAcrossApiAndLabelFormats() {
        val cart = listOf(component("Resistor", "IoT_Lab"))
        assertNull(cartLabConflict(cart, component("LED", "IoT Lab")))
    }
}
