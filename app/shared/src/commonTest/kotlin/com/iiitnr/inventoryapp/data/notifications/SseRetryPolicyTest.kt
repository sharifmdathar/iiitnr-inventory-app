package com.iiitnr.inventoryapp.data.notifications

import com.iiitnr.inventoryapp.data.models.AppHttpException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class SseRetryPolicyTest {
    @Test
    fun retryAfterMsConvertsSecondsToMilliseconds() {
        assertEquals(5_000L, SseRetryPolicy.retryAfterMs("5"))
        assertEquals(12_000L, SseRetryPolicy.retryAfterMs(" 12 "))
    }

    @Test
    fun retryAfterMsRejectsNullBlankZeroNegativeAndGarbageHeaders() {
        assertNull(SseRetryPolicy.retryAfterMs(null))
        assertNull(SseRetryPolicy.retryAfterMs(""))
        assertNull(SseRetryPolicy.retryAfterMs("   "))
        assertNull(SseRetryPolicy.retryAfterMs("0"))
        assertNull(SseRetryPolicy.retryAfterMs("-3"))
        assertNull(SseRetryPolicy.retryAfterMs("soon"))
    }

    @Test
    fun retryDelayMsWaitsSixtySecondsForRateLimitErrors() {
        assertEquals(60_000L, SseRetryPolicy.retryDelayMs(AppHttpException(429, null, null)))
    }

    @Test
    fun retryDelayMsIsUnsetForOtherErrors() {
        assertNull(SseRetryPolicy.retryDelayMs(AppHttpException(500, null, null)))
        assertNull(SseRetryPolicy.retryDelayMs(IllegalStateException("connection reset")))
    }

    @Test
    fun nextBackoffMsDoublesUntilTheCap() {
        assertEquals(10_000L, SseRetryPolicy.nextBackoffMs(5_000L))
        assertEquals(20_000L, SseRetryPolicy.nextBackoffMs(10_000L))
        assertEquals(60_000L, SseRetryPolicy.nextBackoffMs(40_000L))
        assertEquals(60_000L, SseRetryPolicy.nextBackoffMs(60_000L))
    }
}
