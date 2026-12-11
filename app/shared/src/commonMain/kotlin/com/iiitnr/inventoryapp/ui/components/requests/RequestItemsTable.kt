package com.iiitnr.inventoryapp.ui.components.requests

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.iiitnr.inventoryapp.data.models.Request
import com.iiitnr.inventoryapp.data.models.RequestItem
import com.iiitnr.inventoryapp.ui.components.common.InventoryTable
import com.iiitnr.inventoryapp.ui.components.common.TableColumn
import com.iiitnr.inventoryapp.ui.components.components.ComponentImage
import com.iiitnr.inventoryapp.ui.theme.inventoryColors

private val WideTableMinWidth = 520.dp
private const val OUTCOME_WEIGHT = 0.14f
private const val COMPACT_RET_WEIGHT = 0.32f
private const val COMPACT_RET_EXTRA = 0.08f

private fun outcomeLines(item: RequestItem): List<String> =
    listOfNotNull(
        item.consumedQuantity.takeIf { it > 0 }?.let { "$it consumed" },
        item.lostQuantity.takeIf { it > 0 }?.let { "$it lost" },
    )

private fun componentColumn(weight: Float) =
    TableColumn<RequestItem>(
        header = "Component",
        weight = weight,
        content = { item ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                ComponentImage(
                    imageUrl = item.component?.imageUrl,
                    modifier = Modifier.size(36.dp).clip(RoundedCornerShape(4.dp)),
                )
                Spacer(modifier = Modifier.width(8.dp))
                Column {
                    Text(
                        text = item.component?.name ?: item.componentId ?: "Unknown",
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary,
                        maxLines = 1,
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                    )
                    item.component?.description?.let { desc ->
                        Text(
                            text = desc,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                        )
                    }
                }
            }
        },
    )

private fun numberColumn(
    header: String,
    weight: Float,
    value: (RequestItem) -> Int,
    activeColor: @Composable () -> Color,
    subtext: (RequestItem) -> List<String> = { emptyList() },
) = TableColumn<RequestItem>(
    header = header,
    weight = weight,
    alignment = Alignment.Center,
    content = { item ->
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                text = value(item).toString(),
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Bold,
                color = if (value(item) > 0) activeColor() else MaterialTheme.colorScheme.onSurfaceVariant,
            )
            subtext(item).forEach {
                Text(
                    text = it,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    },
)

private data class TableLayout(
    val showReq: Boolean,
    val showIssued: Boolean,
    val showSettled: Boolean,
    val splitOutcomes: Boolean,
    val hasLoss: Boolean,
    val componentWeight: Float,
    val reqWeight: Float,
)

private fun componentBaseWeight(
    hasIssued: Boolean,
    hasSettled: Boolean,
    showReq: Boolean,
): Float =
    when {
        !hasIssued && !hasSettled -> 0.75f
        hasIssued && !hasSettled -> if (showReq) 0.58f else 0.79f
        else -> if (showReq) 0.52f else 0.68f
    }

private fun tableLayout(
    items: List<RequestItem>,
    wide: Boolean,
): TableLayout {
    val hasIssued = items.any { it.fulfilledQuantity > 0 }
    val hasSettled = items.any { it.settledQuantity > 0 }
    val hasLoss = items.any { it.consumedQuantity > 0 || it.lostQuantity > 0 }
    val split = hasLoss && wide
    val showReq = (!hasIssued && !hasSettled) || items.any { it.quantity != it.fulfilledQuantity }
    val base = componentBaseWeight(hasIssued, hasSettled, showReq)
    return TableLayout(
        showReq = showReq,
        showIssued = hasIssued,
        showSettled = hasSettled,
        splitOutcomes = split,
        hasLoss = hasLoss,
        componentWeight =
            when {
                split -> (base - 2 * OUTCOME_WEIGHT).coerceAtLeast(0.3f)
                hasLoss && hasSettled -> base - COMPACT_RET_EXTRA
                else -> base
            },
        reqWeight = if (!hasIssued && !hasSettled) 0.25f else 0.21f,
    )
}

private fun reqColumn(weight: Float) =
    numberColumn(
        header = "REQ",
        weight = weight,
        value = { it.quantity },
        activeColor = { MaterialTheme.colorScheme.onSurface },
    )

private fun issuedColumn() =
    numberColumn(
        header = "ISS",
        weight = 0.21f,
        value = { it.fulfilledQuantity },
        activeColor = { MaterialTheme.inventoryColors.info },
    )

private fun returnedColumn(layout: TableLayout) =
    numberColumn(
        header = "RET",
        weight = if (layout.hasLoss && !layout.splitOutcomes) COMPACT_RET_WEIGHT else 0.16f,
        value = { it.returnedQuantity },
        activeColor = { MaterialTheme.inventoryColors.neutral },
        subtext = { if (layout.splitOutcomes) emptyList() else outcomeLines(it) },
    )

private fun lossColumns() =
    listOf(
        numberColumn(
            header = "CON",
            weight = OUTCOME_WEIGHT,
            value = { it.consumedQuantity },
            activeColor = { MaterialTheme.inventoryColors.neutral },
        ),
        numberColumn(
            header = "LOST",
            weight = OUTCOME_WEIGHT,
            value = { it.lostQuantity },
            activeColor = { MaterialTheme.inventoryColors.danger },
        ),
    )

private fun itemColumns(layout: TableLayout): List<TableColumn<RequestItem>> =
    buildList {
        add(componentColumn(layout.componentWeight))
        if (layout.showReq) add(reqColumn(layout.reqWeight))
        if (layout.showIssued) add(issuedColumn())
        if (layout.showSettled) add(returnedColumn(layout))
        if (layout.splitOutcomes) addAll(lossColumns())
    }

@Composable
internal fun RequestItemsTable(request: Request) {
    BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
        val layout = tableLayout(request.items, maxWidth >= WideTableMinWidth)
        InventoryTable(items = request.items, columns = itemColumns(layout))
    }
}
