package com.iiitnr.inventoryapp.ui.screens

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.iiitnr.inventoryapp.data.api.AuthApiService
import com.iiitnr.inventoryapp.data.api.ComponentApiService
import com.iiitnr.inventoryapp.data.api.RequestApiService
import com.iiitnr.inventoryapp.data.cache.ComponentsCache
import com.iiitnr.inventoryapp.data.cache.DraftCache
import com.iiitnr.inventoryapp.data.models.AppError
import com.iiitnr.inventoryapp.data.models.Component
import com.iiitnr.inventoryapp.data.models.ComponentLocation
import com.iiitnr.inventoryapp.data.models.ComponentRequest
import com.iiitnr.inventoryapp.data.models.CreateRequestPayload
import com.iiitnr.inventoryapp.data.models.MergeItemsPayload
import com.iiitnr.inventoryapp.data.models.Request
import com.iiitnr.inventoryapp.data.models.RequestItemPayload
import com.iiitnr.inventoryapp.data.models.User
import com.iiitnr.inventoryapp.data.models.UserRole
import com.iiitnr.inventoryapp.data.storage.TokenManager
import com.iiitnr.inventoryapp.ui.components.components.cartLabConflict
import com.iiitnr.inventoryapp.ui.components.components.filterComponents
import com.iiitnr.inventoryapp.ui.components.components.manageableLocationLabels
import com.iiitnr.inventoryapp.ui.components.components.validateComponentLocation
import com.iiitnr.inventoryapp.ui.components.requests.mergeCandidateRequests
import com.iiitnr.inventoryapp.utils.toAppError
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlin.time.Duration.Companion.milliseconds

