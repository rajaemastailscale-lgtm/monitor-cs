package id.rajaemas.edge

import android.Manifest
import android.app.admin.DevicePolicyManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.BatteryManager
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import id.rajaemas.edge.xrf.XrfPuller
import id.rajaemas.edge.xrf.XrfStatus

/**
 * Dedicated edge tablet at the counter. Shows the cameras it streams and
 * sends ~1 frame/second per camera to the server while a transaction is active.
 */
class MainActivity : ComponentActivity() {

    var config by mutableStateOf(EdgeConfig())
        private set
    var connected by mutableStateOf(false)
        private set
    var active by mutableStateOf(false)
        private set
    var battery by mutableStateOf(BatteryInfo(-1, false))
        private set
    var sources by mutableStateOf<List<FrameSource>>(emptyList())
        private set
    var showSettings by mutableStateOf(false)
    /** "Uji kamera": cameras on without a transaction, until this time (0 = off). */
    var testUntil by mutableStateOf(0L)
        private set
    val testing get() = testUntil > System.currentTimeMillis()

    /** TrueX XRF analyzer → server (see xrf/XrfPuller.kt). */
    var xrf by mutableStateOf(XrfStatus())
        private set
    private val xrfPuller by lazy { XrfPuller(this) { st -> runOnUiThread { xrf = st } } }

