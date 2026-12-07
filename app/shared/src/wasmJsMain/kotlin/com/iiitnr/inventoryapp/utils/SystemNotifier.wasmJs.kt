package com.iiitnr.inventoryapp.utils

// Browser notifications are out of scope: web stays in-app only.
fun createSystemNotifier(): SystemNotifier = NoOpSystemNotifier
