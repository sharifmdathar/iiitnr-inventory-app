package com.iiitnr.inventoryapp.ui.components.components

import com.iiitnr.inventoryapp.data.models.Component
import com.iiitnr.inventoryapp.data.models.ComponentLocation
import com.iiitnr.inventoryapp.data.models.User
import com.iiitnr.inventoryapp.data.models.UserRole
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ComponentLabRulesTest {
    private fun component(
        name: String,
        location: String?,
        category: String? = null,
    ) = Component(
        id = name,
        name = name,
        totalQuantity = 5,
        availableQuantity = 5,
        category = category,
        location = location,
        createdAt = "",
        updatedAt = "",
    )

    private fun user(
        role: UserRole,
        labs: List<String> = emptyList(),
    ) = User(
        id = "u1",
        email = "u1@iiitnr.edu.in",
        role = role,
        labs = labs,
    )

    @Test
    fun fromRawParsesApiValuesEnumNamesAndLabels() {
        assertEquals(ComponentLocation.IOT_LAB, ComponentLocation.fromRaw("IoT_Lab"))
        assertEquals(ComponentLocation.IOT_LAB, ComponentLocation.fromRaw("IOT_LAB"))
        assertEquals(ComponentLocation.IOT_LAB, ComponentLocation.fromRaw("IoT Lab"))
        assertEquals(ComponentLocation.ROBO_LAB, ComponentLocation.fromRaw("Robo_Lab"))
        assertEquals(ComponentLocation.VLSI_LAB, ComponentLocation.fromRaw("vlsi lab"))
        assertNull(ComponentLocation.fromRaw("   "))
        assertNull(ComponentLocation.fromRaw("Unknown"))
    }

    @Test
    fun locationFilterMatchesApiValueAgainstChipLabel() {
        val iot = component("Uno", "IoT_Lab")
        val robo = component("Motor", "Robo_Lab")
        val filtered =
            filterComponents(
                components = listOf(iot, robo),
                searchQuery = "",
                categoryFilter = null,
                locationFilter = "IoT Lab",
            )
        assertEquals(listOf("Uno"), filtered.map { it.name })
    }

    @Test
    fun allLocationFilterKeepsComponentsFromEveryLabVisible() {
        val components =
            listOf(
                component("Uno", "IoT_Lab"),
                component("Motor", "Robo_Lab"),
                component("FPGA", "VLSI_Lab"),
            )
        val filtered =
            filterComponents(
                components = components,
                searchQuery = "",
                categoryFilter = null,
                locationFilter = null,
            )

        assertEquals(
            listOf("Uno", "Motor", "FPGA"),
            filtered.map { it.name },
        )
    }

    @Test
    fun myLabsFilterKeepsOnlyComponentsInTheUsersLabs() {
        val components =
            listOf(
                component("Uno", "IoT_Lab"),
                component("Motor", "Robo_Lab"),
                component("FPGA", "VLSI_Lab"),
            )
        val filtered =
            filterComponents(
                components = components,
                searchQuery = "",
                categoryFilter = null,
                locationFilter = MY_LABS_FILTER,
                myLabs = listOf("IoT Lab", "VLSI Lab"),
            )

        assertEquals(listOf("Uno", "FPGA"), filtered.map { it.name })
    }

    @Test
    fun myLabsChipIsOnlyOfferedToLasWithLabs() {
        val withChip = listOf(MY_LABS_FILTER) + ComponentLocation.labels

        assertEquals(withChip, catalogLocationFilterOptions(user(UserRole.LA, listOf("IoT_Lab"))))
        assertEquals(ComponentLocation.labels, catalogLocationFilterOptions(user(UserRole.LA)))
        assertEquals(ComponentLocation.labels, catalogLocationFilterOptions(user(UserRole.ADMIN)))
        assertEquals(ComponentLocation.labels, catalogLocationFilterOptions(user(UserRole.STUDENT)))
        assertEquals(ComponentLocation.labels, catalogLocationFilterOptions(null))
    }

    @Test
    fun searchQueryMatchesHumanLocationLabel() {
        val iot = component("Uno", "IoT_Lab")
        val robo = component("Motor", "Robo_Lab")
        val filtered =
            filterComponents(
                components = listOf(iot, robo),
                searchQuery = "robo lab",
                categoryFilter = null,
                locationFilter = null,
            )
        assertEquals(listOf("Motor"), filtered.map { it.name })
    }

    @Test
    fun manageableLabsAndEditPermissionAreScopedForLaOnly() {
        val admin = user(UserRole.ADMIN)
        val iotLa = user(UserRole.LA, listOf("IoT_Lab"))
        val student = user(UserRole.STUDENT)
        val iotItem = component("Uno", "IoT_Lab")
        val roboItem = component("Motor", "Robo_Lab")

        assertEquals(ComponentLocation.labels, allCatalogLocationLabels())
        assertEquals(ComponentLocation.labels, manageableLocationLabels(admin))
        assertEquals(listOf("IoT Lab"), manageableLocationLabels(iotLa))
        assertEquals(emptyList(), manageableLocationLabels(student))

        assertTrue(canUserManageComponent(admin, roboItem))
        assertTrue(canUserManageComponent(iotLa, iotItem))
        assertFalse(canUserManageComponent(iotLa, roboItem))
        assertFalse(canUserManageComponent(student, iotItem))
    }

    @Test
    fun validateComponentLocationRequiresLabAndChecksLaScope() {
        val admin = user(UserRole.ADMIN)
        val iotLa = user(UserRole.LA, listOf("IoT_Lab"))

        assertNotNull(validateComponentLocation("", admin))
        assertNotNull(validateComponentLocation("Unknown", admin))
        assertNull(validateComponentLocation("Robo Lab", admin))
        assertNull(validateComponentLocation("IoT Lab", iotLa))
        assertNotNull(validateComponentLocation("Robo Lab", iotLa))
    }

    @Test
    fun locationSelectionValidationEnforcesAllowedOptionsWhenEditable() {
        assertFalse(isValidLocationSelection("", listOf("IoT Lab"), canChange = true))
        assertFalse(isValidLocationSelection("Robo Lab", listOf("IoT Lab"), canChange = true))
        assertTrue(isValidLocationSelection("IoT Lab", listOf("IoT Lab"), canChange = true))
        assertTrue(isValidLocationSelection("IoT Lab", listOf("IoT Lab"), canChange = false))
    }
}