    private val link = ServerLink(
        onConnected = { connected = it; if (it) reportStatus() },
        onActive = { setActiveState(it) },
        onCommand = { handlePanelCommand(it) },
    )
    private val startedAt = System.currentTimeMillis()

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) rebuildSources()
    }

    private val batteryReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
            val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
            val plugged = intent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0
            battery = BatteryInfo(if (level >= 0) level * 100 / scale else -1, plugged)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        config = EdgeConfig.load(this)
        handleSetupLink(intent)
        if (!config.isPaired) showSettings = true

        registerReceiver(batteryReceiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        rebuildSources()
        link.start(config)
        xrfPuller.start(lifecycleScope, config)

        setContent { EdgeScreen(this) }

        // Status for the website panel /edge, every 5 s while connected.
        lifecycleScope.launch {
            while (true) {
                delay(5000)
                if (connected) reportStatus()
            }
        }

        // Frame loop: only runs while the screen is visible and a customer is being served.
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                while (true) {
                    if (testUntil != 0L && !testing) stopTest()
                    if ((active || testing) && connected) sendFrames()
                    delay(1000L / config.fps.coerceIn(1, 5))
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleSetupLink(intent)
    }

    override fun onResume() {
        super.onResume()
        enterKioskIfOwner()
    }

    override fun onDestroy() {
        unregisterReceiver(batteryReceiver)
        sources.forEach { it.stop() }
        link.stop()
        xrfPuller.stop()
        super.onDestroy()
    }

    fun saveConfig(newConfig: EdgeConfig) {
        EdgeConfig.save(this, newConfig)
        config = EdgeConfig.load(this)
        showSettings = false
        rebuildSources()
        link.start(config)
        xrfPuller.start(lifecycleScope, config)
    }

    /** Android Wi-Fi settings (for installers); Back returns to this app. */
    fun openWifiSettings() {
        runCatching { startActivity(Intent(android.provider.Settings.ACTION_WIFI_SETTINGS)) }
    }

    private fun handleSetupLink(intent: Intent?) {
        // Android replays the original intent when the app is restarted from recents or
        // after an update; a kiosk must not fall back into settings because of that.
        if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        val raw = intent.dataString ?: return
        val updated = EdgeConfig.fromSetupUri(config, intent.data) ?: return
        intent.data = null
        // After an app update or process restart Android can re-deliver the task's first
        // setup link; only a link we have not applied before may change the settings.
        val prefs = getSharedPreferences("edge_setup", MODE_PRIVATE)
        if (prefs.getString("last_link", null) == raw) return
        prefs.edit().putString("last_link", raw).commit()
        if (updated == config) return
        EdgeConfig.save(this, updated)
        config = EdgeConfig.load(this)
        // QR without camera sources: let the installer pick them next.
        showSettings = config.sources.values.all { it.isBlank() }
        rebuildSources()
        link.start(config)
        xrfPuller.start(lifecycleScope, config)
    }

    private fun rebuildSources() {
        sources.forEach { it.stop() }
        val needsCamera = config.sources.values.any { it == SOURCE_TABLET }
        if (needsCamera && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            askCamera.launch(Manifest.permission.CAMERA)
        }
        var tabletCameraUsed = false
        sources = CamRole.entries.mapNotNull { role ->
            val src = config.sources[role].orEmpty()
            when {
                src.isBlank() -> null
                src == SOURCE_TABLET && !tabletCameraUsed -> {
                    tabletCameraUsed = true // only one back camera
                    TabletCameraSource(this, this, role)
                }
                src.startsWith("rtsp://", ignoreCase = true) -> RtspSource(this, role, src)
                else -> null
            }
        }
        if (active || testing) sources.forEach { it.start() }
    }

    /** Turns the cameras on for [minutes] so the installer can check them before any transaction. */
    fun startTest(minutes: Int = 5) {
        testUntil = System.currentTimeMillis() + minutes * 60_000L
        sources.forEach { it.start() }
    }

    fun stopTest() {
        testUntil = 0L
        if (!active) sources.forEach { it.stop() }
    }

    private fun setActiveState(on: Boolean) {
        if (on == active) return
        active = on
        // Cameras only decode while a customer is served (or during "Uji kamera"): less heat, longer tablet life.
        sources.forEach { if (on || testing) it.start() else it.stop() }
    }

    private suspend fun sendFrames() {
        for (s in sources) {
            val bmp = s.grab(config.width) ?: continue
            val data = withContext(Dispatchers.Default) { bmp.toJpegBase64().also { bmp.recycle() } }
            if (link.sendFrame(s.role, data)) s.lastSentAt = System.currentTimeMillis()
        }
    }

    private val appVersion: String by lazy {
        runCatching { packageManager.getPackageInfo(packageName, 0).versionName }.getOrNull() ?: "?"
    }

    /** Same shape as the Linux edge's status, so the website panel /edge shows both alike. */
    private fun reportStatus() {
        val now = System.currentTimeMillis()
        val cams = org.json.JSONArray()
        sources.forEach { src ->
            cams.put(
                org.json.JSONObject()
                    .put("role", src.role.key)
                    .put("status", src.status)
                    .put("lastSentSecAgo", if (src.lastSentAt > 0) (now - src.lastSentAt) / 1000 else org.json.JSONObject.NULL),
            )
        }
        val cfgCams = org.json.JSONObject()
        CamRole.entries.forEach { cfgCams.put(it.key, config.sources[it].orEmpty()) }
        val status = org.json.JSONObject()
            .put("connected", connected)
            .put("active", active)
            .put("testing", testing)
            .put("testLeftSec", if (testing) (testUntil - now) / 1000 else 0)
            .put("cameras", cams)
            .put(
                "xrf",
                org.json.JSONObject()
                    .put("mode", config.xrfMode)
                    .put("ok", xrf.ok)
                    .put("state", xrf.state)
                    .put("lastReading", if (xrf.lastReading >= 0) xrf.lastReading else org.json.JSONObject.NULL)
                    .put("sent", xrf.sent),
            )
            .put("host", "${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL}")
            .put("version", appVersion)
            .put("platform", "Android ${android.os.Build.VERSION.RELEASE}")
            .put("uptimeSec", (now - startedAt) / 1000)
            .put("battery", org.json.JSONObject().put("percent", battery.percent).put("charging", battery.charging))
            .put("tabletCamera", true)
            .put("videoDevices", org.json.JSONArray())
            .put(
                "config",
                org.json.JSONObject()
                    .put("cameras", cfgCams)
                    .put("fps", config.fps)
                    .put("width", config.width)
                    .put("xrf", org.json.JSONObject().put("mode", config.xrfMode).put("host", config.xrfHost)),
            )
        link.sendStatus(status)
    }

    /** Commands from the website panel /edge (admin only; the server checks who sent them). */
    private fun handlePanelCommand(msg: org.json.JSONObject) {
        when (msg.optString("type")) {
            "edge_test" -> {
                if (msg.optBoolean("on")) { if (!active) startTest() } else stopTest()
                reportStatus()
            }
            "edge_restart" -> {
                // Same as saving the settings: cameras, server link and XRF start over.
                rebuildSources()
                link.start(config)
                xrfPuller.start(lifecycleScope, config)
            }
            "edge_config" -> {
                val c = msg.optJSONObject("config") ?: return
                val cams = c.optJSONObject("cameras")
                val sources = CamRole.entries.associateWith { role ->
                    val v = cams?.optString(role.key, "").orEmpty().trim()
                    if (v == SOURCE_TABLET || v.startsWith("rtsp://", ignoreCase = true)) v else ""
                }
                val x = c.optJSONObject("xrf")
                val mode = x?.optString("mode", "off").takeIf { it == "usb" || it == "wifi" } ?: "off"
                val updated = config.copy(
                    sources = sources,
                    fps = c.optDouble("fps", config.fps.toDouble()).toInt().coerceIn(1, 5),
                    width = c.optInt("width", config.width).coerceIn(320, 1920),
                    xrfMode = mode,
                    xrfHost = x?.optString("host", "").orEmpty(),
                )
                EdgeConfig.save(this, updated)
                config = EdgeConfig.load(this)
                rebuildSources()
                link.start(config)
                xrfPuller.start(lifecycleScope, config)
            }
        }
    }

    /** Locks the tablet to this app when it was provisioned as device owner (see README). */
    private fun enterKioskIfOwner() {
        val dpm = getSystemService(DevicePolicyManager::class.java)
        if (!dpm.isDeviceOwnerApp(packageName)) return
        val admin = ComponentName(this, EdgeAdminReceiver::class.java)
        dpm.setLockTaskPackages(admin, arrayOf(packageName))
        if (!isInLockTask()) startLockTask()
    }

    private fun isInLockTask(): Boolean {
        val am = getSystemService(android.app.ActivityManager::class.java)
        return am.lockTaskModeState != android.app.ActivityManager.LOCK_TASK_MODE_NONE
    }
}

data class BatteryInfo(val percent: Int, val charging: Boolean)

class EdgeAdminReceiver : android.app.admin.DeviceAdminReceiver()
