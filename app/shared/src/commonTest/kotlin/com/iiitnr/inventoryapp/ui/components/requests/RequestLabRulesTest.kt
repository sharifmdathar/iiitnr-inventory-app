package com.iiitnr.inventoryapp.ui.components.requests

import com.iiitnr.inventoryapp.data.models.ComponentLocation
import com.iiitnr.inventoryapp.data.models.Request
import com.iiitnr.inventoryapp.data.models.RequestStatus
import com.iiitnr.inventoryapp.data.models.User
import com.iiitnr.inventoryapp.data.models.UserRole
import kotlin.test.Test
import kotlin.test.assertEquals

class RequestLabRulesTest {
    private fun request(
        id: String,
        lab: String?,
        status: RequestStatus = RequestStatus.PENDING,
    ) = Request(
        id = id,
        userId = "u1",
        targetFacultyId = "f1",
        projectTitle = "Project $id",
        status = status,
        createdAt = "",
        updatedAt = "",
        lab = lab,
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
    fun visibleLabsHidesFilterUntilUserLoadsAndForSingleLabLa() {
        assertEquals(emptyList(), visibleRequestLabsForUser(null))
        assertEquals(emptyList(), visibleRequestLabsForUser(user(UserRole.LA, listOf("IoT_Lab"))))
        assertEquals(
            listOf(ComponentLocation.IOT_LAB, ComponentLocation.ROBO_LAB),
            visibleRequestLabsForUser(user(UserRole.LA, listOf("IoT_Lab", "Robo_Lab"))),
        )
        assertEquals(ComponentLocation.entries, visibleRequestLabsForUser(user(UserRole.ADMIN)))
        assertEquals(ComponentLocation.entries, visibleRequestLabsForUser(user(UserRole.STUDENT)))
    }

    @Test
    fun toggleLabAddsAndRemovesLabs() {
        val iot = ComponentLocation.IOT_LAB
        val robo = ComponentLocation.ROBO_LAB
        assertEquals(setOf(iot), toggleLab(emptySet(), iot))
        assertEquals(setOf(iot, robo), toggleLab(setOf(iot), robo))
        assertEquals(setOf(robo), toggleLab(setOf(iot, robo), iot))
    }

    @Test
    fun filterRequestsKeepsRequestsFromAnySelectedLab() {
        val requests =
            listOf(
                request("r1", "IoT_Lab"),
                request("r2", "Robo_Lab"),
                request("r3", "VLSI_Lab"),
            )
        val selected = setOf(ComponentLocation.IOT_LAB, ComponentLocation.ROBO_LAB)

        assertEquals(listOf("r1", "r2"), filterRequests(requests, "", emptySet(), selected).map { it.id })
    }

    @Test
    fun filterRequestsMatchesLabNormalized() {
        val requests =
            listOf(
                request("r1", "IoT_Lab"),
                request("r2", "Robo_Lab"),
                request("r3", null),
            )

        assertEquals(
            listOf("r1"),
            filterRequests(requests, "", emptySet(), setOf(ComponentLocation.IOT_LAB)).map { it.id },
        )
        assertEquals(
            listOf("r1", "r2", "r3"),
            filterRequests(requests, "", emptySet(), emptySet()).map { it.id },
        )
    }

    @Test
    fun filterRequestsCombinesSeveralStatusesWithTheLabFilter() {
        val requests =
            listOf(
                request("r1", "IoT_Lab", RequestStatus.PENDING),
                request("r2", "IoT_Lab", RequestStatus.APPROVED),
                request("r3", "IoT_Lab", RequestStatus.RETURNED),
                request("r4", "Robo_Lab", RequestStatus.PENDING),
            )
        val pendingOrApproved = setOf(RequestFilterOption.PENDING, RequestFilterOption.APPROVED)

        assertEquals(
            listOf("r1", "r2", "r4"),
            filterRequests(requests, "", pendingOrApproved, emptySet()).map { it.id },
        )
        assertEquals(
            listOf("r1", "r2"),
            filterRequests(requests, "", pendingOrApproved, setOf(ComponentLocation.IOT_LAB)).map { it.id },
        )
    }
}
