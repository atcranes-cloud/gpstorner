package cz.gpstorner.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper

/**
 * Optional foreground service: re-emits the current simulated location once per second so apps
 * that expect continuous updates keep receiving them while the bridge is idle (e.g. after a
 * teleport). Shows a persistent notification while a simulated location is active.
 */
class MockLocationService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private val tick = object : Runnable {
        override fun run() {
            if (MockLocationEngine.current == null) { stopSelf(); return }
            MockLocationEngine.refresh(this@MockLocationService)
            handler.postDelayed(this, 1000)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            MockLocationEngine.clear(this)
            stopSelf()
            return START_NOT_STICKY
        }
        val n = notification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else startForeground(NOTIF_ID, n)
        handler.removeCallbacks(tick)
        handler.post(tick)
        return START_NOT_STICKY
    }

    override fun onDestroy() { handler.removeCallbacks(tick); super.onDestroy() }

    private fun notification(): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.channel_name), NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 1, Intent(this, MockLocationService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_location)
            .setContentTitle(getString(R.string.notif_title))
            .setContentText(getString(R.string.notif_text))
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, getString(R.string.action_clear), stop).build())
            .build()
    }

    companion object {
        private const val CHANNEL = "simulation"
        private const val NOTIF_ID = 7420
        private const val ACTION_STOP = "cz.gpstorner.android.STOP_SERVICE"

        /** Start (or keep) the service. Android 12+ may refuse a start from the background – that is fine, the fix is already applied. */
        fun tryStart(ctx: Context): Boolean = try {
            ctx.startForegroundService(Intent(ctx, MockLocationService::class.java)); true
        } catch (e: IllegalStateException) { false } catch (e: SecurityException) { false }

        fun stop(ctx: Context) { ctx.stopService(Intent(ctx, MockLocationService::class.java)) }
    }
}
