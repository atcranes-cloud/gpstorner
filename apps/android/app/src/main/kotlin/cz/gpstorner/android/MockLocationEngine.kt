package cz.gpstorner.android

import android.app.AppOpsManager
import android.content.Context
import android.location.Location
import android.location.LocationManager
import android.location.provider.ProviderProperties
import android.os.Build
import android.os.Process
import android.os.SystemClock

/**
 * Applies a simulated location through Android's official test-provider API
 * (LocationManager.addTestProvider / setTestProviderLocation). This only works while GPSTorner is
 * selected in Developer options → "Select mock location app". Apps can still detect mock
 * locations (Location.isMock), and GPSTorner does not try to hide that.
 */
object MockLocationEngine {
    data class Fix(val lat: Double, val lng: Double, val at: Long)

    @Volatile var current: Fix? = null
        private set
    @Volatile var lastError: String? = null
        private set

    private fun providers(): List<String> = buildList {
        add(LocationManager.GPS_PROVIDER)
        add(LocationManager.NETWORK_PROVIDER)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(LocationManager.FUSED_PROVIDER)
    }

    fun isMockAppSelected(ctx: Context): Boolean {
        val ops = ctx.getSystemService(AppOpsManager::class.java)
        @Suppress("DEPRECATION")
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_MOCK_LOCATION, Process.myUid(), ctx.packageName)
        } else {
            @Suppress("DEPRECATION")
            ops.checkOpNoThrow(AppOpsManager.OPSTR_MOCK_LOCATION, Process.myUid(), ctx.packageName)
        }
        return mode == AppOpsManager.MODE_ALLOWED
    }

    /** @return null on success, otherwise a human-readable reason. */
    fun set(ctx: Context, lat: Double, lng: Double): String? {
        if (!lat.isFinite() || !lng.isFinite() || lat !in -90.0..90.0 || lng !in -180.0..180.0) return "invalid coordinates"
        if (!isMockAppSelected(ctx)) return fail("GPSTorner is not selected as mock location app (Developer options)")
        val lm = ctx.getSystemService(LocationManager::class.java)
        var applied = 0
        for (p in providers()) {
            try {
                ensureProvider(lm, p)
                lm.setTestProviderLocation(p, buildLocation(p, lat, lng))
                applied++
            } catch (e: SecurityException) {
                return fail("mock location permission missing: ${e.message}")
            } catch (e: IllegalArgumentException) {
                // provider not supported on this device (e.g. no network provider) – skip it
            }
        }
        if (applied == 0) return fail("no location provider accepted the test location")
        current = Fix(lat, lng, System.currentTimeMillis())
        lastError = null
        return null
    }

    /** Re-emit the current fix so apps waiting for fresh updates keep receiving them. */
    fun refresh(ctx: Context) { current?.let { set(ctx, it.lat, it.lng) } }

    /** Remove all test providers → the phone returns to its real location sources. */
    fun clear(ctx: Context): String? {
        val lm = ctx.getSystemService(LocationManager::class.java)
        var err: String? = null
        for (p in providers()) {
            try { lm.removeTestProvider(p) } catch (e: IllegalArgumentException) { /* was not added */ } catch (e: SecurityException) { err = e.message }
        }
        current = null
        return err?.let { fail("could not remove test provider: $it") }
    }

    private fun fail(msg: String): String { lastError = msg; return msg }

    private fun ensureProvider(lm: LocationManager, p: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val props = ProviderProperties.Builder()
                .setHasNetworkRequirement(false).setHasSatelliteRequirement(p == LocationManager.GPS_PROVIDER)
                .setHasCellRequirement(false).setHasMonetaryCost(false)
                .setHasAltitudeSupport(true).setHasSpeedSupport(true).setHasBearingSupport(true)
                .setPowerUsage(ProviderProperties.POWER_USAGE_LOW).setAccuracy(ProviderProperties.ACCURACY_FINE)
                .build()
            lm.addTestProvider(p, props)
        } else {
            @Suppress("DEPRECATION")
            lm.addTestProvider(p, false, p == LocationManager.GPS_PROVIDER, false, false, true, true, true, 1 /* POWER_LOW */, 1 /* ACCURACY_FINE */)
        }
        lm.setTestProviderEnabled(p, true)
    }

    private fun buildLocation(p: String, lat: Double, lng: Double) = Location(p).apply {
        latitude = lat
        longitude = lng
        accuracy = 3f
        altitude = 0.0
        time = System.currentTimeMillis()
        elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
    }
}
