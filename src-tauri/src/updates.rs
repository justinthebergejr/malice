//! App updates from Malice's own GitHub releases. The address and the public key are built
//! in, and an update is installed only if its signature matches that key. The webview can
//! ask for a check or an install, and nothing else.

use serde::Serialize;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};

const PROGRESS: &str = "update://progress";

/// The update found by the last check: the one an install uses.
#[derive(Default)]
pub struct Updates(Mutex<Option<Update>>);

#[derive(Serialize)]
pub struct Available {
    version: String,
}

#[tauri::command]
pub async fn update_check(app: AppHandle, state: State<'_, Updates>) -> Result<Option<Available>, String> {
    // A development build would replace itself with the released app.
    if cfg!(debug_assertions) {
        return Ok(None);
    }
    let updater = app.updater_builder().timeout(Duration::from_secs(20)).build().map_err(|_| "Updates unavailable")?;
    let found = updater.check().await.map_err(|error| {
        eprintln!("[updates] check failed: {error}");
        "Couldn't check for updates"
    })?;
    let available = found.as_ref().map(|update| Available { version: update.version.clone() });
    *state.0.lock().map_err(|_| "Updates unavailable")? = found;
    Ok(available)
}

/// Downloads, checks the signature, installs and restarts.
#[tauri::command]
pub async fn update_install(app: AppHandle, state: State<'_, Updates>) -> Result<(), String> {
    let mut update = state.0.lock().map_err(|_| "Updates unavailable")?.take().ok_or("Check for updates first")?;
    // The check's short limit is too short for the download.
    update.timeout = Some(Duration::from_secs(15 * 60));
    let (mut received, mut shown) = (0u64, 0u64);
    let progress = app.clone();
    let result = update.download_and_install(move |chunk, total| {
        received += chunk as u64;
        let percent = total.filter(|t| *t > 0).map_or(0, |t| (received * 100 / t).min(100));
        if percent > shown {
            shown = percent;
            let _ = progress.emit_to("main", PROGRESS, percent);
        }
    }, || {}).await;
    if let Err(error) = result {
        eprintln!("[updates] install failed: {error}");
        if let Ok(mut kept) = state.0.lock() {
            *kept = Some(update);
        }
        return Err("The update didn't install".into());
    }
    app.restart();
}
