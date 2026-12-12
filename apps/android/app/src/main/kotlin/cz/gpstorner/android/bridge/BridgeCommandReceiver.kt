package cz.gpstorner.android.bridge

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import cz.gpstorner.android.MockLocationEngine
import cz.gpstorner.android.MockLocationService

/**
 * Receives commands from the GPSTorner Bridge on the computer:
 *   adb shell am broadcast -n cz.gpstorner.android/.bridge.BridgeCommandReceiver \
 *       -a cz.gpstorner.android.SET_LOCATION --es lat 50.0875000 --es lng 14.4213000
 *   adb shell am broadcast -n cz.gpstorner.android/.bridge.BridgeCommandReceiver -a cz.gpstorner.android.CLEAR_LOCATION
 * The result data is "OK" or "KO: <reason>", which the bridge reports to the user.
 * Protected by android.permission.DUMP in the manifest (held by adb shell, not by other apps).
 */
class BridgeCommandReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val err: String? = when (intent.action) {
            ACTION_SET -> {
                val lat = intent.getStringExtra("lat")?.toDoubleOrNull()
                val lng = intent.getStringExtra("lng")?.toDoubleOrNull()
                if (lat == null || lng == null) "missing lat/lng"
                else MockLocationEngine.set(ctx, lat, lng).also { if (it == null) MockLocationService.tryStart(ctx) }
            }
            ACTION_CLEAR -> { MockLocationService.stop(ctx); MockLocationEngine.clear(ctx) }
            else -> "unknown action"
        }
        // Ordered broadcast from `am broadcast` → the shell prints result code and data.
        resultCode = if (err == null) Activity.RESULT_OK else Activity.RESULT_CANCELED
        resultData = if (err == null) "OK" else "KO: $err"
    }

    companion object {
        const val ACTION_SET = "cz.gpstorner.android.SET_LOCATION"
        const val ACTION_CLEAR = "cz.gpstorner.android.CLEAR_LOCATION"
    }
}
