package com.iiitnr.inventoryapp.data.api

import com.iiitnr.inventoryapp.data.models.CreateRequestPayload
import com.iiitnr.inventoryapp.data.models.FacultyResponse
import com.iiitnr.inventoryapp.data.models.MergeItemsPayload
import com.iiitnr.inventoryapp.data.models.RequestOtpResponse
import com.iiitnr.inventoryapp.data.models.RequestResponse
import com.iiitnr.inventoryapp.data.models.RequestsResponse
import com.iiitnr.inventoryapp.data.models.UpdateRequestStatusPayload
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.plugins.sse.sse
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.parameter
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow

open class RequestApiService(
    private val client: HttpClient,
    private val baseUrl: String,
) {
    suspend fun createRequest(
        token: String,
        payload: CreateRequestPayload,
    ): RequestResponse =
        client
            .post("$baseUrl/requests") {
                bearer(token)
                contentType(ContentType.Application.Json)
                setBody(payload)
            }.body()

    suspend fun mergeIntoRequest(
        token: String,
        id: String,
        payload: MergeItemsPayload,
    ): RequestResponse =
        client
            .post("$baseUrl/requests/$id/merge") {
                bearer(token)
                contentType(ContentType.Application.Json)
                setBody(payload)
            }.body()

    /** The requests the current user submitted and could merge into. */
    suspend fun getMyPendingRequests(token: String): RequestsResponse {
        val response =
            client.get("$baseUrl/requests") {
                bearer(token)
                parameter("status", "PENDING")
                parameter("mine", "true")
            }
        if (response.status == HttpStatusCode.NoContent) {
            return RequestsResponse(requests = emptyList())
        }
        return response.body()
    }

    open suspend fun getRequests(
        token: String,
        status: String? = null,
        mine: Boolean = false,
    ): RequestsResponse {
        val response =
            client.get("$baseUrl/requests") {
                bearer(token)
                if (status != null) {
                    parameter("status", status)
                }
                if (mine) {
                    parameter("mine", "true")
                }
            }
        if (response.status == HttpStatusCode.NoContent) {
            return RequestsResponse(requests = emptyList())
        }
        return response.body()
    }

    suspend fun getRequestByIdOrOtp(
        token: String,
        query: String,
    ): RequestResponse =
        client
            .get("$baseUrl/requests/${query.trim()}") {
                bearer(token)
            }.body()

    suspend fun generateRequestOtp(
        token: String,
        requestId: String,
    ): RequestOtpResponse =
        client
            .post("$baseUrl/requests/$requestId/otp") {
                bearer(token)
            }.body()

    suspend fun updateRequestStatus(
        token: String,
        id: String,
        payload: UpdateRequestStatusPayload,
    ): RequestResponse =
        client
            .put("$baseUrl/requests/$id") {
                bearer(token)
                contentType(ContentType.Application.Json)
                setBody(payload)
            }.body()

    suspend fun exportRequestsCsv(token: String): String {
        val response =
            client.get("$baseUrl/requests/export/csv") {
                bearer(token)
            }
        return response.body()
    }

    suspend fun deleteRequest(
        token: String,
        id: String,
    ) {
        client.delete("$baseUrl/requests/$id") {
            bearer(token)
        }
    }

    suspend fun getFaculty(token: String): FacultyResponse {
        val response =
            client.get("$baseUrl/faculty") {
                bearer(token)
            }
        if (response.status == HttpStatusCode.NoContent) {
            return FacultyResponse(faculty = emptyList())
        }
        return response.body()
    }

    fun streamRequestEvents(token: String): Flow<Unit> =
        flow {
            client.sse("$baseUrl/requests/events", {
                bearer(token)
            }) {
                incoming.collect {
                    emit(Unit)
                }
            }
        }
}
