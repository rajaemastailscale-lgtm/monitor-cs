package id.rajaemas.edge.xrf

import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.math.BigInteger
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.interfaces.RSAPrivateKey
import java.security.interfaces.RSAPublicKey
import java.security.spec.PKCS8EncodedKeySpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.Cipher

/**
 * Minimal ADB host, enough to copy files off the TrueX XRF analyzer (an Android device with USB
 * debugging on) — the same thing `adb pull` does from a laptop, but from the edge tablet.
 *
 * Transports: USB OTG (tablet = USB host) or TCP (Wi-Fi, analyzer in `adb tcpip 5555` mode).
 * Protocol: CNXN / AUTH (RSA key of this tablet; the analyzer asks once "Allow USB debugging?")
 * / OPEN "sync:" / WRTE / OKAY / CLSE, then the sync sub-protocol STAT + RECV.
 */

interface AdbTransport : Closeable {
    fun write(b: ByteArray)
    /** Reads exactly n bytes. */
    fun read(n: Int): ByteArray
    /** USB: one bulk transfer per message part; TCP: a plain stream. */
    val maxPayloadHint: Int
}

class TcpTransport(host: String, port: Int) : AdbTransport {
    private val socket = Socket().apply {
        tcpNoDelay = true
        soTimeout = 15_000
        connect(InetSocketAddress(host, port), 5_000)
    }
    private val input: InputStream = socket.getInputStream()
    private val output: OutputStream = socket.getOutputStream()
    override val maxPayloadHint = 256 * 1024
    override fun write(b: ByteArray) { output.write(b); output.flush() }
    override fun read(n: Int): ByteArray {
        val out = ByteArray(n)
        var off = 0
        while (off < n) {
            val r = input.read(out, off, n - off)
            if (r < 0) throw IOException("koneksi ditutup alat")
            off += r
        }
        return out
    }
    override fun close() = socket.close()
}

class UsbTransport(manager: UsbManager, device: UsbDevice) : AdbTransport {
    private val iface: UsbInterface
    private val epIn: UsbEndpoint
    private val epOut: UsbEndpoint
    private val conn: UsbDeviceConnection
    private val pending = ByteArrayOutputStream()
    private var pendingPos = 0
    private var pendingBuf = ByteArray(0)
    override val maxPayloadHint = 16 * 1024

    init {
        iface = findAdbInterface(device) ?: throw IOException("antarmuka ADB tidak ada — aktifkan USB debugging di alat XRF")
        var i: UsbEndpoint? = null
        var o: UsbEndpoint? = null
        for (k in 0 until iface.endpointCount) {
            val e = iface.getEndpoint(k)
            if (e.type != UsbConstants.USB_ENDPOINT_XFER_BULK) continue
            if (e.direction == UsbConstants.USB_DIR_IN) i = e else o = e
        }
        epIn = i ?: throw IOException("endpoint ADB masuk tidak ada")
        epOut = o ?: throw IOException("endpoint ADB keluar tidak ada")
        conn = manager.openDevice(device) ?: throw IOException("USB tidak bisa dibuka (izin?)")
        if (!conn.claimInterface(iface, true)) { conn.close(); throw IOException("antarmuka ADB sedang dipakai") }
    }

    override fun write(b: ByteArray) {
        var off = 0
        while (off < b.size) {
            val len = minOf(16 * 1024, b.size - off)
            val n = conn.bulkTransfer(epOut, b, off, len, 10_000)
            if (n < 0) throw IOException("kirim USB gagal")
            off += n
        }
    }

    override fun read(n: Int): ByteArray {
        val out = ByteArray(n)
        var off = 0
        val chunk = ByteArray(16 * 1024)
        while (off < n) {
            if (pendingPos < pendingBuf.size) {
                val take = minOf(n - off, pendingBuf.size - pendingPos)
                System.arraycopy(pendingBuf, pendingPos, out, off, take)
                pendingPos += take; off += take
                continue
            }
            val r = conn.bulkTransfer(epIn, chunk, chunk.size, 15_000)
            if (r < 0) throw IOException("baca USB gagal (alat dicabut?)")
            pendingBuf = chunk.copyOf(r); pendingPos = 0
        }
        return out
    }

    override fun close() {
        runCatching { conn.releaseInterface(iface) }
        conn.close()
        pending.reset()
    }

    companion object {
        /** ADB interface: vendor class 0xFF, subclass 0x42, protocol 0x01. */
        fun findAdbInterface(d: UsbDevice): UsbInterface? =
            (0 until d.interfaceCount).map { d.getInterface(it) }.firstOrNull {
                it.interfaceClass == 0xFF && it.interfaceSubclass == 0x42 && it.interfaceProtocol == 0x01
            }
        fun isAdbDevice(d: UsbDevice) = findAdbInterface(d) != null
    }
}

