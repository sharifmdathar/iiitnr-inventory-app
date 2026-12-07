package com.iiitnr.inventoryapp.ui.screens.payment

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.iiitnr.inventoryapp.data.api.PaymentApi
import com.iiitnr.inventoryapp.data.models.AppHttpException
import com.iiitnr.inventoryapp.data.models.Payment
import com.iiitnr.inventoryapp.data.models.PaymentConfig
import com.iiitnr.inventoryapp.data.models.PaymentErrorCodes
import com.iiitnr.inventoryapp.data.models.PaymentMethod
import com.iiitnr.inventoryapp.data.models.PaymentUpiInfo
import com.iiitnr.inventoryapp.data.storage.TokenManager
import com.iiitnr.inventoryapp.ui.platform.ProofPicker
import com.iiitnr.inventoryapp.utils.IntentLauncher
import com.iiitnr.inventoryapp.utils.LaunchResult
import com.iiitnr.inventoryapp.utils.UpiUri
import com.iiitnr.inventoryapp.utils.toAppError
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

sealed interface PaymentUiState {
    data object Idle : PaymentUiState

    /** Both payment methods are available; the student picks one. */
    data object ChoosingMethod : PaymentUiState

    data object CreatingIntent : PaymentUiState

    /** Creating the payment intent and marking it as cash. */
    data object CreatingCashRequest : PaymentUiState

    /** A cash payment is waiting to be handed over at the office. */
    data class CashRequested(
        val payment: Payment,
    ) : PaymentUiState

    /** Cancelling a cash request before continuing. */
    data object Cancelling : PaymentUiState

    data class IntentReady(
        val payment: Payment,
        val upi: PaymentUpiInfo,
    ) : PaymentUiState

    data object AwaitingReturn : PaymentUiState

    data class EnteringUtr(
        val payment: Payment,
        val utr: String = "",
        val proof: ByteArray? = null,
        val proofMime: String? = null,
        val submitError: String? = null,
    ) : PaymentUiState

    data object Submitting : PaymentUiState

    data class Submitted(
        val payment: Payment,
    ) : PaymentUiState

    data class QrFallback(
        val payment: Payment,
        val upi: PaymentUpiInfo,
        val uri: String,
    ) : PaymentUiState

    data class Error(
        val message: String,
    ) : PaymentUiState
}

private const val MAX_PROOF_BYTES = 10 * 1024 * 1024

/** A UTR is exactly 12 digits; the server re-checks the same rule. */
private const val UTR_LENGTH = 12

private val ALLOWED_PROOF_MIMES =
    setOf("image/jpeg", "image/png", "image/webp", "image/gif", "image/avif")

