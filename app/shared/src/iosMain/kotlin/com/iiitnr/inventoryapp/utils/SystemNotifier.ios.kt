package com.iiitnr.inventoryapp.utils

import kotlinx.cinterop.ExperimentalForeignApi
import platform.Foundation.NSObject
import platform.Foundation.NSURL
import platform.UIKit.UIApplication
import platform.UserNotifications.UNAuthorizationOptionAlert
import platform.UserNotifications.UNAuthorizationOptionBadge
import platform.UserNotifications.UNAuthorizationOptionSound
import platform.UserNotifications.UNMutableNotificationContent
import platform.UserNotifications.UNNotification
import platform.UserNotifications.UNNotificationPresentationOptionBanner
import platform.UserNotifications.UNNotificationPresentationOptionList
import platform.UserNotifications.UNNotificationPresentationOptionSound
import platform.UserNotifications.UNNotificationPresentationOptions
import platform.UserNotifications.UNNotificationRequest
import platform.UserNotifications.UNNotificationResponse
import platform.UserNotifications.UNNotificationSound
import platform.UserNotifications.UNUserNotificationCenter
import platform.UserNotifications.UNUserNotificationCenterDelegateProtocol

private const val USER_INFO_URL_KEY = "openUrl"

/**
 * Shows banners while the app is foregrounded: without a delegate the system
 * only delivers notifications to the OS notification centre while backgrounded.
 */
@OptIn(ExperimentalForeignApi::class)
private class ForegroundBannerDelegate : NSObject(), UNUserNotificationCenterDelegateProtocol {
    override fun userNotificationCenter(
        center: UNUserNotificationCenter,
        willPresentNotification: UNNotification,
        withCompletionHandler: (UNNotificationPresentationOptions) -> Unit,
    ) {
        withCompletionHandler(
            UNNotificationPresentationOptionBanner or
                UNNotificationPresentationOptionList or
                UNNotificationPresentationOptionSound,
        )
    }

    override fun userNotificationCenter(
        center: UNUserNotificationCenter,
        didReceiveNotificationResponse: UNNotificationResponse,
        withCompletionHandler: () -> Unit,
    ) {
        val urlString =
            didReceiveNotificationResponse.notification.request.content.userInfo[USER_INFO_URL_KEY]
                as? String
        val url = urlString?.let { NSURL.URLWithString(it) }
        if (url != null) {
            UIApplication.sharedApplication.openURL(url)
        }
        withCompletionHandler()
    }
}

@OptIn(ExperimentalForeignApi::class)
private class IosSystemNotifier : SystemNotifier {
    private val center = UNUserNotificationCenter.currentNotificationCenter()

    // Strong reference: UNUserNotificationCenter keeps its delegate weakly.
    private val bannerDelegate = ForegroundBannerDelegate()

    init {
        center.delegate = bannerDelegate
    }

    override fun requestPermission() {
        center.requestAuthorizationWithOptions(
            UNAuthorizationOptionAlert or UNAuthorizationOptionSound or UNAuthorizationOptionBadge,
        ) { _, _ -> }
    }

    override fun show(notification: SystemNotification) {
        val content =
            UNMutableNotificationContent().apply {
                setTitle(notification.title)
                notification.body?.let { body = it }
                sound = UNNotificationSound.defaultSound()
                notification.openUrl?.let { userInfo = mapOf<Any?, Any?>(USER_INFO_URL_KEY to it) }
            }
        val request = UNNotificationRequest.requestWithIdentifier(notification.id, content, null)
        center.addNotificationRequest(request, withCompletionHandler = null)
    }
}

fun createSystemNotifier(): SystemNotifier = IosSystemNotifier()
