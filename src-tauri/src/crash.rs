//! Keeps the last native crash so the app can offer it after a restart. Written to the
//! app's own data folder and never sent by this code.

use std::path::PathBuf;
use std::sync::OnceLock;

static FILE: OnceLock<PathBuf> = OnceLock::new();
const MAX: usize = 8 * 1024;

/// Release builds abort on a panic, so the message is written from the panic hook.
pub fn install(data_dir: PathBuf) {
    if FILE.set(data_dir.join("crash.txt")).is_err() {
        return;
    }
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(file) = FILE.get() {
            let mut text = info.to_string();
            text.truncate(text.floor_char_boundary(MAX));
            let _ = std::fs::write(file, text);
        }
        previous(info);
    }));
}

/// The crash saved by an earlier run, once.
#[tauri::command]
pub fn crash_take() -> Option<String> {
    let file = FILE.get()?;
    let text = std::fs::read_to_string(file).ok()?;
    let _ = std::fs::remove_file(file);
    Some(text).filter(|text| !text.trim().is_empty())
}
