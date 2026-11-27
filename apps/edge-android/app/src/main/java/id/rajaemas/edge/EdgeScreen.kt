package id.rajaemas.edge

import android.view.TextureView
import androidx.camera.view.PreviewView
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.delay

// rajaemas.id palette
private val Purple = Color(0xFF281A2D)
private val PurpleMid = Color(0xFF3A1B47)
private val Gold = Color(0xFFE6C770)
private val Ok = Color(0xFF2B9D5A)
private val Bad = Color(0xFFD9534F)
private val Muted = Color(0xFFB9AFC0)

@Composable
fun EdgeScreen(activity: MainActivity) {
    MaterialTheme(colorScheme = darkColorScheme(primary = Gold, background = Purple, surface = PurpleMid)) {
        // Android Back: from settings → main screen. On the main screen Back does nothing,
        // so the tablet stays in the edge app (kiosk) and cameras keep running.
        BackHandler(enabled = true) {
            if (activity.showSettings && activity.config.isPaired) activity.showSettings = false
        }
        // safeDrawingPadding: keep content clear of the status bar / camera cut-out in every rotation.
        Box(Modifier.fillMaxSize().background(Purple).safeDrawingPadding()) {
            if (activity.showSettings) {
                SettingsScreen(activity)
            } else {
                StatusScreen(activity)
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class, ExperimentalLayoutApi::class)
@Composable
private fun StatusScreen(a: MainActivity) {
    // Tick every second so "x detik lalu" stays fresh.
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            now = System.currentTimeMillis()
            delay(1000)
        }
    }
    // Follows the tablet's rotation: landscape = cameras side by side, portrait = stacked.
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val portrait = maxHeight > maxWidth
        Column(Modifier.fillMaxSize().padding(if (portrait) 12.dp else 16.dp)) {
            // Status chips wrap onto a second line when the screen is narrow (portrait).
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    "RAJA EMAS · EDGE",
                    color = Gold,
                    fontWeight = FontWeight.Bold,
                    fontSize = 20.sp,
                    // Long-press to open settings, so staff do not change it by accident.
                    modifier = Modifier.combinedClickable(onClick = {}, onLongClick = { a.showSettings = true }),
                )
                if (!portrait) Spacer(Modifier.weight(1f))
                Chip(if (a.connected) "Server terhubung" else "Server terputus", if (a.connected) Ok else Bad)
                Chip(
                    when {
                        a.active -> "Melayani pelanggan"
                        a.testing -> "Uji kamera · ${formatLeft(a.testUntil - now)}"
                        else -> "Standby"
                    },
                    if (a.active || a.testing) Gold else Muted,
                )
                if (a.config.xrfMode != "off") {
                    val x = a.xrf
                    Chip(
                        if (x.ok) "Alat XRF terhubung${if (x.lastReading >= 0) " · #${x.lastReading}" else ""}" else "Alat XRF: ${x.state}",
                        if (x.ok) Ok else Bad,
                    )
                }
                val b = a.battery
                Chip(
                    if (b.percent < 0) "Baterai ?" else "Baterai ${b.percent}%${if (b.charging) " ⚡" else ""}",
                    if (b.percent in 0..20 && !b.charging) Bad else Muted,
                )
                if (!a.active && a.sources.isNotEmpty()) {
                    if (a.testing) {
                        TextButton(onClick = { a.stopTest() }) { Text("■ Hentikan uji", color = Muted) }
                    } else {
                        TextButton(onClick = { a.startTest() }) { Text("▶ Uji kamera", color = Gold) }
                    }
                }
                TextButton(onClick = { a.showSettings = true }) { Text("⚙ Pengaturan", color = Gold) }
            }
            if (a.battery.charging && a.battery.percent >= 95) {
                Text(
                    "Tablet dicas terus di 100%. Aktifkan batas pengisian (mis. \"Lindungi baterai 85%\") agar baterai tidak menggembung.",
                    color = Gold,
                    fontSize = 13.sp,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
            Spacer(Modifier.height(12.dp))
            if (a.sources.isEmpty()) {
                Text("Belum ada kamera diatur. Tekan lama tulisan RAJA EMAS · EDGE untuk membuka pengaturan.", color = Muted)
            }
            val tiles: @Composable (Modifier) -> Unit = { m ->
                for (s in a.sources) {
                    // key: a new source object (after re-configuring) needs its own camera view,
                    // otherwise the old view stays attached to the stopped source.
                    key(s) { CameraTile(s, now, m) }
                }
            }
            if (portrait) {
                Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    tiles(Modifier.weight(1f).fillMaxWidth())
                }
            } else {
                Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    tiles(Modifier.weight(1f).fillMaxSize())
                }
            }
        }
    }
}

