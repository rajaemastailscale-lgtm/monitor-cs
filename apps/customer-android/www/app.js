// Halaman pembuka aplikasi tablet pelanggan (berjalan lokal di https://localhost).
// Membuka server Raja Emas. Di server, tablet yang belum dipasang menampilkan layar masuk petugas:
// CS login lalu memilih counter cabangnya (tidak ada link/QR per counter).
(function () {
  'use strict';

  var DEFAULT_SERVER = 'https://monitor-cs.rajaemas.cloud';
  var KEY = 're_customer_server';
  var $ = function (id) { return document.getElementById(id); };

  /** Ambil origin server dari alamat apa pun (boleh link /tablet/... lama). */
  function parseServer(raw) {
    if (!raw) return null;
    var s = String(raw).trim();
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    try {
      var u = new URL(s);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      if (!u.hostname || u.hostname === 'localhost') return null;
      return u.origin;
    } catch (e) {
      return null;
    }
  }

  function server() { return parseServer(localStorage.getItem(KEY)) || DEFAULT_SERVER; }
  function open(origin) { location.replace(origin + '/'); }

  var timer = null;
  function showLaunch() {
    var origin = server();
    $('setup').hidden = true;
    $('launch').hidden = false;
    $('launch-host').textContent = new URL(origin).host;
    var n = 3;
    $('count').textContent = String(n);
    clearInterval(timer);
    timer = setInterval(function () {
      n -= 1;
      $('count').textContent = String(Math.max(n, 0));
      if (n <= 0) { clearInterval(timer); open(origin); }
    }, 1000);
    $('go-now').onclick = function () { clearInterval(timer); open(origin); };
    $('change').onclick = function () { clearInterval(timer); showSetup(); };
  }

  function showSetup(msg) {
    $('launch').hidden = true;
    $('setup').hidden = false;
    $('server').value = server();
    $('err').textContent = msg || '';
  }

  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    var origin = parseServer($('server').value);
    if (!origin) { $('err').textContent = 'Alamat server tidak valid, mis. https://monitor-cs.rajaemas.cloud'; return; }
    if (origin === DEFAULT_SERVER) localStorage.removeItem(KEY); else localStorage.setItem(KEY, origin);
    open(origin);
  });
  $('reset').addEventListener('click', function () {
    localStorage.removeItem(KEY);
    $('server').value = DEFAULT_SERVER;
  });

  var q = new URLSearchParams(location.search);
  if (q.has('server')) {
    // Dari deep link rajaemas-pelanggan://setup?server=… (diteruskan oleh MainActivity)
    var origin = parseServer(q.get('server'));
    history.replaceState(null, '', location.pathname);
    if (origin) {
      if (origin === DEFAULT_SERVER) localStorage.removeItem(KEY); else localStorage.setItem(KEY, origin);
      open(origin);
    } else {
      showSetup('Alamat server dari link tidak dikenali.');
    }
  } else if (q.has('ubah')) {
    history.replaceState(null, '', location.pathname);
    showSetup();
  } else {
    showLaunch();
  }
})();