class ComponentsViewModel(
    val tokenManager: TokenManager,
    private val authApiService: AuthApiService,
    private val componentApiService: ComponentApiService,
    private val requestApiService: RequestApiService,
    private val componentsCache: ComponentsCache? = null,
    private val draftCache: DraftCache? = null,
) : ViewModel() {
    var components by mutableStateOf<List<Component>>(emptyList())
        private set
    var isLoading by mutableStateOf(true)
        private set
    var isRefreshing by mutableStateOf(false)
        private set
    var errorMessage by mutableStateOf<String?>(null)
        private set
    var userRole by mutableStateOf<UserRole?>(null)
    var currentUser by mutableStateOf<User?>(null)
        private set
    var cartQuantities by mutableStateOf<Map<String, Int>>(emptyMap())

    val visibleLocationLabels: List<ComponentLocation>
        get() = ComponentLocation.entries

    /** Location labels the signed-in user may create or edit components in. */
    val editableLocationLabels: List<String>
        get() = manageableLocationLabels(currentUser)

    /** LAs cannot move an existing component to another lab; only admins can. */
    val canChangeEditingLocation: Boolean
        get() = currentUser?.role == UserRole.ADMIN || editingComponent == null

    var searchQuery by mutableStateOf("")
    var categoryFilter by mutableStateOf<Set<String>>(emptySet())
    var locationFilter by mutableStateOf<Set<ComponentLocation>>(emptySet())
    var myLabsOnly by mutableStateOf(false)

    val canFilterMyLabs: Boolean
        get() = currentUser?.role == UserRole.LA && editableLocationLabels.isNotEmpty()

    var showCartDialog by mutableStateOf(false)
    var cartError by mutableStateOf<String?>(null)
    var isSubmittingRequest by mutableStateOf(false)
        private set
    var isUploadingImage by mutableStateOf(false)
        private set
    var isImportingCsv by mutableStateOf(false)
        private set

    var facultyOptions by mutableStateOf<List<User>>(emptyList())
        private set

    private var _projectTitle by mutableStateOf("")
    var projectTitle: String
        get() = _projectTitle
        set(value) {
            if (_projectTitle == value) return
            _projectTitle = value
            persistDraft()
        }

    private var _selectedFacultyId by mutableStateOf<String?>(null)
    var selectedFacultyId: String?
        get() = _selectedFacultyId
        set(value) {
            if (_selectedFacultyId == value) return
            _selectedFacultyId = value
            persistDraft()
        }

    var isLoadingFaculty by mutableStateOf(false)
        private set
    var pendingRequestsCount by mutableStateOf(0)
        private set

    /** The user's own PENDING requests a new submission could be merged into. */
    var mergeCandidates by mutableStateOf<List<Request>>(emptyList())
        private set
    var selectedMergeRequestId by mutableStateOf<String?>(null)
        private set
    var showMergeChoiceDialog by mutableStateOf(false)

    var editingComponent by mutableStateOf<Component?>(null)
    var showDeleteDialog by mutableStateOf<Component?>(null)

    private val _snackbarMessages = MutableSharedFlow<String>()
    val snackbarMessages = _snackbarMessages.asSharedFlow()

    private var currentUserId: String? = null

    private var isRestoringDraft = false

    val filteredComponents: List<Component>
        get() =
            filterComponents(
                components,
                searchQuery,
                categoryFilter,
                locationFilter,
                myLabsOnly && canFilterMyLabs,
                editableLocationLabels,
            )

    init {
        loadInitialData()
        startPolling()
        observeCache()
    }

    private fun loadInitialData() {
        viewModelScope.launch {
            loadUserData()
            loadComponents(pollingMode = false)
            loadFaculty()
        }
    }

    private fun startPolling() {
        viewModelScope.launch {
            while (true) {
                delay(8000.milliseconds)
                if (errorMessage == null && !isLoading && !isRefreshing) {
                    loadComponents(pollingMode = true)
                }
            }
        }
    }

    private fun observeCache() {
        viewModelScope.launch {
            componentsCache?.componentsFlow()?.collect { cached ->
                components = cached
                if (cached.isNotEmpty()) {
                    isLoading = false
                }
            }
        }
    }

    private fun loadUserData() {
        viewModelScope.launch {
            try {
                val token = tokenManager.token.first()
                if (token != null) {
                    val response = authApiService.getMe(token)
                    currentUser = response.user
                    userRole = response.user.role
                    currentUserId = response.user.id
                    restoreDraft()
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
            }
        }
    }

    /**
     * Restores the request the user was putting together, clamping quantities
     * to the stock that is available now.
     */
    private suspend fun restoreDraft() {
        val userId = currentUserId ?: return
        val cache = draftCache ?: return

        isRestoringDraft = true
        try {
            val items = cache.getItems(userId)
            val quantities =
                items
                    .mapNotNull { item ->
                        val available = item.availableQuantity ?: return@mapNotNull null
                        val quantity = item.quantity.coerceIn(0, available)
                        if (quantity > 0) item.componentId to quantity else null
                    }.toMap()

            val draft = cache.getDraft(userId)

            // The user may already have started a new cart while the draft
            // was being read — never overwrite that.
            if (cartQuantities.isNotEmpty()) return

            if (quantities.isNotEmpty() || draft?.projectTitle != null || draft?.targetFacultyId != null) {
                cartQuantities = quantities
                _projectTitle = draft?.projectTitle.orEmpty()
                _selectedFacultyId = draft?.targetFacultyId

                // Store the reconciled draft, so the stale lines are dropped.
                cache.save(
                    userId = userId,
                    quantities = quantities,
                    projectTitle = _projectTitle,
                    targetFacultyId = _selectedFacultyId,
                )
            }
        } catch (e: Exception) {
            if (e is CancellationException) throw e
        } finally {
            isRestoringDraft = false
        }
    }

    private fun persistDraft() {
        if (isRestoringDraft) return
        val userId = currentUserId ?: return
        val cache = draftCache ?: return

        viewModelScope.launch {
            try {
                cache.save(
                    userId = userId,
                    quantities = cartQuantities,
                    projectTitle = _projectTitle,
                    targetFacultyId = _selectedFacultyId,
                )
            } catch (e: Exception) {
                if (e is CancellationException) throw e
            }
        }
    }

    fun loadComponents(pollingMode: Boolean = false) {
        viewModelScope.launch {
            if (pollingMode && isRefreshing) return@launch

            if (pollingMode) {
                isRefreshing = true
            } else {
                if (components.isEmpty()) {
                    isLoading = true
                } else {
                    isRefreshing = true
                }
                errorMessage = null
            }

            try {
                val token = tokenManager.token.first()
                if (token != null) {
                    val response = componentApiService.getComponents(token)
                    if (componentsCache != null) {
                        componentsCache.save(response.components, null)
                    } else {
                        components = response.components
                    }
                    errorMessage = null
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                reportComponentLoadFailure(e, pollingMode)
            } finally {
                if (pollingMode) {
                    isRefreshing = false
                } else {
                    isLoading = false
                    isRefreshing = false
                }
            }
        }
    }

    private suspend fun reportComponentLoadFailure(
        e: Throwable,
        pollingMode: Boolean,
    ) {
        val appError = e.toAppError()
        if (appError is AppError.Unauthorized) return

        if (!pollingMode) {
            if (components.isEmpty()) {
                errorMessage = appError.message
            } else {
                _snackbarMessages.emit("Network error: Using cached data")
            }
        }
    }

    private fun loadFaculty() {
        viewModelScope.launch {
            isLoadingFaculty = true
            try {
                val token = tokenManager.token.first()
                if (token != null) {
                    val response = requestApiService.getFaculty(token)
                    facultyOptions = response.faculty
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
            } finally {
                isLoadingFaculty = false
            }
        }
    }

    fun updateCartQuantity(
        component: Component,
        delta: Int,
    ) {
        val currentQty = cartQuantities[component.id] ?: 0
        val newQty = (currentQty + delta).coerceIn(0, component.availableQuantity)

        if (newQty > currentQty) {
            val conflict = cartLabConflict(components.filter { it.id in cartQuantities }, component)
            if (conflict != null) {
                if (showCartDialog) cartError = conflict
                _snackbarMessages.tryEmit(conflict)
                return
            }
        }

        cartQuantities =
            if (newQty > 0) {
                cartQuantities + (component.id to newQty)
            } else {
                cartQuantities - component.id
            }
        persistDraft()
    }

    fun removeFromCart(componentId: String) {
        cartQuantities = cartQuantities - componentId
        persistDraft()
    }

    fun clearCart() {
        cartQuantities = emptyMap()
        _projectTitle = ""
        _selectedFacultyId = null
        clearPersistedDraft()
    }

    private fun clearPersistedDraft() {
        val userId = currentUserId ?: return
        val cache = draftCache ?: return

        viewModelScope.launch {
            try {
                cache.clear(userId)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
            }
        }
    }

    /**
     * Submitting checks first whether the user already has a pending request:
     * if so, the merge-choice dialog offers to add the cart to it instead of
     * creating a second request.
     */
    fun submitRequest() {
        val facultyId = selectedFacultyId
        val title = projectTitle.trim()

        if (facultyId == null) {
            cartError = "Please select a faculty"
            return
        }
        if (title.isBlank()) {
            cartError = "Please enter a project title"
            return
        }

        viewModelScope.launch {
            isSubmittingRequest = true
            cartError = null
            try {
                val token = tokenManager.token.first()
                if (token != null) {
                    val cartLab =
                        components
                            .filter { it.id in cartQuantities }
                            .mapNotNull { ComponentLocation.fromRaw(it.location) }
                            .firstOrNull()
                    val pending =
                        mergeCandidateRequests(
                            requestApiService.getMyPendingRequests(token).requests,
                            currentUserId,
                            cartLab,
                        )
                    if (pending.isNotEmpty()) {
                        mergeCandidates = pending
                        selectedMergeRequestId = pending.first().id
                        showMergeChoiceDialog = true
                    } else {
                        createRequest(token, facultyId, title)
                    }
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                handleSubmitFailure(e, "submit request")
            } finally {
                isSubmittingRequest = false
            }
        }
    }

    fun selectMergeCandidate(requestId: String) {
        selectedMergeRequestId = requestId
    }

    fun dismissMergeChoice() {
        showMergeChoiceDialog = false
    }

    /** Adds the cart to the chosen pending request, keeping its title and faculty. */
    fun submitMerge() {
        val requestId = selectedMergeRequestId ?: return
        viewModelScope.launch {
            isSubmittingRequest = true
            cartError = null
            try {
                val token = tokenManager.token.first()
                if (token != null) {
                    requestApiService.mergeIntoRequest(
                        token = token,
                        id = requestId,
                        payload = MergeItemsPayload(items = cartItemPayloads()),
                    )
                    finishSubmit("Items merged into your pending request")
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                handleSubmitFailure(e, "merge items")
                // The merge target may have moved on (approved, rejected, …);
                // the next submit re-checks what is still pending.
                showMergeChoiceDialog = false
            } finally {
                isSubmittingRequest = false
            }
        }
    }

    fun submitAsNewRequest() {
        val facultyId = selectedFacultyId
        val title = projectTitle.trim()

        if (facultyId == null) {
            cartError = "Please select a faculty"
            return
        }
        if (title.isBlank()) {
            cartError = "Please enter a project title"
            return
        }

        viewModelScope.launch {
            isSubmittingRequest = true
            cartError = null
            try {
                val token = tokenManager.token.first()
                if (token != null) {
                    createRequest(token, facultyId, title)
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                handleSubmitFailure(e, "submit request")
                showMergeChoiceDialog = false
            } finally {
                isSubmittingRequest = false
            }
        }
    }

    private fun cartItemPayloads(): List<RequestItemPayload> =
        cartQuantities.map { (id, qty) ->
            RequestItemPayload(componentId = id, quantity = qty)
        }

    private suspend fun createRequest(
        token: String,
        facultyId: String,
        title: String,
    ) {
        requestApiService.createRequest(
            token = token,
            payload =
                CreateRequestPayload(
                    items = cartItemPayloads(),
                    targetFacultyId = facultyId,
                    projectTitle = title,
                ),
        )
        finishSubmit("Request submitted successfully")
    }

    private suspend fun finishSubmit(message: String) {
        clearCart()
        showCartDialog = false
        showMergeChoiceDialog = false
        _snackbarMessages.emit(message)
        loadComponents(pollingMode = true)
    }

    private suspend fun handleSubmitFailure(
        e: Exception,
        action: String,
    ) {
        val reason = e.toAppError().message
        cartError = "Failed to $action: $reason. Stock was refreshed; adjust quantities."
        loadComponents()
    }

    fun deleteComponent(component: Component) {
        viewModelScope.launch {
            try {
                val token = tokenManager.token.first()
                if (token != null) {
                    componentApiService.deleteComponent(token, component.id)
                    loadComponents(pollingMode = true)
                    _snackbarMessages.emit("Component deleted successfully")
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                _snackbarMessages.emit("Failed to delete component: ${e.toAppError().message}")
            } finally {
                showDeleteDialog = null
            }
        }
    }

    fun saveComponent(
        request: ComponentRequest,
        onDismiss: () -> Unit,
    ) {
        val validationError = validateComponentLocation(request.location, currentUser)
        if (validationError != null) {
            _snackbarMessages.tryEmit(validationError)
            return
        }
        val normalizedRequest =
            request.copy(
                location = ComponentLocation.fromRaw(request.location)?.apiValue ?: request.location,
            )
        viewModelScope.launch {
            try {
                val token = tokenManager.token.first()
                if (token != null) {
                    if (editingComponent != null) {
                        componentApiService.updateComponent(
                            token,
                            editingComponent!!.id,
                            normalizedRequest,
                        )
                    } else {
                        componentApiService.createComponent(
                            token,
                            normalizedRequest,
                        )
                    }
                    onDismiss()
                    editingComponent = null
                    loadComponents()
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                _snackbarMessages.emit("Failed to save component: ${e.toAppError().message}")
            }
        }
    }

    fun importComponentsFromCsv(csvContent: String) {
        if (csvContent.isBlank()) {
            _snackbarMessages.tryEmit("Import cancelled: file is empty")
            return
        }
        viewModelScope.launch {
            isImportingCsv = true
            try {
                val token = tokenManager.token.first()
                if (token != null) {
                    val response =
                        componentApiService.importComponentsCsv(
                            token,
                            csvContent,
                        )
                    loadComponents(pollingMode = true)
                    _snackbarMessages.emit("Imported ${response.imported} component(s) successfully")
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                _snackbarMessages.emit("Failed to import components: ${e.toAppError().message}")
            } finally {
                isImportingCsv = false
            }
        }
    }

    fun exportComponentsCsv(onResult: (String?) -> Unit) {
        val role = userRole
        if (role !in setOf(UserRole.ADMIN, UserRole.LA, UserRole.FACULTY)) {
            onResult(null)
            return
        }
        if (components.isEmpty()) {
            onResult(null)
            return
        }

        viewModelScope.launch {
            try {
                val token = tokenManager.token.first()
                if (token != null) {
                    onResult(componentApiService.exportComponentsCsv(token))
                } else {
                    onResult(null)
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                onResult(null)
            }
        }
    }

    fun uploadImage(
        bytes: ByteArray,
        filename: String,
    ) {
        val componentId = editingComponent?.id ?: return
        viewModelScope.launch {
            isUploadingImage = true
            try {
                val token = tokenManager.token.first()
                if (token != null) {
                    val response =
                        componentApiService.uploadImage(
                            token,
                            componentId,
                            bytes,
                            filename,
                        )
                    editingComponent = response.component
                    loadComponents(pollingMode = true)
                    _snackbarMessages.emit("Image uploaded successfully")
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                _snackbarMessages.emit("Failed to upload image: ${e.toAppError().message}")
            } finally {
                isUploadingImage = false
            }
        }
    }

    fun removeImage() {
        val componentId = editingComponent?.id ?: return
        viewModelScope.launch {
            try {
                val token = tokenManager.token.first()
                if (token != null) {
                    componentApiService.deleteImage(token, componentId)
                    loadComponents()
                    _snackbarMessages.emit("Image removed successfully")
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                _snackbarMessages.emit("Failed to remove image: ${e.toAppError().message}")
            }
        }
    }
}
