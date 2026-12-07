package com.iiitnr.inventoryapp.data.notifications

import com.iiitnr.inventoryapp.data.models.AppHttpException
import io.ktor.client.plugins.sse.SSEClientException
import io.ktor.http.HttpHeaders

/**
 * Pure retry/back-off policy for the notification SSE stream. Extracted from
 * NotificationsViewModel's former companion so the app-lifetime
 * NotificationStreamService can reuse it and it can be unit-tested.
 */
object SseRetryPolicy {
    const val INITIAL_BACKOFF_MS = 5_000L
    const val MAX_BACKOFF_MS = 60_000L

    private const val RATE_LIMIT_STATUS = 429
    private const val DEFAULT_RATE_LIMIT_WAIT_MS = 60_000L

    fun retryDelayMs(error: Throwable): Long? =
        when (error) {
            is SSEClientException -> {
                val response = error.response
                if (response?.status?.value != RATE_LIMIT_STATUS) {
                    null
                } else {
                    retryAfterMs(response.headers[HttpHeaders.RetryAfter])
                        ?: DEFAULT_RATE_LIMIT_WAIT_MS
                }
            }

            is AppHttpException ->
                if (error.status == RATE_LIMIT_STATUS) DEFAULT_RATE_LIMIT_WAIT_MS else null

            else -> null
        }

    fun nextBackoffMs(currentMs: Long): Long = (currentMs * 2).coerceAtMost(MAX_BACKOFF_MS)

    fun retryAfterMs(header: String?): Long? =
        header
            ?.trim()
            ?.toLongOrNull()
            ?.takeIf { it > 0 }
            ?.times(1_000)
}