class PaymentViewModel(
    private val tokenManager: TokenManager,
    private val api: PaymentApi,
    private val launcher: IntentLauncher,
    private val picker: ProofPicker,
) : ViewModel() {
    var uiState: PaymentUiState by mutableStateOf(PaymentUiState.Idle)
        private set

    /** Session token stream; screens use it for authenticated proof images. */
    val token: Flow<String?> get() = tokenManager.token

    /** True only when the UTR is exactly 12 digits and a screenshot is attached. */
    val canSubmit: Boolean
        get() =
            (uiState as? PaymentUiState.EnteringUtr)?.let { state ->
                state.utr.length == UTR_LENGTH && state.proof != null && state.proofMime != null
            } ?: false

    /** Whether the deployment offers UPI at all (cash-only ones do not). */
    var upiEnabled: Boolean = true
        private set

    private var currentPayment: Payment? = null

    /** The last start mode ("new" / "resume"); error retries replay it. */
    private var flowStart: String = "new"

    /** Entry point of the payment screen; replaces the old auto-onPayTapped. */
    fun onStartFlow(start: String) {
        flowStart = start
        if (start == "resume") {
            // PENDING strictly means "UPI in flight": re-enter the UTR flow.
            onResumePendingPayment()
        } else {
            onStartNewPayment()
        }
    }

    private fun onStartNewPayment() {
        viewModelScope.launch {
            try {
                val token = tokenManager.token.first()
                if (token == null) {
                    uiState = PaymentUiState.Error("No authentication token")
                    return@launch
                }
                val config = api.getPaymentConfig(token)
                upiEnabled = config.upiEnabled
                if (PaymentMethod.UPI in availablePaymentMethods(config)) {
                    uiState = PaymentUiState.ChoosingMethod
                } else {
                    // Cash-only deployment: no chooser, go straight to cash.
                    onPayCashTapped()
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                uiState = PaymentUiState.Error(e.toAppError().message)
            }
        }
    }

    /** The student chose UPI: create the intent and hand off to the UPI app. */
    fun onPayUpiTapped() {
        if (uiState is PaymentUiState.CreatingIntent) return
        uiState = PaymentUiState.CreatingIntent
        viewModelScope.launch {
            try {
                val token = tokenManager.token.first()
                if (token == null) {
                    uiState = PaymentUiState.Error("No authentication token")
                    return@launch
                }
                val response = api.createPaymentIntent(token)
                currentPayment = response.payment
                val upi = response.upi
                if (upi == null) {
                    // UPI was disabled after the chooser was rendered.
                    uiState = PaymentUiState.Error("UPI payments are not available")
                    return@launch
                }
                val uri =
                    UpiUri.build(
                        amount = response.payment.amount,
                        vpa = upi.upiVpa,
                        payee = upi.payeeName,
                    )
                uiState = PaymentUiState.IntentReady(response.payment, upi)
                uiState = launchResultState(launcher.launchUpi(uri), uri, response.payment, upi)
            } catch (e: CancellationException) {
                throw e
            } catch (e: AppHttpException) {
                uiState = PaymentUiState.Error(friendlyPaymentMessage(e))
            } catch (e: Exception) {
                uiState = PaymentUiState.Error(e.toAppError().message)
            }
        }
    }

    /** The student chose cash: create the intent and mark it for the office. */
    fun onPayCashTapped() {
        if (uiState is PaymentUiState.CreatingCashRequest) return
        uiState = PaymentUiState.CreatingCashRequest
        viewModelScope.launch {
            try {
                val token = tokenManager.token.first()
                if (token == null) {
                    uiState = PaymentUiState.Error("No authentication token")
                    return@launch
                }
                // Reuses (and refreshes) any existing PENDING row server-side,
                // so a PENDING UPI intent can be switched to cash here.
                val created = api.createPaymentIntent(token)
                currentPayment = created.payment
                val requested =
                    try {
                        api.submitCashPayment(token, created.payment.id).payment
                    } catch (e: AppHttpException) {
                        if (e.errorCode != PaymentErrorCodes.PAYMENT_NOT_PENDING) throw e
                        // Already submitted server-side (e.g. a retry after a
                        // lost response): recover to the cash-requested screen.
                        created.payment
                    }
                uiState = PaymentUiState.CashRequested(requested)
            } catch (e: CancellationException) {
                throw e
            } catch (e: AppHttpException) {
                uiState = PaymentUiState.Error(friendlyPaymentMessage(e))
            } catch (e: Exception) {
                uiState = PaymentUiState.Error(e.toAppError().message)
            }
        }
    }

    /**
     * Cancels the cash request and only then runs [onDone] (the screen's
     * "back to Fines" navigation), so the user leaves once the cancel landed.
     */
    fun onCancelCashRequest(onDone: () -> Unit) {
        val payment = (uiState as? PaymentUiState.CashRequested)?.payment ?: return
        cancelCashRequest(payment) { onDone() }
    }

    /** Cancels the cash request and starts the UPI flow on the fresh slot. */
    fun onCancelAndPayUpi() {
        val payment = (uiState as? PaymentUiState.CashRequested)?.payment ?: return
        cancelCashRequest(payment) { onPayUpiTapped() }
    }

    private fun cancelCashRequest(
        payment: Payment,
        onDone: () -> Unit,
    ) {
        if (uiState is PaymentUiState.Cancelling) return
        uiState = PaymentUiState.Cancelling
        viewModelScope.launch {
            try {
                val token = tokenManager.token.first()
                if (token == null) {
                    uiState = PaymentUiState.Error("No authentication token")
                    return@launch
                }
                api.cancelPayment(token, payment.id)
                onDone()
            } catch (e: CancellationException) {
                throw e
            } catch (e: AppHttpException) {
                uiState = PaymentUiState.Error(friendlyPaymentMessage(e))
            } catch (e: Exception) {
                uiState = PaymentUiState.Error(e.toAppError().message)
            }
        }
    }

    /** Re-enters the flow for a PENDING payment found via GET /payments/mine. */
    fun onResumePendingPayment() {
        viewModelScope.launch {
            try {
                val token = tokenManager.token.first()
                if (token == null) {
                    uiState = PaymentUiState.Error("No authentication token")
                    return@launch
                }
                val pending = api.listMyPayments(token).payments.firstOrNull { it.status.name == "PENDING" }
                if (pending == null) {
                    uiState = PaymentUiState.Idle
                } else {
                    currentPayment = pending
                    uiState = PaymentUiState.EnteringUtr(pending)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                uiState = PaymentUiState.Error(e.toAppError().message)
            }
        }
    }

    fun onLauncherResult(result: LaunchResult) {
        val state = uiState as? PaymentUiState.IntentReady ?: return
        val uri =
            UpiUri.build(
                amount = state.payment.amount,
                vpa = state.upi.upiVpa,
                payee = state.upi.payeeName,
            )
        uiState = launchResultState(result, uri, state.payment, state.upi)
    }

    fun onEnterUtrTapped() {
        val payment =
            when (val state = uiState) {
                is PaymentUiState.AwaitingReturn -> currentPayment
                is PaymentUiState.QrFallback -> state.payment
                else -> null
            } ?: currentPayment ?: return
        currentPayment = payment
        uiState = PaymentUiState.EnteringUtr(payment)
    }

    fun onUtrChanged(utr: String) {
        val state = uiState as? PaymentUiState.EnteringUtr ?: return
        uiState = state.copy(utr = utr.filter { it.isDigit() }.take(UTR_LENGTH), submitError = null)
    }

    fun onPickProof() {
        val state = uiState as? PaymentUiState.EnteringUtr ?: return
        viewModelScope.launch {
            try {
                val picked = picker.pick() ?: return@launch
                if (picked.bytes.size > MAX_PROOF_BYTES) {
                    uiState = state.copy(submitError = "Screenshot must be 10 MB or smaller")
                    return@launch
                }
                val mime = proofMime(picked.filename)
                if (mime == null || mime !in ALLOWED_PROOF_MIMES) {
                    uiState = state.copy(submitError = "Use a JPG, PNG, WebP, GIF or AVIF screenshot")
                    return@launch
                }
                uiState = state.copy(proof = picked.bytes, proofMime = mime, submitError = null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                uiState = state.copy(submitError = e.toAppError().message)
            }
        }
    }

    fun onSubmitTapped() {
        val state = uiState as? PaymentUiState.EnteringUtr ?: return
        val proof = state.proof
        val mime = state.proofMime
        if (!canSubmit || proof == null || mime == null) return
        val payment = state.payment
        currentPayment = payment

        uiState = PaymentUiState.Submitting
        viewModelScope.launch {
            try {
                val token = tokenManager.token.first()
                if (token == null) {
                    uiState = PaymentUiState.Error("No authentication token")
                    return@launch
                }
                val response =
                    api.submitPayment(
                        token = token,
                        paymentId = payment.id,
                        utr = state.utr.trim(),
                        proof = proof,
                        proofMime = mime,
                    )
                uiState = PaymentUiState.Submitted(response.payment)
            } catch (e: CancellationException) {
                throw e
            } catch (e: AppHttpException) {
                uiState =
                    if (e.errorCode == PaymentErrorCodes.PAYMENT_NOT_PENDING) {
                        // Already submitted server-side (e.g. a retry after a
                        // lost response): recover to the submitted screen.
                        PaymentUiState.Submitted(payment)
                    } else {
                        state.copy(submitError = friendlyPaymentMessage(e))
                    }
            } catch (e: Exception) {
                uiState = state.copy(submitError = e.toAppError().message)
            }
        }
    }

    fun onDismissError() {
        uiState =
            when (val state = uiState) {
                is PaymentUiState.Error -> PaymentUiState.Idle
                is PaymentUiState.EnteringUtr -> state.copy(submitError = null)
                else -> uiState
            }
    }

    fun onRetry() {
        if (uiState is PaymentUiState.Error) onStartFlow(flowStart)
    }
}

/**
 * Which payment methods the student may pick: UPI only when the deployment
 * has it configured, cash always (it needs no configuration).
 */
internal fun availablePaymentMethods(config: PaymentConfig): List<PaymentMethod> =
    buildList {
        if (config.upiEnabled) add(PaymentMethod.UPI)
        add(PaymentMethod.CASH)
    }

/** Maps a UPI hand-off outcome onto the next screen state. */
private fun launchResultState(
    result: LaunchResult,
    uri: String,
    payment: Payment,
    upi: PaymentUpiInfo,
): PaymentUiState =
    when (result) {
        LaunchResult.Launched -> PaymentUiState.AwaitingReturn
        LaunchResult.NoAppAvailable -> PaymentUiState.QrFallback(payment, upi, uri)
        is LaunchResult.Error -> PaymentUiState.Error(result.message)
    }

/** Student-friendly message for each backend payment error code. */
private suspend fun friendlyPaymentMessage(error: AppHttpException): String =
    when (error.errorCode) {
        PaymentErrorCodes.NO_UNPAID_FINES -> "No fines to pay"
        PaymentErrorCodes.PAYMENT_AWAITING_VERIFICATION -> "Your payment is awaiting verification"
        PaymentErrorCodes.PAYMENT_NOT_CANCELLABLE -> "This cash request can no longer be cancelled"
        PaymentErrorCodes.INVALID_UTR -> "Enter the 12-digit UTR from your payment receipt"
        PaymentErrorCodes.UTR_ALREADY_USED -> "This UTR has already been used for another payment"
        PaymentErrorCodes.UTR_BLOCKED -> "This UTR cannot be used again"
        else -> error.toAppError().message
    }

internal fun proofMime(filename: String): String? =
    when (filename.substringAfterLast('.', "").lowercase()) {
        "jpg", "jpeg" -> "image/jpeg"
        "png" -> "image/png"
        "webp" -> "image/webp"
        "gif" -> "image/gif"
        "avif" -> "image/avif"
        else -> null
    }