@Composable
private fun CameraTile(s: FrameSource, now: Long, modifier: Modifier) {
    Column(modifier.clip(RoundedCornerShape(14.dp)).background(Color.Black)) {
        Row(Modifier.fillMaxWidth().background(PurpleMid).padding(10.dp)) {
            Text(s.role.label, color = Color.White, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.weight(1f))
            Text(s.status, color = if (s.status == "Live") Ok else Muted, fontSize = 12.sp)
        }
        // clipToBounds: camera views would otherwise draw over the tile header.
        Box(Modifier.weight(1f).fillMaxWidth().clipToBounds()) {
            when (s) {
                is RtspSource -> AndroidView(
                    factory = { ctx -> TextureView(ctx).also { s.attach(it) } },
                    modifier = Modifier.fillMaxSize(),
                )
                is TabletCameraSource -> AndroidView(
                    factory = { ctx ->
                        PreviewView(ctx).apply {
                            // TextureView-backed so frames can be read back with getBitmap().
                            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
                        }.also { s.attach(it) }
                    },
                    modifier = Modifier.fillMaxSize(),
                )
            }
            if (s.status == "Standby") {
                Text("Standby — kamera menyala saat CS memulai transaksi, atau tekan ▶ Uji kamera", color = Muted, fontSize = 12.sp, modifier = Modifier.align(Alignment.Center).padding(12.dp))
            }
        }
        val ago = if (s.lastSentAt == 0L) "belum mengirim" else "terkirim ${(now - s.lastSentAt) / 1000} dtk lalu"
        Text(ago, color = Muted, fontSize = 12.sp, modifier = Modifier.padding(8.dp))
    }
}

private fun formatLeft(ms: Long): String {
    val sec = (ms.coerceAtLeast(0) / 1000).toInt()
    return "%d:%02d".format(sec / 60, sec % 60)
}

@Composable
private fun Chip(text: String, color: Color) {
    Text(
        text,
        color = color,
        fontSize = 13.sp,
        modifier = Modifier.clip(RoundedCornerShape(50)).background(Color.White.copy(alpha = 0.08f)).padding(horizontal = 12.dp, vertical = 6.dp),
    )
}

