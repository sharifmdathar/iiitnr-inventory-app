package com.iiitnr.inventoryapp.ui.screens

import com.iiitnr.inventoryapp.data.api.RequestApiService
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlin.time.Duration.Companion.milliseconds

class RequestsSyncLoop(
    private val requestApiService: RequestApiService,
    private val refresh: suspend () -> Unit,
) {
    suspend fun run(token: String) {
        var pollAttempts = 0
        while (true) {
            try {
                requestApiService.streamRequestEvents(token).collect {
                    pollAttempts = 0
                    refresh()
                }
                delay(SSE_RECONNECT_DELAY_MS.milliseconds)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                while (pollAttempts < MAX_POLL_ATTEMPTS) {
                    val backoff = POLL_BASE_DELAY_MS * (1L shl pollAttempts)
                    delay(minOf(backoff, MAX_POLL_DELAY_MS).milliseconds)
                    refresh()
                    pollAttempts++
                }
                pollAttempts = 0
            }
        }
    }

    private companion object {
        const val MAX_POLL_ATTEMPTS = 6
        const val POLL_BASE_DELAY_MS = 5_000L
        const val MAX_POLL_DELAY_MS = 60_000L
        const val SSE_RECONNECT_DELAY_MS = 3_000L
    }
}