/** RSA key of this tablet; the analyzer remembers it after "Always allow from this computer". */
class AdbKey private constructor(private val pair: KeyPair) {
    fun sign(token: ByteArray): ByteArray {
        // PKCS#1 v1.5 type 1 + SHA-1 DigestInfo, token used as the digest (what adbd expects).
        val prefix = byteArrayOf(0x30, 0x21, 0x30, 0x09, 0x06, 0x05, 0x2b, 0x0e, 0x03, 0x02, 0x1a, 0x05, 0x00, 0x04, 0x14)
        val k = 256
        val em = ByteArray(k)
        em[0] = 0; em[1] = 1
        val ps = k - 3 - prefix.size - token.size
        for (i in 0 until ps) em[2 + i] = 0xff.toByte()
        em[2 + ps] = 0
        System.arraycopy(prefix, 0, em, 3 + ps, prefix.size)
        System.arraycopy(token, 0, em, 3 + ps + prefix.size, token.size)
        val c = Cipher.getInstance("RSA/ECB/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, pair.private)
        return c.doFinal(em)
    }

    /** Android's RSAPublicKey struct (mincrypt), base64, plus a name — the "adbkey.pub" format. */
    fun publicKeyPayload(name: String): ByteArray {
        val pub = pair.public as RSAPublicKey
        val n = pub.modulus
        val words = 64
        val r32 = BigInteger.ONE.shiftLeft(32)
        val n0inv = n.mod(r32).modInverse(r32).negate().mod(r32).toLong()
        val rr = BigInteger.ONE.shiftLeft(words * 32 * 2).mod(n)
        val buf = ByteBuffer.allocate(4 + 4 + words * 4 + words * 4 + 4).order(ByteOrder.LITTLE_ENDIAN)
        buf.putInt(words)
        buf.putInt(n0inv.toInt())
        putLe(buf, n, words)
        putLe(buf, rr, words)
        buf.putInt(pub.publicExponent.toInt())
        val b64 = Base64.encodeToString(buf.array(), Base64.NO_WRAP)
        return ("$b64 $name").toByteArray() + byteArrayOf(0)
    }

    private fun putLe(buf: ByteBuffer, v: BigInteger, words: Int) {
        val mask = BigInteger.ONE.shiftLeft(32).subtract(BigInteger.ONE)
        var x = v
        repeat(words) {
            buf.putInt(x.and(mask).toLong().toInt())
            x = x.shiftRight(32)
        }
    }

    companion object {
        fun loadOrCreate(dir: File): AdbKey {
            val priv = File(dir, "adbkey")
            val pub = File(dir, "adbkey.x509")
            val kf = KeyFactory.getInstance("RSA")
            if (priv.exists() && pub.exists()) {
                runCatching {
                    val p = kf.generatePrivate(PKCS8EncodedKeySpec(priv.readBytes())) as RSAPrivateKey
                    val q = kf.generatePublic(X509EncodedKeySpec(pub.readBytes())) as RSAPublicKey
                    return AdbKey(KeyPair(q, p))
                }
            }
            val g = KeyPairGenerator.getInstance("RSA")
            g.initialize(2048)
            val kp = g.generateKeyPair()
            priv.writeBytes(kp.private.encoded)
            pub.writeBytes(kp.public.encoded)
            return AdbKey(kp)
        }
    }
}

class AdbAuthPending : IOException("Izinkan debugging di layar alat XRF (centang \"Selalu izinkan\")")

class AdbConnection(private val t: AdbTransport, private val key: AdbKey) : Closeable {
    private var maxData = 4096
    private var nextLocal = 1

    private class Msg(val cmd: Int, val a0: Int, val a1: Int, val data: ByteArray)

    private fun send(cmd: Int, a0: Int, a1: Int, data: ByteArray = ByteArray(0)) {
        val h = ByteBuffer.allocate(24).order(ByteOrder.LITTLE_ENDIAN)
        var sum = 0
        for (b in data) sum += b.toInt() and 0xff
        h.putInt(cmd).putInt(a0).putInt(a1).putInt(data.size).putInt(sum).putInt(cmd.inv())
        t.write(h.array())
        if (data.isNotEmpty()) t.write(data)
    }

    private fun recv(): Msg {
        val h = ByteBuffer.wrap(t.read(24)).order(ByteOrder.LITTLE_ENDIAN)
        val cmd = h.int; val a0 = h.int; val a1 = h.int; val len = h.int
        h.int // checksum (not verified; newer adbd sends 0)
        if (h.int != cmd.inv()) throw IOException("paket ADB rusak")
        if (len < 0 || len > 1024 * 1024) throw IOException("paket ADB terlalu besar")
        return Msg(cmd, a0, a1, if (len > 0) t.read(len) else ByteArray(0))
    }

