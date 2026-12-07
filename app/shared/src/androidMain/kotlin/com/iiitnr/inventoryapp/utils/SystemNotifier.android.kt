package com.iiitnr.inventoryapp.utils

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.iiitnr.inventoryapp.shared.R
import java.lang.ref.WeakReference

private const val NOTIFICATION_CHANNEL_ID = "notifications"
private const val NOTIFICATION_CHANNEL_NAME = "Notifications"
private const val POST_NOTIFICATIONS_REQUEST_CODE = 4101

private object SystemNotifierActivityHolder {
    var activityRef: WeakReference<Activity>? = null
}

fun setSystemNotificationActivity(activity: Activity) {
    SystemNotifierActivityHolder.activityRef = WeakReference(activity)
}

fun createSystemNotifier(platformContext: Any?): SystemNotifier {
    val context = platformContext as? Context ?: return NoOpSystemNotifier
    return AndroidSystemNotifier(context)
}

private class AndroidSystemNotifier(
    private val context: Context,
) : SystemNotifier {
    override fun requestPermission() {
        val activity = SystemNotifierActivityHolder.activityRef?.get()
        val needsPermission =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) !=
                PackageManager.PERMISSION_GRANTED
        if (needsPermission && activity != null) {
            ActivityCompat.requestPermissions(
                activity,
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                POST_NOTIFICATIONS_REQUEST_CODE,
            )
        }
    }

    override fun show(notification: SystemNotification) {
        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled()) return
        ensureChannel()
        val builder =
            NotificationCompat
                .Builder(context, NOTIFICATION_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(notification.title)
                .setAutoCancel(true)
                .setContentIntent(createContentIntent(notification))
        notification.body?.let { builder.setContentText(it) }
        manager.notify(notification.id.hashCode(), builder.build())
    }

    private fun createContentIntent(notification: SystemNotification): PendingIntent? {
        val urlIntent = notification.openUrl?.let { Intent(Intent.ACTION_VIEW, Uri.parse(it)) }
        val target =
            urlIntent?.takeIf { it.resolveActivity(context.packageManager) != null }
                ?: context.packageManager.getLaunchIntentForPackage(context.packageName)
                ?: return null
        target.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return PendingIntent.getActivity(
            context,
            0,
            target,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            manager?.createNotificationChannel(
                NotificationChannel(
                    NOTIFICATION_CHANNEL_ID,
                    NOTIFICATION_CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_DEFAULT,
                ),
            )
        }
    }
}
