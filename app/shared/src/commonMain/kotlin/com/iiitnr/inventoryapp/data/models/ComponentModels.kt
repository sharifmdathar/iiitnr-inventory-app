package com.iiitnr.inventoryapp.data.models

import kotlinx.serialization.Serializable

enum class ComponentCategory(
    val label: String,
) {
    SENSORS("Sensors"),
    ACTUATORS("Actuators"),
    MICROCONTROLLERS("Microcontrollers"),
    MICROPROCESSORS("Microprocessors"),
    OTHERS(
        "Others",
    ), ;

    companion object {
        val labels: List<String> = entries.map { it.label }
    }
}

enum class ComponentLocation(
    val label: String,
) {
    IOT_LAB("IoT Lab"),
    ROBO_LAB("Robo Lab"),
    VLSI_LAB("VLSI Lab"), ;

    /** Canonical value stored by the backend (`IoT_Lab`, `Robo_Lab`, `VLSI_Lab`). */
    val apiValue: String
        get() = label.replace(' ', '_')

    companion object {
        val labels: List<String> = entries.map { it.label }

        /** Parses an API value (`IoT_Lab`), enum name (`IOT_LAB`), or display label (`IoT Lab`). */
        fun fromRaw(raw: String?): ComponentLocation? {
            val trimmed = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return null
            return entries.firstOrNull {
                it.name.equals(trimmed, ignoreCase = true) ||
                    it.label.equals(trimmed, ignoreCase = true)
            }
        }

        /** Human label for any stored or user-entered lab value, falling back to cleaned text. */
        fun labelOf(raw: String): String = fromRaw(raw)?.label ?: raw.replace('_', ' ')

        /** True when [first] and [second] denote the same lab regardless of label/enum casing. */
        fun matches(
            first: String?,
            second: String?,
        ): Boolean {
            val parsedFirst = fromRaw(first)
            val parsedSecond = fromRaw(second)
            return if (parsedFirst != null && parsedSecond != null) {
                parsedFirst == parsedSecond
            } else {
                first != null && second != null && first.trim().equals(second.trim(), ignoreCase = true)
            }
        }
    }
}

@Serializable
data class Component(
    val id: String,
    val name: String,
    val description: String? = null,
    val imageUrl: String? = null,
    val totalQuantity: Int,
    val availableQuantity: Int,
    val category: String? = null,
    val location: String? = null,
    val createdAt: String,
    val updatedAt: String,
)

@Serializable
data class ComponentRequest(
    val name: String,
    val description: String? = null,
    val imageUrl: String? = null,
    val totalQuantity: Int = 0,
    val availableQuantity: Int? = null,
    val category: String? = null,
    val location: String? = null,
)

@Serializable
data class ComponentsResponse(
    val components: List<Component>,
    val lastModified: String? = null,
)

@Serializable
data class ComponentResponse(
    val component: Component,
)

@Serializable
data class BulkImportResponse(
    val imported: Int,
)
