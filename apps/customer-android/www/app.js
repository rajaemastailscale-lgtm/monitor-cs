// Halaman pembuka aplikasi tablet pelanggan (berjalan lokal di https://localhost).
// Menyimpan link tablet pelanggan counter (https://<server>/tablet/<token>) lalu membukanya.
(function () {
  'use strict';

  var KEY = 're_customer_link';
  var $ = function (id) { return document.getElementById(id); };

  /** Terima link tablet pelanggan; kembalikan URL bersih atau null. */
  function parseLink(raw) {
    if (!raw) return null;
    var s = String(raw).trim();
    // QR dari aplikasi lain bisa berupa deep link rajaemas-pelanggan://setup?link=…
    if (/^rajaemas-pelanggan:/i.test(s)) {
      var m = s.match(/[?&]link=([^&]+)/);
      if (!m) return null;
      try { s = decodeURIComponent(m[1]); } catch (e) { return null; }
    }
    var u;
    try { u = new URL(s); } catch (e) { return null; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    var p = u.pathname.match(/^\/(?:tablet|tampilan)\/([A-Za-z0-9_-]{6,})\/?$/);
    if (!p) return null;
    return u.origin + '/tablet/' + p[1];
  }

  function save(link) { localStorage.setItem(KEY, link); }
  function saved() { return parseLink(localStorage.getItem(KEY)); }
  function open(link) { location.replace(link); }

  function showError(msg) { $('err').textContent = msg || ''; }

  // ---------- Layar "membuka counter" ----------
  var timer = null;
  function showLaunch(link) {
    $('setup').hidden = true;
    $('launch').hidden = false;
    $('launch-host').textContent = new URL(link).host;
    var n = 3;
    $('count').textContent = String(n);
    timer = setInterval(function () {
      n -= 1;
      $('count').textContent = String(Math.max(n, 0));
      if (n <= 0) { clearInterval(timer); open(link); }
    }, 1000);
    $('go-now').onclick = function () { clearInterval(timer); open(link); };
    $('change').onclick = function () { clearInterval(timer); showSetup(); };
  }

  // ---------- Layar pemasangan ----------
  function showSetup() {
    $('launch').hidden = true;
    $('setup').hidden = false;
    var cur = saved();
    if (cur) $('link').value = cur;
  }

  function accept(raw) {
    var link = parseLink(raw);
    if (!link) {
      showError('Bukan link tablet pelanggan. Formatnya: https://server/tablet/<token>.');
      return false;
    }
    stopScan();
    save(link);
    open(link);
    return true;
  }

  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    accept($('link').value);
  });

  // ---------- Pindai QR (kamera belakang + jsQR) ----------
  var stream = null;
  var raf = 0;

  function stopScan() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null;
    $('scanner').hidden = true;
    $('scan').hidden = false;
    $('stop-scan').hidden = true;
  }

  function tick() {
    var video = $('video');
    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      var c = $('canvas');
      var w = video.videoWidth, h = video.videoHeight;
      var scale = Math.min(1, 800 / Math.max(w, h));
      c.width = Math.round(w * scale);
      c.height = Math.round(h * scale);
      var ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, 0, 0, c.width, c.height);
      var img = ctx.getImageData(0, 0, c.width, c.height);
      var code = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
      if (code && code.data) {
        if (accept(code.data)) return;
      }
    }
    raf = requestAnimationFrame(tick);
  }

  $('scan').addEventListener('click', function () {
    showError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showError('Kamera tidak tersedia. Tempel link secara manual.');
      $('manual').open = true;
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false })
      .then(function (s) {
        stream = s;
        var video = $('video');
        video.srcObject = s;
        return video.play();
      })
      .then(function () {
        $('scanner').hidden = false;
        $('scan').hidden = true;
        $('stop-scan').hidden = false;
        raf = requestAnimationFrame(tick);
      })
      .catch(function () {
        stopScan();
        showError('Izin kamera ditolak. Izinkan kamera untuk aplikasi Raja Emas, atau tempel link secara manual.');
        $('manual').open = true;
      });
  });
  $('stop-scan').addEventListener('click', stopScan);

  // ---------- Mulai ----------
  var q = new URLSearchParams(location.search);
  if (q.has('setup')) {
    // Dari deep link rajaemas-pelanggan://setup?link=… (diteruskan oleh MainActivity)
    var fromLink = q.get('setup');
    history.replaceState(null, '', location.pathname);
    if (fromLink && accept(fromLink)) return;
    showSetup();
    if (fromLink) showError('Link dari QR tidak dikenali.');
  } else if (q.has('ubah')) {
    history.replaceState(null, '', location.pathname);
    showSetup();
  } else {
    var link = saved();
    if (link) showLaunch(link);
    else showSetup();
  }
})();
