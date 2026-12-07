package com.iiitnr.inventoryapp.utils

import com.iiitnr.inventoryapp.data.models.AppNotification
import com.iiitnr.inventoryapp.data.models.NotificationType
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class SystemNotificationTest {
    @Test
    fun fromKeepsIdTitleAndBody() {
        val notification =
            AppNotification(
                id = "n-1",
                type = NotificationType.REQUEST_APPROVED,
                title = "Request approved",
                body = "Your request was approved",
                createdAt = "2026-11-28T00:00:00Z",
            )

        val system = SystemNotification.from(notification)

        assertEquals("n-1", system.id)
        assertEquals("Request approved", system.title)
        assertEquals("Your request was approved", system.body)
    }

    @Test
    fun fromKeepsNullBody() {
        val notification =
            AppNotification(
                id = "n-2",
                title = "Request submitted",
                body = null,
                createdAt = "2026-11-28T00:00:00Z",
            )

        val system = SystemNotification.from(notification)

        assertEquals("n-2", system.id)
        assertEquals("Request submitted", system.title)
        assertNull(system.body)
    }
}
