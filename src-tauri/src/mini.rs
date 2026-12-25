//! The mini player: a small always-on-top window that shows what the main window sends it.

use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

pub const WINDOW: &str = "mini";

/// Opens the window, or closes it when it is open. Async: creating a window from a
/// synchronous command deadlocks on Windows.
#[tauri::command]
pub async fn mini_toggle(app: AppHandle) -> Result<bool, String> {
    if let Some(window) = app.get_webview_window(WINDOW) {
        window.close().map_err(|e| format!("Mini player unavailable ({e})"))?;
        return Ok(false);
    }
    let window = WebviewWindowBuilder::new(&app, WINDOW, WebviewUrl::default())
        .title("Malice Mini Player")
        .inner_size(380.0, 84.0)
        .min_inner_size(300.0, 84.0)
        .max_inner_size(640.0, 84.0)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .maximizable(false)
        .build()
        .map_err(|e| format!("Mini player unavailable ({e})"))?;
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            let _ = app.emit_to("main", "mini://closed", ());
        }
    });
    Ok(true)
}

/// Memory the app process holds, in bytes. The web view's own processes are not included.
#[tauri::command]
pub fn memory_used() -> Option<usize> {
    memory_stats::memory_stats().map(|stats| stats.physical_mem)
}
