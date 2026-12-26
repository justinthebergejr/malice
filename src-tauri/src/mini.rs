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
    let builder = WebviewWindowBuilder::new(&app, WINDOW, WebviewUrl::default())
        .title("Malice Mini Player")
        .inner_size(400.0, 88.0)
        .min_inner_size(320.0, 88.0)
        .max_inner_size(640.0, 88.0);
    // A Mac window needs its native frame for round corners; the page covers the title bar.
    #[cfg(target_os = "macos")]
    let builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
    #[cfg(not(target_os = "macos"))]
    let builder = builder.decorations(false);
    let window = builder
        .always_on_top(true)
        .skip_taskbar(true)
        .maximizable(false)
        .build()
        .map_err(|e| format!("Mini player unavailable ({e})"))?;
    #[cfg(target_os = "macos")]
    hide_window_buttons(&window);
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            let _ = app.emit_to("main", "mini://closed", ());
        }
    });
    Ok(true)
}

/// The page has its own close button.
#[cfg(target_os = "macos")]
fn hide_window_buttons(window: &tauri::WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowButton};
    let handle = window.clone();
    let _ = window.run_on_main_thread(move || {
        let Ok(pointer) = handle.ns_window() else { return };
        // SAFETY: Tauri returns its live NSWindow, and this runs on the main thread.
        let Some(native) = (unsafe { pointer.cast::<NSWindow>().as_ref() }) else { return };
        for button in [NSWindowButton::CloseButton, NSWindowButton::MiniaturizeButton, NSWindowButton::ZoomButton] {
            if let Some(button) = native.standardWindowButton(button) {
                button.setHidden(true);
            }
        }
    });
}

/// Memory the app process holds, in bytes. The web view's own processes are not included.
#[tauri::command]
pub fn memory_used() -> Option<usize> {
    memory_stats::memory_stats().map(|stats| stats.physical_mem)
}
