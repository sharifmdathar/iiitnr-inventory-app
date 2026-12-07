package com.iiitnr.inventoryapp.ui.components.common

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.iiitnr.inventoryapp.data.models.Request
import com.iiitnr.inventoryapp.data.models.RequestStatus
import com.iiitnr.inventoryapp.data.models.UserRole
import com.iiitnr.inventoryapp.ui.theme.LocalIsDarkTheme
import com.iiitnr.inventoryapp.ui.theme.inventoryColors
import com.iiitnr.inventoryapp.utils.RequestResolution
import com.iiitnr.inventoryapp.utils.requestResolution

@Composable
fun StatusChip(
    status: RequestStatus,
    modifier: Modifier = Modifier,
) {
    StatusChip(status = status, resolution = null, modifier = modifier)
}

/** Resolution-aware chip: an ended request says how it ended, not just when. */
@Composable
fun StatusChip(
    request: Request,
    modifier: Modifier = Modifier,
) {
    StatusChip(status = request.status, resolution = requestResolution(request), modifier = modifier)
}

@Composable
private fun StatusChip(
    status: RequestStatus,
    resolution: RequestResolution?,
    modifier: Modifier,
) {
    val color = requestStatusColor(status = status, resolution = resolution)
    val label = requestStatusLabel(status = status, resolution = resolution)
    val isDark = LocalIsDarkTheme.current

    Surface(
        modifier =
            modifier
                .clip(RoundedCornerShape(8.dp))
                .semantics { contentDescription = "Request status: $label" },
        color = color.copy(alpha = if (isDark) 0.24f else 0.14f),
        contentColor = color,
        shape = RoundedCornerShape(8.dp),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
        )
    }
}

@Composable
fun requestStatusColor(request: Request): Color =
    requestStatusColor(status = request.status, resolution = requestResolution(request))

@Composable
fun requestStatusColor(
    status: RequestStatus,
    resolution: RequestResolution?,
): Color = endedColor(status = status, resolution = resolution) ?: requestStatusColor(status)

@Composable
fun requestStatusColor(status: RequestStatus): Color {
    val colors = MaterialTheme.inventoryColors
    return when (status) {
        RequestStatus.PENDING -> colors.warning
        RequestStatus.APPROVED -> colors.info
        RequestStatus.ISSUED -> colors.success
        RequestStatus.PARTIALLY_ISSUED -> colors.warning
        RequestStatus.REQUESTED_RENEW -> colors.warning
        RequestStatus.RENEWED -> colors.success
        RequestStatus.RETURNED -> colors.neutral
        RequestStatus.PARTIALLY_RETURNED -> colors.warning
        RequestStatus.EXPIRED -> colors.danger
        RequestStatus.REJECTED -> MaterialTheme.colorScheme.error
    }
}

/**
 * Ended requests colour by what is still outstanding, not by the raw status:
 * a settled return must not stay red forever. Null means "nothing special".
 */
@Composable
private fun endedColor(
    status: RequestStatus,
    resolution: RequestResolution?,
): Color? {
    val colors = MaterialTheme.inventoryColors
    return when {
        status == RequestStatus.EXPIRED && resolution == RequestResolution.NOT_RETURNED -> colors.danger
        status == RequestStatus.EXPIRED && resolution == RequestResolution.FINE_DUE -> colors.warning
        status == RequestStatus.EXPIRED && resolution == RequestResolution.RESOLVED -> colors.neutral
        status == RequestStatus.RETURNED && resolution == RequestResolution.FINE_DUE -> colors.warning
        else -> null
    }
}

fun requestStatusLabel(request: Request): String =
    requestStatusLabel(status = request.status, resolution = requestResolution(request))

fun requestStatusLabel(
    status: RequestStatus,
    resolution: RequestResolution?,
): String = endedLabel(status = status, resolution = resolution) ?: requestStatusLabel(status)

fun requestStatusLabel(status: RequestStatus): String =
    when (status) {
        RequestStatus.REQUESTED_RENEW -> "Renewal Requested"
        RequestStatus.PARTIALLY_ISSUED -> "Partially Issued"
        RequestStatus.PARTIALLY_RETURNED -> "Partially Returned"
        else ->
            status.name
                .lowercase()
                .split('_')
                .joinToString(" ") { part -> part.replaceFirstChar { it.uppercaseChar() } }
    }

/** Label for ended requests; null means "use the plain status label". */
private fun endedLabel(
    status: RequestStatus,
    resolution: RequestResolution?,
): String? =
    when {
        status == RequestStatus.EXPIRED && resolution == RequestResolution.NOT_RETURNED -> "Expired · not returned"
        status == RequestStatus.EXPIRED && resolution == RequestResolution.FINE_DUE -> "Expired · fine due"
        status == RequestStatus.EXPIRED && resolution == RequestResolution.RESOLVED -> "Expired · resolved"
        status == RequestStatus.RETURNED && resolution == RequestResolution.FINE_DUE -> "Returned · fine due"
        else -> null
    }

@Composable
fun userRoleColor(role: UserRole): Color {
    val colors = MaterialTheme.inventoryColors
    return when (role) {
        UserRole.ADMIN -> colors.danger
        UserRole.FACULTY -> colors.info
        UserRole.STUDENT -> colors.success
        UserRole.LA -> colors.warning
        UserRole.PENDING -> colors.pending
    }
}

@Composable
fun auditActionColor(action: String?): Color? {
    val colors = MaterialTheme.inventoryColors
    return when (action?.uppercase()) {
        "CREATE" -> colors.success
        "UPDATE" -> colors.info
        "DELETE" -> colors.danger
        "LOGIN" -> colors.actionPurple
        "LOGOUT" -> colors.neutral
        "REQUEST_STATUS_CHANGE" -> colors.warning
        "INVENTORY_ADJUST" -> colors.actionCyan
        else -> null
    }
}