    /**
     * Handshake. The first time, the analyzer shows "Allow USB debugging?" for this tablet's key;
     * we keep the same connection open (up to [approvalMs]) so the CS has time to tap Allow.
     * Throws [AdbAuthPending] when nobody approved in time.
     */
    fun connect(approvalMs: Long = 60_000) {
        send(CNXN, VERSION, MAX_PAYLOAD, "host::\u0000".toByteArray())
        var sentSig = false
        var sentKey = false
        var deadline = 0L
        while (true) {
            val m = try { recv() } catch (e: IOException) {
                // read timeout while the analyzer waits for the user: keep waiting
                if (sentKey && System.currentTimeMillis() < deadline && e !is java.io.EOFException &&
                    (e is java.net.SocketTimeoutException || e.message?.startsWith("baca USB") == true)) continue
                if (sentKey) throw AdbAuthPending() else throw e
            }
            when (m.cmd) {
                CNXN -> { maxData = minOf(m.a1, t.maxPayloadHint).coerceAtLeast(1024); return }
                AUTH -> {
                    if (m.a0 != AUTH_TOKEN) throw IOException("AUTH tak dikenal")
                    if (!sentSig) { send(AUTH, AUTH_SIGNATURE, 0, key.sign(m.data)); sentSig = true }
                    else if (!sentKey) {
                        send(AUTH, AUTH_RSAPUBLICKEY, 0, key.publicKeyPayload("rajaemas-edge"))
                        sentKey = true
                        deadline = System.currentTimeMillis() + approvalMs
                    } else throw AdbAuthPending()
                }
                else -> {}
            }
        }
    }

    /** File copy via the sync service: (size, mtime) by STAT, then RECV. */
    inner class Sync : Closeable {
        private val local = nextLocal++
        private var remote = 0
        private val inbox = ArrayDeque<ByteArray>()
        private var cur = ByteArray(0)
        private var curPos = 0

        init {
            send(OPEN, local, 0, "sync:\u0000".toByteArray())
            while (true) {
                val m = recv()
                if (m.cmd == OKAY && m.a1 == local) { remote = m.a0; break }
                if (m.cmd == CLSE) throw IOException("layanan sync ditolak alat")
            }
        }

        private fun writeStream(data: ByteArray) {
            var off = 0
            while (off < data.size) {
                val len = minOf(maxData, data.size - off)
                send(WRTE, local, remote, data.copyOfRange(off, off + len))
                off += len
                // wait for OKAY, keep any data that arrives meanwhile
                while (true) {
                    val m = recv()
                    if (m.cmd == OKAY) break
                    if (m.cmd == WRTE) { inbox.addLast(m.data); send(OKAY, local, remote) }
                    if (m.cmd == CLSE) throw IOException("sync ditutup alat")
                }
            }
        }

        private fun readStream(n: Int): ByteArray {
            val out = ByteArray(n)
            var off = 0
            while (off < n) {
                if (curPos >= cur.size) {
                    cur = if (inbox.isNotEmpty()) inbox.removeFirst() else {
                        var got: ByteArray? = null
                        while (got == null) {
                            val m = recv()
                            when (m.cmd) {
                                WRTE -> { send(OKAY, local, remote); got = m.data }
                                CLSE -> throw IOException("sync ditutup alat")
                                else -> {}
                            }
                        }
                        got
                    }
                    curPos = 0
                    continue
                }
                val take = minOf(n - off, cur.size - curPos)
                System.arraycopy(cur, curPos, out, off, take)
                curPos += take; off += take
            }
            return out
        }

        private fun req(id: String, path: String) {
            val p = path.toByteArray()
            val b = ByteBuffer.allocate(8 + p.size).order(ByteOrder.LITTLE_ENDIAN)
            b.put(id.toByteArray()).putInt(p.size).put(p)
            writeStream(b.array())
        }

        /** (mode, size, mtime); mode 0 = file does not exist. */
        fun stat(path: String): Triple<Int, Long, Long> {
            req("STAT", path)
            val r = ByteBuffer.wrap(readStream(16)).order(ByteOrder.LITTLE_ENDIAN)
            val id = ByteArray(4).also { r.get(it) }
            if (String(id) != "STAT") throw IOException("jawaban STAT salah")
            return Triple(r.int, r.int.toLong() and 0xffffffffL, r.int.toLong() and 0xffffffffL)
        }

        fun pull(path: String, dest: File) {
            req("RECV", path)
            dest.outputStream().use { out ->
                while (true) {
                    val h = ByteBuffer.wrap(readStream(8)).order(ByteOrder.LITTLE_ENDIAN)
                    val id = String(ByteArray(4).also { h.get(it) })
                    val len = h.int
                    when (id) {
                        "DATA" -> out.write(readStream(len))
                        "DONE" -> return
                        "FAIL" -> throw IOException("alat menolak membaca $path: ${String(readStream(len))}")
                        else -> throw IOException("jawaban sync tak dikenal: $id")
                    }
                }
            }
        }

        override fun close() {
            runCatching {
                val b = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN)
                b.put("QUIT".toByteArray()).putInt(0)
                send(WRTE, local, remote, b.array())
                send(CLSE, local, remote)
            }
        }
    }

    override fun close() = t.close()

    companion object {
        private const val CNXN = 0x4e584e43
        private const val AUTH = 0x48545541
        private const val OPEN = 0x4e45504f
        private const val OKAY = 0x59414b4f
        private const val CLSE = 0x45534c43
        private const val WRTE = 0x45545257
        private const val VERSION = 0x01000001
        private const val MAX_PAYLOAD = 256 * 1024
        private const val AUTH_TOKEN = 1
        private const val AUTH_SIGNATURE = 2
        private const val AUTH_RSAPUBLICKEY = 3
    }
}