@Composable
private fun RadioOption(selected: Boolean, label: String, onClick: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(end = 12.dp)) {
        RadioButton(selected, onClick)
        Text(label, color = Muted)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SettingsScreen(a: MainActivity) {
    val c = a.config
    var server by remember { mutableStateOf(c.serverUrl) }
    var token by remember { mutableStateOf(c.agentToken) }
    var fps by remember { mutableStateOf(c.fps.toString()) }
    var width by remember { mutableStateOf(c.width.toString()) }
    val sources = remember { CamRole.entries.associateWith { mutableStateOf(c.sources[it].orEmpty()) } }
    var xrfMode by remember { mutableStateOf(c.xrfMode) }
    var xrfHost by remember { mutableStateOf(c.xrfHost) }
    var xrfPath by remember { mutableStateOf(c.xrfPath) }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (a.config.isPaired) {
                TextButton(onClick = { a.showSettings = false }) { Text("← Kembali", color = Gold, fontSize = 16.sp) }
                Spacer(Modifier.width(8.dp))
            }
            Spacer(Modifier.weight(1f))
            TextButton(onClick = { a.openWifiSettings() }) { Text("Wi-Fi", color = Muted) }
        }
        Text("Pengaturan tablet edge", color = Gold, fontSize = 24.sp, fontWeight = FontWeight.Bold)
        Text(
            "Cara tercepat: admin membuka /admin/pengaturan, lalu pindai QR \"Pasang tablet edge\" dengan kamera tablet ini.",
            color = Muted,
            fontSize = 13.sp,
        )
        Spacer(Modifier.height(16.dp))
        OutlinedTextField(server, { server = it }, label = { Text("Alamat server (https://…)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(
            token, { token = it },
            label = { Text("Token agent counter") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedTextField(fps, { fps = it.filter(Char::isDigit) }, label = { Text("Frame/detik (1–5)") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
            OutlinedTextField(width, { width = it.filter(Char::isDigit) }, label = { Text("Lebar gambar (px)") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
        }

        Spacer(Modifier.height(16.dp))
        for (role in CamRole.entries) {
            val state = sources.getValue(role)
            val v = state.value
            val mode = when {
                v.isBlank() -> "off"
                v == SOURCE_TABLET -> "tablet"
                else -> "rtsp"
            }
            Text(role.label, color = Color.White, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 12.dp))
            FlowRow(itemVerticalAlignment = Alignment.CenterVertically) {
                RadioOption(mode == "off", "Tidak dipakai") { state.value = "" }
                RadioOption(mode == "rtsp", "Kamera Tapo (RTSP)") { if (mode != "rtsp") state.value = "rtsp://" }
                RadioOption(mode == "tablet", "Kamera tablet ini") { state.value = SOURCE_TABLET }
            }
            if (mode == "rtsp") {
                OutlinedTextField(
                    v, { state.value = it },
                    label = { Text("rtsp://akun:password@192.168.1.x:554/stream1") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        if (sources.values.count { it.value == SOURCE_TABLET } > 1) {
            Text("Kamera tablet hanya bisa dipakai untuk satu peran.", color = Bad, fontSize = 13.sp)
        }

        Spacer(Modifier.height(20.dp))
        Text("Alat XRF TrueX (hasil uji kadar)", color = Color.White, fontWeight = FontWeight.SemiBold)
        Text(
            "Tablet menarik hasil ukur langsung dari alat XRF lalu mengirimkannya ke CS Monitor. Aktifkan USB debugging di alat XRF.",
            color = Muted,
            fontSize = 13.sp,
        )
        FlowRow(itemVerticalAlignment = Alignment.CenterVertically) {
            RadioOption(xrfMode == "off", "Tidak dipakai") { xrfMode = "off" }
            RadioOption(xrfMode == "usb", "Kabel USB (OTG)") { xrfMode = "usb" }
            RadioOption(xrfMode == "wifi", "Wi-Fi (ADB)") { xrfMode = "wifi" }
        }
        if (xrfMode == "wifi") {
            OutlinedTextField(xrfHost, { xrfHost = it }, label = { Text("Alamat alat XRF (mis. 192.168.1.50:5555)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        }
        if (xrfMode != "off") {
            OutlinedTextField(xrfPath, { xrfPath = it }, label = { Text("Folder TrueX di alat") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Text("Status: ${a.xrf.state}", color = if (a.xrf.ok) Ok else Muted, fontSize = 13.sp, modifier = Modifier.padding(top = 4.dp))
        }

        Spacer(Modifier.height(20.dp))
        Row {
            Button(
                onClick = {
                    a.saveConfig(
                        EdgeConfig(
                            serverUrl = server,
                            agentToken = token,
                            sources = sources.mapValues { it.value.value.let { s -> if (s == "rtsp://") "" else s } },
                            fps = fps.toIntOrNull() ?: 1,
                            width = width.toIntOrNull() ?: 960,
                            xrfMode = xrfMode,
                            xrfHost = xrfHost,
                            xrfPath = xrfPath.ifBlank { DEFAULT_XRF_PATH },
                        ),
                    )
                },
                enabled = server.isNotBlank() && token.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = Gold, contentColor = Purple),
            ) { Text("Simpan & mulai") }
            if (a.config.isPaired) {
                TextButton(onClick = { a.showSettings = false }) { Text("Batal", color = Muted) }
            }
        }
    }
}
