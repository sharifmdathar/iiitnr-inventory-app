package com.iiitnr.inventoryapp.utils

import java.awt.Desktop
import java.awt.Image
import java.awt.SystemTray
import java.awt.TrayIcon
import java.awt.image.BufferedImage
import java.net.URI
import javax.imageio.ImageIO

private const val TRAY_ICON_SIZE = 16

/**
 * Mirrors notifications into the OS notification centre through the permanent
 * tray icon: TrayIcon.displayMessage renders Windows 10+ toasts (archived in
 * the Action Centre) and the standard desktop balloon elsewhere.
 */
@Suppress("TooGenericExceptionCaught")
private class DesktopSystemNotifier : SystemNotifier {
    private val trayIcon: TrayIcon? = createTrayIcon()

    // TrayIcon delivers clicks without a per-message payload, so the most
    // recently shown message's URL is the best available mapping.
    private var lastShownUrl: String? = null

    init {
        trayIcon?.addActionListener { openLastShownUrl() }
    }

    override fun requestPermission() {
        // No notification permission concept on desktop; the tray icon is always available.
    }

    override fun show(notification: SystemNotification) {
        lastShownUrl = notification.openUrl
        try {
            trayIcon?.displayMessage(notification.title, notification.body, TrayIcon.MessageType.INFO)
        } catch (_: Exception) {
            // Best effort: the OS copy must never break in-app notifications.
        }
    }

    private fun openLastShownUrl() {
        val url = lastShownUrl ?: return
        try {
            Desktop.getDesktop().browse(URI(url))
        } catch (_: Exception) {
            // Best effort: the update link must never break the app.
        }
    }
}

@Suppress("TooGenericExceptionCaught")
private fun createTrayIcon(): TrayIcon? {
    if (!SystemTray.isSupported()) return null
    return try {
        val trayIcon = TrayIcon(loadTrayImage(), "IIITNR Inventory")
        trayIcon.isImageAutoSize = true
        SystemTray.getSystemTray().add(trayIcon)
        trayIcon
    } catch (_: Exception) {
        null
    }
}

private fun loadTrayImage(): Image =
    runCatching {
        DesktopSystemNotifier::class.java.getResourceAsStream("/icon.png")?.use { ImageIO.read(it) }
    }.getOrNull() ?: BufferedImage(TRAY_ICON_SIZE, TRAY_ICON_SIZE, BufferedImage.TYPE_INT_ARGB)

fun createSystemNotifier(): SystemNotifier = DesktopSystemNotifier()
