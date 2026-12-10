package com.iiitnr.inventoryapp.utils

import com.iiitnr.inventoryapp.data.models.ApiErrorResponse
import com.iiitnr.inventoryapp.data.models.AppError
import com.iiitnr.inventoryapp.data.models.AppHttpException
import io.ktor.client.plugins.ResponseException
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import kotlinx.io.IOException
import kotlinx.serialization.json.Json

private val json = Json { ignoreUnknownKeys = true }

suspend fun Throwable.toAppError(): AppError =
    when (this) {
        is AppHttpException ->
            when (status) {
                401 -> AppError.Unauthorized
                403 -> AppError.Forbidden(errorMessage ?: "Access denied")
                404 -> AppError.NotFound(errorMessage ?: "Resource")
                else ->
                    AppError.ApiError(
                        message = errorMessage ?: "API Error",
                    )
            }

        is ResponseException -> {
            val status = response.status
            val body = runCatching { response.bodyAsText() }.getOrNull()
            val apiError =
                body?.let {
                    runCatching { json.decodeFromString<ApiErrorResponse>(it) }.getOrNull()
                }

            when (status) {
                HttpStatusCode.Unauthorized -> AppError.Unauthorized
                HttpStatusCode.Forbidden -> AppError.Forbidden(apiError?.error ?: "Access denied")
                HttpStatusCode.NotFound -> AppError.NotFound(apiError?.error ?: "Resource")
                else ->
                    AppError.ApiError(
                        message = apiError?.error ?: "API Error",
                    )
            }
        }

        is IOException -> AppError.NetworkError(this)

        // shortcut: wasmJs engine throws a plain Error, so match its message; use a typed one if Ktor adds it
        else ->
            if (message?.contains("Fail to fetch") == true) {
                AppError.NetworkError(this)
            } else {
                AppError.Unknown(this)
            }
    }
