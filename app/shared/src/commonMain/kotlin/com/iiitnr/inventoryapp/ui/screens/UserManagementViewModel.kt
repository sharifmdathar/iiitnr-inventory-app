package com.iiitnr.inventoryapp.ui.screens

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.iiitnr.inventoryapp.data.api.UserApiService
import com.iiitnr.inventoryapp.data.models.UpdateUserRequest
import com.iiitnr.inventoryapp.data.models.User
import com.iiitnr.inventoryapp.data.models.UserRole
import com.iiitnr.inventoryapp.data.storage.TokenManager
import com.iiitnr.inventoryapp.utils.toAppError
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlin.time.Duration.Companion.milliseconds

class UserManagementViewModel(
    private val tokenManager: TokenManager,
    private val userApiService: UserApiService,
) : ViewModel() {
    var users by mutableStateOf<List<User>>(emptyList())
        private set
    var isLoading by mutableStateOf(value = true)
        private set
    var errorMessage by mutableStateOf<String?>(null)
        private set
    var totalCount by mutableStateOf(0)
        private set
    var currentOffset by mutableStateOf(0)
        private set
    var searchQuery by mutableStateOf("")
        private set

    /** `null` means "All roles". Applied by the server, like the audit log action filter. */
    var roleFilter by mutableStateOf<UserRole?>(null)
        private set

    val pageSize = 50

    private var searchJob: Job? = null
    private var loadJob: Job? = null
    private var latestRequestId = 0

    init {
        loadUsers()
    }

    /**
     * Loads the page for the current search, role and offset. A newer call
     * cancels the previous one, and [latestRequestId] guarantees an older
     * response can never overwrite a newer one.
     */
    fun loadUsers() {
        loadJob?.cancel()
        val requestId = ++latestRequestId
        loadJob =
            viewModelScope.launch {
                if (users.isEmpty()) {
                    isLoading = true
                }
                errorMessage = null
                try {
                    fetchPage(requestId)
                } catch (e: Exception) {
                    if (e is CancellationException) throw e
                    val errorMsg = e.toAppError().message
                    if (requestId == latestRequestId && users.isEmpty()) {
                        errorMessage = errorMsg
                    }
                } finally {
                    if (requestId == latestRequestId) {
                        isLoading = false
                    }
                }
            }
    }

    private suspend fun fetchPage(requestId: Int) {
        val token = tokenManager.token.first() ?: return
        val response =
            userApiService.getUsers(
                token = token,
                limit = pageSize,
                offset = currentOffset,
                search = searchQuery.trim().ifBlank { null },
                role = roleFilter,
            )
        if (requestId != latestRequestId) return
        users = response.users
        totalCount = response.pagination.total
        errorMessage = null
    }

    fun onSearchQueryChange(query: String) {
        searchQuery = query
        currentOffset = 0
        searchJob?.cancel()
        searchJob =
            viewModelScope.launch {
                delay(SEARCH_DEBOUNCE)
                loadUsers()
            }
    }

    fun onRoleFilterChange(role: UserRole?) {
        if (role == roleFilter) return
        searchJob?.cancel()
        roleFilter = role
        currentOffset = 0
        loadUsers()
    }

    fun onNextPage() {
        searchJob?.cancel()
        currentOffset += pageSize
        loadUsers()
    }

    fun onPreviousPage() {
        searchJob?.cancel()
        currentOffset = (currentOffset - pageSize).coerceAtLeast(0)
        loadUsers()
    }

    fun updateUser(
        userId: String,
        request: UpdateUserRequest,
    ) {
        viewModelScope.launch {
            try {
                val token = tokenManager.token.first()
                if (token != null) {
                    userApiService.updateUser(token, userId, request)
                    loadUsers()
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorMessage = "Failed to update user: ${e.toAppError().message}"
            }
        }
    }

    private companion object {
        val SEARCH_DEBOUNCE = 300.milliseconds
    }
}
