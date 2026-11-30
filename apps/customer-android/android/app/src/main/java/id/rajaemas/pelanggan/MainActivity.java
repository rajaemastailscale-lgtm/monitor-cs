package id.rajaemas.pelanggan;

import android.app.ActivityManager;
import android.app.admin.DevicePolicyManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * Tablet pelanggan di counter: membuka server Raja Emas (halaman pembuka lokal di www/index.html);
 * di server, CS login di tablet lalu memilih counter. Mode kios: layar selalu menyala, layar penuh, tombol Back
 * tidak menutup aplikasi, dan terkunci (lock task) bila tablet diset sebagai device owner.
 */
public class MainActivity extends BridgeActivity {

    private static final String LOCAL_START = "https://localhost/";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideSystemBars();

        // Back tidak pernah keluar dari aplikasi (pelanggan tidak boleh meninggalkan layar).
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                // sengaja diabaikan
            }
        });

        handleSetupIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleSetupIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        hideSystemBars();
        maybeLockTask();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    /** rajaemas-pelanggan://setup?server=… → buka halaman pembuka lokal dengan alamat server itu. */
    private void handleSetupIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null || !"rajaemas-pelanggan".equals(data.getScheme())) return;
        String srv = data.getQueryParameter("server");
        final String target = LOCAL_START + "index.html?" + (srv == null
                ? "ubah=1"
                : "server=" + URLEncoder.encode(srv, StandardCharsets.UTF_8));
        if (getBridge() == null) return;
        final WebView wv = getBridge().getWebView();
        wv.post(() -> wv.loadUrl(target));
    }

    private void hideSystemBars() {
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        c.hide(WindowInsetsCompat.Type.systemBars());
    }

    /** Kunci ke aplikasi ini hanya bila device owner mengizinkannya (lihat README). */
    private void maybeLockTask() {
        DevicePolicyManager dpm = (DevicePolicyManager) getSystemService(Context.DEVICE_POLICY_SERVICE);
        ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
        if (dpm == null || am == null) return;
        if (!dpm.isLockTaskPermitted(getPackageName())) return;
        if (am.getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE) return;
        try {
            startLockTask();
        } catch (IllegalStateException ignored) {
            // belum boleh (mis. activity belum di depan); dicoba lagi saat onResume berikutnya
        }
    }
}
