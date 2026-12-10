package com.iiitnr.inventoryapp.ui.screens

import com.iiitnr.inventoryapp.data.api.PaymentApi
import com.iiitnr.inventoryapp.data.api.RequestApiService
import com.iiitnr.inventoryapp.data.models.AppHttpException
import com.iiitnr.inventoryapp.data.models.CancelPaymentResponse
import com.iiitnr.inventoryapp.data.models.MyPaymentsResponse
import com.iiitnr.inventoryapp.data.models.Payment
import com.iiitnr.inventoryapp.data.models.PaymentErrorCodes
import com.iiitnr.inventoryapp.data.models.PaymentMethod
import com.iiitnr.inventoryapp.data.models.PaymentStatus
import com.iiitnr.inventoryapp.data.models.Request
import com.iiitnr.inventoryapp.data.models.RequestStatus
import com.iiitnr.inventoryapp.data.models.RequestsResponse
import com.iiitnr.inventoryapp.data.storage.TokenManager
import io.ktor.client.HttpClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class FinesViewModelTest {
    @BeforeTest
    fun setUp() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
    }

    @AfterTest
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun request(
        lateFeeAccrued: Int,
        returnedAt: String? = null,
        fineSettledAt: String? = null,
        fineFinalizedAt: String? = returnedAt,
    ) = Request(
        id = "req-1",
        userId = "student-1",
        targetFacultyId = "faculty-1",
        projectTitle = "IoT weather station",
        status = RequestStatus.EXPIRED,
        createdAt = "2026-02-01T00:00:00Z",
        updatedAt = "2026-02-01T00:00:00Z",
        lateFeeAccrued = lateFeeAccrued,
        returnedAt = returnedAt,
        fineSettledAt = fineSettledAt,
        fineFinalizedAt = fineFinalizedAt,
    )

    @Test
    fun totalOwedSumsLateFeeAccruedAcrossNonReturnedFines() {
        val fines = listOf(request(10), request(20), request(30))

        assertEquals(60, computeTotalOwed(fines))
    }

    @Test
    fun totalOwedIsZeroWhenFinesIsEmpty() {
        assertEquals(0, computeTotalOwed(emptyList()))
    }

    @Test
    fun isPayableFineIncludesAReturnedUnsettledFine() {
        val returned = request(lateFeeAccrued = 10, returnedAt = "2026-03-01T00:00:00Z", fineSettledAt = null)

        assertTrue(isPayableFine(returned))
    }

    @Test
    fun isAccruingFineReturnsTrueForUnreturnedOverdueWithFee() {
        val accruing = request(lateFeeAccrued = 15, returnedAt = null, fineSettledAt = null)

        assertTrue(isAccruingFine(accruing))
    }

    @Test
    fun isAccruingFineReturnsFalseForReturnedFineShouldBePayableInstead() {
        val returned = request(lateFeeAccrued = 15, returnedAt = "2026-03-01T00:00:00Z")

        assertFalse(isAccruingFine(returned))
    }

    @Test
    fun isAccruingFineReturnsFalseWhenLateFeeAccruedIsZero() {
        val noFee = request(lateFeeAccrued = 0, returnedAt = null)

        assertFalse(isAccruingFine(noFee))
    }

    @Test
    fun isPayableFineExcludesAReturnedFineWhoseFeeWasNeverFrozen() {
        val unfrozen =
            request(
                lateFeeAccrued = 10,
                returnedAt = "2026-03-01T00:00:00Z",
                fineFinalizedAt = null,
            )

        assertFalse(isPayableFine(unfrozen))
    }

    @Test
    fun isPayableFineExcludesAReturnedSettledFine() {
        val settled =
            request(
                lateFeeAccrued = 10,
                returnedAt = "2026-03-01T00:00:00Z",
                fineSettledAt = "2026-03-02T00:00:00Z",
            )

        assertFalse(isPayableFine(settled))
    }

    @Test
    fun pendingPaymentFindsPendingEntry() {
        val pending = payment(PaymentStatus.PENDING)
        assertEquals(pending, pendingPayment(listOf(payment(PaymentStatus.SUBMITTED), pending)))
    }

    @Test
    fun submittedPaymentsFiltersSubmittedEntries() {
        val submitted = payment(PaymentStatus.SUBMITTED)
        assertEquals(listOf(submitted), submittedPayments(listOf(payment(PaymentStatus.PENDING), submitted)))
    }

    @Test
    fun rejectedPaymentsFiltersRejectedEntries() {
        val rejected = payment(PaymentStatus.REJECTED)
        assertEquals(listOf(rejected), rejectedPayments(listOf(payment(PaymentStatus.VERIFIED), rejected)))
    }

    @Test
    fun payButtonStaysAvailableWhileAPaymentIsOnlyPending() {
        val fines = listOf(request(10))
        assertTrue(canStartPayment(fines, emptyList()))
        assertTrue(canStartPayment(fines, listOf(payment(PaymentStatus.PENDING))))
        assertFalse(canStartPayment(emptyList(), emptyList()))
    }

    @Test
    fun payButtonIsBlockedOnceAPaymentIsSubmittedForVerification() {
        val fines = listOf(request(10))
        val payments = listOf(payment(PaymentStatus.SUBMITTED))

        assertFalse(canStartPayment(fines, payments))
        assertEquals("Your payment is awaiting verification", payBlockedHint(payments))
    }

    @Test
    fun payButtonIsNotBlockedByRejectedOrPendingPayments() {
        val fines = listOf(request(10))
        val payments = listOf(payment(PaymentStatus.REJECTED), payment(PaymentStatus.PENDING))

        assertTrue(canStartPayment(fines, payments))
        assertEquals(null, payBlockedHint(payments))
    }

    @Test
    fun isCancellableOnlyForSubmittedCashPayments() {
        assertTrue(isCancellable(payment(PaymentStatus.SUBMITTED).copy(method = PaymentMethod.CASH)))
        assertFalse(isCancellable(payment(PaymentStatus.SUBMITTED).copy(method = PaymentMethod.UPI)))
        assertFalse(isCancellable(payment(PaymentStatus.PENDING).copy(method = PaymentMethod.CASH)))
        assertFalse(isCancellable(payment(PaymentStatus.VERIFIED).copy(method = PaymentMethod.CASH)))
        assertFalse(isCancellable(payment(PaymentStatus.REJECTED).copy(method = PaymentMethod.CASH)))
    }

    @Test
    fun cancelPaymentCancelsAndRefreshesThePaymentList() {
        val api = FakePaymentApi()
        val viewModel =
            FinesViewModel(
                tokenManager = FakeTokenManager(),
                requestApiService = UnusedRequestApi(),
                paymentApi = api,
                initialPayments = listOf(payment(PaymentStatus.SUBMITTED).copy(method = PaymentMethod.CASH)),
                loadOnStart = false,
            )

        viewModel.cancelPayment("pay-1")

        assertEquals("pay-1", api.cancelledId)
        assertEquals(1, api.listCalls)
        assertTrue(viewModel.payments.isEmpty())
    }

    @Test
    fun cancelPaymentSurfacesErrorsOnTheSharedMessageSlot() {
        val api = FakePaymentApi()
        api.onCancel = { throw AppHttpException(409, "not cancellable", PaymentErrorCodes.PAYMENT_NOT_CANCELLABLE) }
        val viewModel =
            FinesViewModel(
                tokenManager = FakeTokenManager(),
                requestApiService = UnusedRequestApi(),
                paymentApi = api,
                loadOnStart = false,
            )

        viewModel.cancelPayment("pay-1")

        assertNotNull(viewModel.errorMessage)
    }

    private fun payment(status: PaymentStatus) =
        Payment(
            id = "pay-1",
            amount = 10,
            status = status,
            createdAt = "2026-11-17T10:00:00Z",
        )

    private class FakeTokenManager : TokenManager {
        private val _token = MutableStateFlow<String?>("token")
        override val token: Flow<String?> = _token

        override suspend fun saveToken(token: String) {
            _token.value = token
        }

        override suspend fun clearToken() {
            _token.value = null
        }
    }

    private class UnusedRequestApi : RequestApiService(HttpClient {}, "http://localhost") {
        override suspend fun getRequests(
            token: String,
            status: String?,
            mine: Boolean,
        ): RequestsResponse = error("unused")
    }

    private class FakePaymentApi : PaymentApi(HttpClient {}, "http://localhost") {
        var cancelledId: String? = null
        var listCalls = 0
        var onCancel: (suspend () -> Unit)? = null

        override suspend fun cancelPayment(
            token: String,
            paymentId: String,
        ): CancelPaymentResponse {
            onCancel?.invoke()
            cancelledId = paymentId
            return CancelPaymentResponse(ok = true)
        }

        override suspend fun listMyPayments(token: String): MyPaymentsResponse {
            listCalls++
            return MyPaymentsResponse(emptyList())
        }
    }
}
