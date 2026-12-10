package com.iiitnr.inventoryapp.ui.components.requests

import com.iiitnr.inventoryapp.data.models.ComponentLocation
import com.iiitnr.inventoryapp.data.models.Request
import com.iiitnr.inventoryapp.data.models.RequestItem
import com.iiitnr.inventoryapp.data.models.RequestStatus
import com.iiitnr.inventoryapp.data.models.User
import com.iiitnr.inventoryapp.data.models.UserRole
import kotlin.test.Test
import kotlin.test.assertEquals

class RequestMergeRulesTest {
    private fun request(
        id: String,
        userId: String = "student-1",
        status: RequestStatus = RequestStatus.PENDING,
        createdAt: String = "2026-02-01T00:00:00Z",
    ) = Request(
        id = id,
        userId = userId,
        targetFacultyId = "faculty-1",
        projectTitle = "Project $id",
        status = status,
        createdAt = createdAt,
        updatedAt = createdAt,
    )

    @Test
    fun keepsOnlyOwnPendingRequests() {
        val requests =
            listOf(
                request("mine-pending"),
                request("mine-approved", status = RequestStatus.APPROVED),
                request("other-pending", userId = "student-2"),
            )

        assertEquals(
            listOf("mine-pending"),
            mergeCandidateRequests(requests, "student-1").map { it.id },
        )
    }

    @Test
    fun newestPendingRequestComesFirst() {
        val requests =
            listOf(
                request("older", createdAt = "2026-01-01T00:00:00Z"),
                request("newest", createdAt = "2026-03-01T00:00:00Z"),
                request("middle", createdAt = "2026-02-01T00:00:00Z"),
            )

        assertEquals(
            listOf("newest", "middle", "older"),
            mergeCandidateRequests(requests, "student-1").map { it.id },
        )
    }

    @Test
    fun noCandidatesWithoutACurrentUser() {
        assertEquals(emptyList(), mergeCandidateRequests(listOf(request("mine")), null))
    }

    @Test
    fun noCandidatesWhenNothingIsPending() {
        val requests = listOf(request("done", status = RequestStatus.RETURNED))

        assertEquals(emptyList(), mergeCandidateRequests(requests, "student-1"))
    }

    private fun faculty(
        name: String? = "A. Rao",
        email: String = "rao@iiitnr.ac.in",
    ) = User(id = "faculty-1", email = email, name = name, role = UserRole.FACULTY)

    @Test
    fun detailsCombineGuideItemCountAndDate() {
        val candidate =
            request("mine").copy(
                items =
                    listOf(
                        RequestItem(id = "i1", quantity = 1),
                        RequestItem(id = "i2", quantity = 4),
                    ),
                createdAt = "2026-08-20T10:00:00",
            )

        assertEquals(
            "A. Rao · 2 item(s) · 20 Aug 2026",
            mergeCandidateDetails(candidate, listOf(faculty())),
        )
    }

    @Test
    fun detailsFallBackToEmailWhenFacultyHasNoName() {
        val candidate =
            request("mine").copy(
                items = listOf(RequestItem(id = "i1", quantity = 1)),
                createdAt = "2026-02-01T00:00:00",
            )

        assertEquals(
            "rao@iiitnr.ac.in · 1 item(s) · 1 Feb 2026",
            mergeCandidateDetails(candidate, listOf(faculty(name = null))),
        )
    }

    @Test
    fun detailsOmitUnknownFacultyAndUnparseableDate() {
        val candidate =
            request("mine").copy(
                items = listOf(RequestItem(id = "i1", quantity = 1)),
                createdAt = "not a date",
            )

        assertEquals("1 item(s)", mergeCandidateDetails(candidate, emptyList()))
    }

    @Test
    fun filtersCandidatesByCartLabWhenProvided() {
        val iot = request("iot").copy(lab = "IoT_Lab")
        val robo = request("robo").copy(lab = "Robo_Lab")
        val legacy = request("legacy").copy(lab = null)

        assertEquals(
            listOf("iot", "legacy"),
            mergeCandidateRequests(listOf(iot, robo, legacy), "student-1", ComponentLocation.IOT_LAB)
                .map { it.id },
        )
    }
}
