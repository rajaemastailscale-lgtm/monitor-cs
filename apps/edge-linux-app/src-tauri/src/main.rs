// Raja Emas Edge — native window for the Linux edge (Orange Pi / mini PC).
//
// The camera + XRF work runs in the background service `rajaemas-edge` (Node.js, systemd), which
// also serves the app's screens on http://localhost:8090. This program is the native window
// around those screens: no browser needed. It shows a start screen until the service answers.
//
//   rajaemas-edge-app            window
//   rajaemas-edge-app --kiosk    full screen (only when asked: rajaemas-edge gui --kiosk); close with Alt+F4
// At login the app opens as a normal window (not full screen).
use tauri::Manager;

fn main() {
    let kiosk = std::env::args().any(|a| a == "--kiosk");
    tauri::Builder::default()
        .setup(move |app| {
            if let Some(w) = app.get_webview_window("main") {
                if kiosk {
                    let _ = w.set_fullscreen(true);
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Raja Emas Edge gagal dijalankan");
}
