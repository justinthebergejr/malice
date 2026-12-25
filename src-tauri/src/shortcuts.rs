//! Global shortcuts: the listener's own key combinations, which work from any app. The
//! webview only names an action and a key combination; Rust registers the keys and sends the
//! action's name back when one is pressed.

use std::collections::HashMap;
use std::str::FromStr;
use std::sync::Mutex;

use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

pub const EVENT: &str = "shortcut://pressed";
const ACTIONS: [&str; 5] = ["play-pause", "next", "previous", "volume-up", "volume-down"];

/// Which action each registered combination triggers.
#[derive(Default)]
pub struct Shortcuts(Mutex<HashMap<u32, &'static str>>);

pub fn plugin() -> TauriPlugin<Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, shortcut, event| {
            if event.state() != ShortcutState::Pressed { return; }
            let action = app.state::<Shortcuts>().0.lock().ok().and_then(|map| map.get(&shortcut.id()).copied());
            if let Some(action) = action { let _ = app.emit_to("main", EVENT, action); }
        })
        .build()
}

/// A combination needs Ctrl, Alt or Cmd: a bare key would be taken from every other app.
fn parse(keys: &str) -> Option<Shortcut> {
    if keys.len() > 64 { return None; }
    let shortcut = Shortcut::from_str(keys).ok()?;
    shortcut.mods.intersects(Modifiers::CONTROL | Modifiers::ALT | Modifiers::SUPER).then_some(shortcut)
}

/// Replaces every shortcut. Returns the actions whose keys could not be used (invalid,
/// repeated, or already taken by another app); the rest work.
#[tauri::command]
pub fn shortcuts_set(app: AppHandle, state: tauri::State<'_, Shortcuts>, keys: HashMap<String, String>) -> Result<Vec<String>, String> {
    let manager = app.global_shortcut();
    manager.unregister_all().map_err(|_| "Shortcuts unavailable")?;
    let mut map = state.0.lock().map_err(|_| "Shortcuts unavailable")?;
    map.clear();
    let mut refused = Vec::new();
    for action in ACTIONS {
        let Some(wanted) = keys.get(action).filter(|k| !k.is_empty()) else { continue };
        match parse(wanted).filter(|s| !map.contains_key(&s.id())) {
            Some(shortcut) if manager.register(shortcut).is_ok() => { map.insert(shortcut.id(), action); }
            _ => refused.push(action.to_owned()),
        }
    }
    Ok(refused)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_combination_needs_a_real_modifier() {
        assert!(parse("Control+Alt+KeyP").is_some());
        assert!(parse("Super+Shift+ArrowRight").is_some());
        assert!(parse("KeyP").is_none());
        assert!(parse("Shift+KeyP").is_none());
        assert!(parse("Control+Nonsense").is_none());
        assert!(parse(&"Control+".repeat(20)).is_none());
    }
}
