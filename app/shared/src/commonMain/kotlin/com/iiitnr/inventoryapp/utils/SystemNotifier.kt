package com.iiitnr.inventoryapp.utils

import com.iiitnr.inventoryapp.data.models.AppNotification

data class SystemNotification(
    val id: String,
    val title: String,
    val body: String?,
    val openUrl: String? = null,
) {
    companion object {
        fun from(notification: AppNotification): SystemNotification =
            SystemNotification(
                id = notification.id,
                title = notification.title,
                body = notification.body,
            )
    }
}

interface SystemNotifier {
    fun requestPermission()

    fun show(notification: SystemNotification)
}

object NoOpSystemNotifier : SystemNotifier {
    override fun requestPermission() {
        // No OS notification centre on this platform.
    }

    override fun show(notification: SystemNotification) {
        // No OS notification centre on this platform.
    }
}
