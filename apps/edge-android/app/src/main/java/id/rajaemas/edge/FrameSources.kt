package id.rajaemas.edge

import android.content.Context
import android.graphics.Bitmap
import android.hardware.display.DisplayManager
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.TextureView
import androidx.annotation.OptIn
import androidx.camera.core.CameraSelector
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil
import androidx.media3.exoplayer.rtsp.RtspMediaSource
import java.io.ByteArrayOutputStream

/** A camera feeding one role. Frames are grabbed from what is shown on screen. */
sealed class FrameSource(val role: CamRole) {
    var status by mutableStateOf("Standby")
        protected set
    var lastSentAt by mutableStateOf(0L)

    abstract fun start()
    abstract fun stop()

    /** Must be called on the main thread. */
    abstract fun grab(width: Int): Bitmap?
}

/**
 * Tapo C200C (or any RTSP camera) via Media3.
 * Uses the hardware decoder first. Some tablets (and the emulator) can only run a few
 * hardware H.264 decoders at once; a camera that does not show a picture within
 * [STALL_MS] is restarted on a software decoder so all cameras keep working.
 */
@OptIn(UnstableApi::class)
class RtspSource(private val context: Context, role: CamRole, private val url: String) : FrameSource(role) {
    private var player: ExoPlayer? = null
    private var view: TextureView? = null
    private val handler = android.os.Handler(android.os.Looper.getMainLooper())
    private var softwareDecoder = false

    fun attach(textureView: TextureView) {
        view = textureView
        player?.setVideoTextureView(textureView)
    }

    override fun start() {
        if (player != null) return
        status = if (softwareDecoder) "Menyambung (decoder software)…" else "Menyambung…"
        val renderers = DefaultRenderersFactory(context).setEnableDecoderFallback(true)
        if (softwareDecoder) {
            renderers.setMediaCodecSelector { mime, secure, tunneling ->
                MediaCodecUtil.getDecoderInfos(mime, secure, tunneling).filter { it.softwareOnly }
            }
        }
        val p = ExoPlayer.Builder(context, renderers).build()
        p.volume = 0f
        p.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                if (state == Player.STATE_READY) status = if (softwareDecoder) "Live (software)" else "Live"
                if (state == Player.STATE_BUFFERING) status = "Menyambung…"
            }

            override fun onPlayerError(error: PlaybackException) {
                status = "Putus: ${error.errorCodeName}"
                // Camera rebooted / Wi-Fi blip: try again shortly.
                handler.postDelayed({ player?.let { it.prepare(); it.play() } }, 3000)
            }
        })
        // TCP is more reliable than UDP over busy branch Wi-Fi.
        val source = RtspMediaSource.Factory().setForceUseRtpTcp(true).createMediaSource(MediaItem.fromUri(url))
        p.setMediaSource(source)
        view?.let { p.setVideoTextureView(it) }
        p.prepare()
        p.play()
        player = p
        handler.postDelayed(::checkStalled, STALL_MS)
    }

    private fun checkStalled() {
        val p = player ?: return
        if (p.playbackState == Player.STATE_READY) return
        // No picture yet: switch decoder type and start again (alternates if it keeps failing).
        softwareDecoder = !softwareDecoder
        handler.removeCallbacksAndMessages(null)
        p.release()
        player = null
        start()
    }

    override fun stop() {
        handler.removeCallbacksAndMessages(null)
        player?.release()
        player = null
        status = "Standby"
    }

    override fun grab(width: Int): Bitmap? {
        val v = view ?: return null
        val p = player ?: return null
        if (!v.isAvailable || p.playbackState != Player.STATE_READY) return null
        val vs = p.videoSize
        val h = if (vs.width > 0) (width.toLong() * vs.height / vs.width).toInt() else width * 9 / 16
        return v.getBitmap(width, h)
    }

    companion object {
        private const val STALL_MS = 12_000L
    }
}

/** This tablet's back camera — sharpest option for reading the scale display. */
class TabletCameraSource(private val context: Context, private val owner: LifecycleOwner, role: CamRole) : FrameSource(role) {
    private var previewView: PreviewView? = null
    private var provider: ProcessCameraProvider? = null
    private var preview: Preview? = null

    // The app follows the tablet's rotation without recreating the activity, so the camera
    // has to be told the new display rotation, otherwise the picture stays sideways.
    private val displays = context.getSystemService(DisplayManager::class.java)
    private val rotationListener = object : DisplayManager.DisplayListener {
        override fun onDisplayChanged(displayId: Int) = syncRotation()
        override fun onDisplayAdded(displayId: Int) {}
        override fun onDisplayRemoved(displayId: Int) {}
    }

    private fun syncRotation() {
        val r = previewView?.display?.rotation ?: return
        preview?.let { if (it.targetRotation != r) it.targetRotation = r }
    }

    fun attach(view: PreviewView) {
        previewView = view
        preview?.surfaceProvider = view.surfaceProvider
        view.post { syncRotation() }
    }

    override fun start() {
        if (preview != null) return
        status = "Menyalakan kamera…"
        val future = ProcessCameraProvider.getInstance(context)
        future.addListener({
            try {
                val prov = future.get()
                val builder = Preview.Builder()
                previewView?.display?.rotation?.let { builder.setTargetRotation(it) }
                val pv = builder.build()
                previewView?.let { pv.surfaceProvider = it.surfaceProvider }
                prov.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, pv)
                provider = prov
                preview = pv
                displays.registerDisplayListener(rotationListener, Handler(Looper.getMainLooper()))
                syncRotation()
                status = "Live"
            } catch (e: Exception) {
                status = "Kamera tablet gagal: ${e.message}"
            }
        }, ContextCompat.getMainExecutor(context))
    }

    override fun stop() {
        displays.unregisterDisplayListener(rotationListener)
        preview?.let { provider?.unbind(it) }
        preview = null
        status = "Standby"
    }

    override fun grab(width: Int): Bitmap? {
        val bmp = previewView?.bitmap ?: return null
        if (bmp.width <= width) return bmp
        val h = (width.toLong() * bmp.height / bmp.width).toInt()
        return Bitmap.createScaledBitmap(bmp, width, h, true).also { bmp.recycle() }
    }
}

fun Bitmap.toJpegBase64(quality: Int = 70): String {
    val out = ByteArrayOutputStream()
    compress(Bitmap.CompressFormat.JPEG, quality, out)
    return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
}
