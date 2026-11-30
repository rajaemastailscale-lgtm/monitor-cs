package id.rajaemas.edge

import android.os.Handler
import android.os.Looper
import android.util.Log
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * WebSocket to the server, same protocol as the Node agent:
 *  - send {"type":"frame","cam":"baki","data":"<jpeg base64>"}
 *  - receive {"type":"active","on":true|false} (a transaction is being served)
 *  - send {"type":"edge_status","status":{…}} every few seconds (website panel /edge)
 *  - receive panel commands {"type":"edge_test"|"edge_restart"|"edge_config", …}
 * Reconnects every 3 s while started.
 */
class ServerLink(
    private val onConnected: (Boolean) -> Unit,
    private val onActive: (Boolean) -> Unit,
    private val onCommand: (JSONObject) -> Unit = {},
) {
    private val client = OkHttpClient.Builder()
        .pingInterval(20, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()
    private val main = Handler(Looper.getMainLooper())
    private var ws: WebSocket? = null
    private var config: EdgeConfig? = null
    @Volatile private var running = false

    fun start(cfg: EdgeConfig) {
        stop()
        if (!cfg.isPaired) return
        config = cfg
        running = true
        connect()
    }

    fun stop() {
        running = false
        main.removeCallbacksAndMessages(null)
        ws?.close(1000, "stop")
        ws = null
    }

    /** Drops the frame instead of queueing when the branch uplink is slow. */
    fun sendFrame(role: CamRole, base64Jpeg: String): Boolean {
        val socket = ws ?: return false
        if (socket.queueSize() > 2_000_000) return false
        val msg = JSONObject().put("type", "frame").put("cam", role.key).put("data", base64Jpeg)
        return socket.send(msg.toString())
    }

    /** Status for the website panel /edge (never contains the token). */
    fun sendStatus(status: JSONObject): Boolean {
        val socket = ws ?: return false
        return socket.send(JSONObject().put("type", "edge_status").put("status", status).toString())
    }

    private fun connect() {
        val cfg = config ?: return
        val req = try {
            Request.Builder().url(cfg.wsUrl).header("x-agent-token", cfg.agentToken).build()
        } catch (e: IllegalArgumentException) {
            Log.w(TAG, "URL server tidak valid: ${cfg.serverUrl}")
            return
        }
        ws = client.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                main.post { onConnected(true) }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val msg = runCatching { JSONObject(text) }.getOrNull() ?: return
                when (msg.optString("type")) {
                    "active" -> {
                        val on = msg.optBoolean("on")
                        main.post { onActive(on) }
                    }
                    "edge_test", "edge_restart", "edge_config" -> main.post { onCommand(msg) }
                }
            }

            // Server closed the socket (restart, or another edge took over this counter):
            // finish the handshake and reconnect, otherwise we would stay "connected" forever.
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
                retry(webSocket)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = retry(webSocket)

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                Log.w(TAG, "WS gagal: ${t.message}")
                retry(webSocket)
            }
        })
    }

    private fun retry(socket: WebSocket) {
        main.post {
            if (ws !== socket) return@post
            ws = null
            onConnected(false)
            onActive(false)
            if (running) main.postDelayed({ if (running) connect() }, 3000)
        }
    }

    companion object {
        private const val TAG = "ServerLink"
    }
}
