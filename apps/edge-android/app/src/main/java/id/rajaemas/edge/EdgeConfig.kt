package id.rajaemas.edge

import android.content.Context
import android.net.Uri

/** Camera roles the server knows. Same names as the Node agent. */
enum class CamRole(val key: String, val label: String) {
    BAKI("baki", "Baki (foto emas)"),
    TIMBANGAN("timbangan", "Timbangan"),
    XRF("xrf", "Mesin XRF"),
}

/** Source value: "" = off, "tablet" = this tablet's back camera, otherwise an rtsp:// URL. */
const val SOURCE_TABLET = "tablet"
const val DEFAULT_XRF_PATH = "/mnt/media_rw/extsd/TrueX"

data class EdgeConfig(
    val serverUrl: String = "",
    val agentToken: String = "",
    val sources: Map<CamRole, String> = CamRole.entries.associateWith { "" },
    val fps: Int = 1,
    val width: Int = 960,
    /** TrueX XRF analyzer: "off", "usb" (USB OTG cable) or "wifi" (ADB over Wi-Fi at [xrfHost]). */
    val xrfMode: String = "off",
    val xrfHost: String = "",
    /** Folder TrueX on the analyzer's SD card. */
    val xrfPath: String = DEFAULT_XRF_PATH,
) {
    val isPaired get() = serverUrl.isNotBlank() && agentToken.isNotBlank()

    /** ws(s)://host/ws/agent — the token travels in a header, never in the URL. */
    val wsUrl: String
        get() = serverUrl.trimEnd('/').replaceFirst(Regex("^http"), "ws") + "/ws/agent"

    companion object {
        private const val PREFS = "edge"

        fun load(ctx: Context): EdgeConfig {
            val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            return EdgeConfig(
                serverUrl = p.getString("server", "") ?: "",
                agentToken = p.getString("token", "") ?: "",
                sources = CamRole.entries.associateWith { p.getString("cam_${it.key}", "") ?: "" },
                fps = p.getInt("fps", 1),
                width = p.getInt("width", 960),
                xrfMode = p.getString("xrf_mode", "off") ?: "off",
                xrfHost = p.getString("xrf_host", "") ?: "",
                xrfPath = p.getString("xrf_path", DEFAULT_XRF_PATH)?.ifBlank { DEFAULT_XRF_PATH } ?: DEFAULT_XRF_PATH,
            )
        }

        fun save(ctx: Context, c: EdgeConfig) {
            val e = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString("server", c.serverUrl.trim())
                .putString("token", c.agentToken.trim())
                .putInt("fps", c.fps.coerceIn(1, 5))
                .putInt("width", c.width.coerceIn(320, 1920))
                .putString("xrf_mode", c.xrfMode)
                .putString("xrf_host", c.xrfHost.trim())
                .putString("xrf_path", c.xrfPath.trim().trimEnd('/'))
            c.sources.forEach { (role, src) -> e.putString("cam_${role.key}", src.trim()) }
            e.commit() // write now: settings must survive an immediate restart
        }

        /**
         * rajaemas-edge://setup?server=https://…&token=…  (QR in /admin/pengaturan)
         * Optional, to set up every camera in one scan:
         *   &baki=rtsp://…  &timbangan=tablet  &xrf=rtsp://…  &fps=1  &width=960
         *   &xrfdevice=usb | wifi:192.168.1.50:5555 | off   &xrfpath=/mnt/media_rw/extsd/TrueX   (alat XRF TrueX)
         * A camera parameter that is present but empty switches that camera off.
         */
        fun fromSetupUri(current: EdgeConfig, uri: Uri?): EdgeConfig? {
            if (uri == null || uri.scheme != "rajaemas-edge" || uri.host != "setup") return null
            val server = uri.getQueryParameter("server") ?: return null
            val token = uri.getQueryParameter("token") ?: return null
            val sources = current.sources.toMutableMap()
            for (role in CamRole.entries) {
                val v = uri.getQueryParameter(role.key) ?: continue
                sources[role] = if (v == SOURCE_TABLET || v.startsWith("rtsp://", ignoreCase = true)) v else ""
            }
            return current.copy(
                serverUrl = server,
                agentToken = token,
                sources = sources,
                fps = uri.getQueryParameter("fps")?.toIntOrNull() ?: current.fps,
                width = uri.getQueryParameter("width")?.toIntOrNull() ?: current.width,
                xrfMode = uri.getQueryParameter("xrfdevice")?.let { if (it.startsWith("wifi")) "wifi" else if (it == "usb") "usb" else "off" } ?: current.xrfMode,
                xrfHost = uri.getQueryParameter("xrfdevice")?.takeIf { it.startsWith("wifi:") }?.removePrefix("wifi:") ?: current.xrfHost,
                xrfPath = uri.getQueryParameter("xrfpath")?.takeIf { it.startsWith("/") } ?: current.xrfPath,
            )
        }
    }
}
