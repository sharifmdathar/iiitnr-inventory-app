package com.iiitnr.inventoryapp.utils

import com.iiitnr.inventoryapp.data.models.AppError
import kotlinx.coroutines.test.runTest
import kotlinx.io.IOException
import kotlin.test.Test
import kotlin.test.assertIs

class ErrorMappingTest {
    @Test
    fun ioExceptionMapsToNetworkError() =
        runTest {
            assertIs<AppError.NetworkError>(IOException("connection refused").toAppError())
        }

    @Test
    fun wasmFetchFailureMapsToNetworkError() =
        runTest {
            assertIs<AppError.NetworkError>(Error("Fail to fetch").toAppError())
        }

    @Test
    fun otherExceptionsStayUnknown() =
        runTest {
            assertIs<AppError.Unknown>(IllegalStateException("boom").toAppError())
        }
}
