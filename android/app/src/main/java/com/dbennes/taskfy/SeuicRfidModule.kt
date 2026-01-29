package com.dbennes.taskfy

import android.content.*
import android.os.Bundle
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule.RCTDeviceEventEmitter

class SeuicRfidModule(private val reactCtx: ReactApplicationContext)
  : ReactContextBaseJavaModule(reactCtx) {

  private var receiver: BroadcastReceiver? = null

  override fun getName() = "SeuicRfid"

  @ReactMethod
  fun start() {
    if (receiver != null) return

    receiver = object : BroadcastReceiver() {
      override fun onReceive(ctx: Context?, intent: Intent?) {
        if (intent == null) return
        val action = intent.action ?: return
        val extras: Bundle = intent.extras ?: Bundle.EMPTY

        when (action) {
          // -> ACTION que você achou
          "com.android.server.scannerservice.broadcast" -> {
            // -> key confirmada por você
            val raw = extras.getString("scannerdata") ?: return

            val tokens = raw.split('\n','\r','\t',' ',',',';')
              .map { it.trim() }
              .filter { it.isNotEmpty() }

            val epcs = tokens
              .filter { it.matches(Regex("^[0-9A-Fa-f]{24,64}$")) } // 24..64 hex
              .map { it.uppercase() }
              .toSet()

            epcs.forEach { epc ->
              val map = Arguments.createMap().apply {
                putString("epc", epc)
                putDouble("ts", System.currentTimeMillis().toDouble())
                putString("action", action)
              }
              emit("onTag", map)
            }
          }

          // opcional: início de varredura
          "com.android.uhf.starscan" -> {
            val map = Arguments.createMap().apply {
              putString("state", "start")
              putDouble("ts", System.currentTimeMillis().toDouble())
              putString("action", action)
            }
            emit("onScan", map)
          }
        }
      }
    }

    val filter = IntentFilter().apply {
      addAction("com.android.server.scannerservice.broadcast")
      addAction("com.android.uhf.starscan")
    }
    reactCtx.registerReceiver(receiver, filter)
  }

  @ReactMethod
  fun stop() {
    receiver?.let { reactCtx.unregisterReceiver(it) }
    receiver = null
  }

  override fun onCatalystInstanceDestroy() {
    stop()
    super.onCatalystInstanceDestroy()
  }

  private fun emit(event: String, params: WritableMap) {
    reactCtx.getJSModule(RCTDeviceEventEmitter::class.java).emit(event, params)
  }
}
