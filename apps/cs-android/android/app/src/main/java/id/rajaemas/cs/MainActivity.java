package id.rajaemas.cs;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * Raja Emas CS: membuka konsol CS/admin di server Raja Emas (halaman pembuka lokal di www/index.html
 * lalu {server}/admin). Bukan mode kios: tombol Back dan aplikasi lain tetap bisa dipakai. Dari konsol,
 * CS menampilkan QR "Pasang tablet" yang dipindai aplikasi Raja Emas Tablet Pelanggan.
 */
public class MainActivity extends BridgeActivity {

    private static final String LOCAL_START = "https://localhost/";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        handleSetupIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleSetupIntent(intent);
    }

    /** rajaemas-cs://setup?server=… → buka halaman pembuka lokal dengan alamat server itu. */
    private void handleSetupIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null || !"rajaemas-cs".equals(data.getScheme())) return;
        String srv = data.getQueryParameter("server");
        final String target = LOCAL_START + "index.html?" + (srv == null
                ? "ubah=1"
                : "server=" + URLEncoder.encode(srv, StandardCharsets.UTF_8));
        if (getBridge() == null) return;
        final WebView wv = getBridge().getWebView();
        wv.post(() -> wv.loadUrl(target));
    }
}
