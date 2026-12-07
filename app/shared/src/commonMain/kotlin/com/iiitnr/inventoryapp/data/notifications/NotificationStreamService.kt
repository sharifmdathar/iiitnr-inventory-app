package com.iiitnr.inventoryapp.data.notifications

import com.iiitnr.inventoryapp.data.api.NotificationApiService
import com.iiitnr.inventoryapp.data.models.AppNotification
import com.iiitnr.inventoryapp.data.storage.TokenManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

/**
 * Owns the single app-lifetime SSE connection for notifications. Events are
 * fanned out through [events] so every screen mirrors the same stream instead
 * of opening its own connection.
 */
class NotificationStreamService(
    private val notificationApiService: NotificationApiService,
    private val tokenManager: TokenManager,
) {
    private val mutableEvents =
        MutableSharedFlow<AppNotification>(extraBufferCapacity = EVENTS_BUFFER_CAPACITY)

    val events: SharedFlow<AppNotification> = mutableEvents.asSharedFlow()

    private var started = false

    fun start(scope: CoroutineScope) {
        if (started) return
        started = true
        scope.launch {
            tokenManager.token.collectLatest { token ->
                if (token == null) return@collectLatest
                streamNotifications(token)
            }
        }
    }

    @Suppress("TooGenericExceptionCaught")
    private suspend fun streamNotifications(token: String) {
        var backoffMs = SseRetryPolicy.INITIAL_BACKOFF_MS
        while (true) {
            try {
                notificationApiService.streamNotifications(token).collect { notification ->
                    mutableEvents.emit(notification)
                }
                backoffMs = SseRetryPolicy.INITIAL_BACKOFF_MS
                delay(backoffMs)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                delay(SseRetryPolicy.retryDelayMs(e) ?: backoffMs)
                backoffMs = SseRetryPolicy.nextBackoffMs(backoffMs)
            }
        }
    }

    private companion object {
        const val EVENTS_BUFFER_CAPACITY = 64
    }
}
