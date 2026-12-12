package cz.gpstorner.android

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.widget.Button
import android.widget.TextView
import java.text.DateFormat
import java.util.Date
import java.util.Locale

/** Status screen: shows honestly whether GPSTorner can control this phone's location right now. */
class MainActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var status: TextView
    private lateinit var detail: TextView
    private lateinit var location: TextView
    private lateinit var clear: Button
    private val refresher = object : Runnable { override fun run() { render(); handler.postDelayed(this, 1000) } }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        status = findViewById(R.id.status)
        detail = findViewById(R.id.detail)
        location = findViewById(R.id.location)
        clear = findViewById(R.id.clear)
        findViewById<Button>(R.id.dev_options).setOnClickListener {
            val i = Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)
            if (i.resolveActivity(packageManager) != null) startActivity(i) else startActivity(Intent(Settings.ACTION_DEVICE_INFO_SETTINGS))
        }
        clear.setOnClickListener {
            MockLocationService.stop(this)
            MockLocationEngine.clear(this)
            render()
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }

    override fun onResume() { super.onResume(); handler.post(refresher) }
    override fun onPause() { handler.removeCallbacks(refresher); super.onPause() }

    private fun render() {
        val selected = MockLocationEngine.isMockAppSelected(this)
        val fix = MockLocationEngine.current
        when {
            !selected -> { status.setText(R.string.state_permission); detail.setText(R.string.detail_permission) }
            fix != null -> { status.setText(R.string.state_active); detail.setText(R.string.detail_active) }
            else -> { status.setText(R.string.state_ready); detail.setText(R.string.detail_ready) }
        }
        MockLocationEngine.lastError?.let { detail.text = getString(R.string.last_error, it) }
        location.text = fix?.let {
            String.format(Locale.US, "%.6f, %.6f", it.lat, it.lng) + "\n" + getString(R.string.updated, DateFormat.getTimeInstance().format(Date(it.at)))
        } ?: getString(R.string.no_location)
        clear.isEnabled = fix != null
    }
}
