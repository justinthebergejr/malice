//! Plugins: small JavaScript files the listener adds.
//!
//! Each runs in its own QuickJS interpreter, not in the web view. The interpreter has the
//! language and nothing else: no files, network, timers, processes or app commands. A plugin
//! can only hear about the player and ask for the actions in `remote.rs`, and only with the
//! permission its header names and the listener agreed to. Memory, stack and time are
//! limited; a plugin that goes over is stopped.
//!
//! ```js
//! // @name Quiet evenings
//! // @permissions read control
//! malice.on('track', (player) => { if (new Date().getHours() >= 22) malice.volume(0.3); });
//! ```

use crate::remote::{self, Player};
use rquickjs::{CatchResultExt, Context, Function, Runtime};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, SyncSender, TrySendError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

const MAX_SOURCE: usize = 256 * 1024;
const MAX_PLUGINS: usize = 30;
const MEMORY: usize = 16 * 1024 * 1024;
const STACK: usize = 256 * 1024;
/// Time for one event, or for the file's first run.
const TURN: Duration = Duration::from_millis(500);
/// Actions a plugin may take in ten seconds.
const MAX_ACTIONS: usize = 20;
const PERMISSIONS: [&str; 3] = ["read", "control", "notify"];
const NOTICE: &str = "plugin://notice";
const STOPPED: &str = "plugin://stopped";

const PRELUDE: &str = r#"
globalThis.malice = (() => {
  const handlers = { track: [], state: [] };
  const send = globalThis.__send;
  delete globalThis.__send;
  let last = null;
  Object.defineProperty(globalThis, '__event', { value: (json) => {
    const player = JSON.parse(json);
    const changed = !last || last.title !== player.title || last.artist !== player.artist;
    last = player;
    for (const run of handlers.state) run({ ...player });
    if (changed && player.title) for (const run of handlers.track) run({ ...player });
  } });
  const action = (name) => (value) => send(name, value === undefined ? null : Number(value), '');
  return Object.freeze({
    on(event, run) {
      if (!Object.hasOwn(handlers, event) || typeof run !== 'function') throw new TypeError('Unknown event');
      handlers[event].push(run);
    },
    play: action('play'), pause: action('pause'), next: action('next'), previous: action('previous'),
    seek: action('seek'), volume: action('volume'),
    notify: (text) => send('notify', null, String(text)),
  });
})();
"#;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Info {
    pub id: String,
    pub name: String,
    pub permissions: Vec<&'static str>,
    pub enabled: bool,
}

#[derive(Default)]
pub struct Plugins(Mutex<HashMap<String, SyncSender<String>>>);

impl Plugins {
    /// Tells every plugin allowed to read. One that is too busy misses the event.
    pub fn broadcast(&self, player: &Player) {
        let (Ok(mut running), Ok(json)) = (self.0.lock(), serde_json::to_string(player)) else { return };
        running.retain(|_, plugin| !matches!(plugin.try_send(json.clone()), Err(TrySendError::Disconnected(_))));
    }
}

/// The name and permissions in a plugin's leading comment lines.
fn header(source: &str) -> Result<(String, Vec<&'static str>), String> {
    let mut name = None;
    let mut permissions = Vec::new();
    for line in source.trim_start_matches('\u{feff}').lines().map(str::trim).take_while(|line| line.is_empty() || line.starts_with("//")) {
        let line = line.trim_start_matches('/').trim();
        if let Some(value) = line.strip_prefix("@name ") {
            name = Some(value.trim().chars().filter(|c| !c.is_control()).take(60).collect::<String>()).filter(|n| !n.is_empty());
        } else if let Some(value) = line.strip_prefix("@permissions ") {
            for wanted in value.split([' ', ',']).filter(|w| !w.is_empty()) {
                let known = PERMISSIONS.iter().find(|p| **p == wanted).ok_or_else(|| format!("Unknown permission: {}", wanted.chars().take(30).collect::<String>()))?;
                if !permissions.contains(known) {
                    permissions.push(*known);
                }
            }
        }
    }
    Ok((name.ok_or("The file needs a “// @name” line at the top")?, permissions))
}

fn hash(source: &str) -> String {
    Sha256::digest(source.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

fn valid_id(id: &str) -> bool {
    id.len() == 16 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|_| "No app data folder")?.join("plugins"))
}

/// Which plugins are on, with the hash of the source agreed to: an edited file is off again.
fn enabled(dir: &Path) -> BTreeMap<String, String> {
    std::fs::read_to_string(dir.join("enabled.json")).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default()
}

fn save_enabled(dir: &Path, map: &BTreeMap<String, String>) -> Result<(), String> {
    let text = serde_json::to_string(map).map_err(|_| "Could not save plugins")?;
    std::fs::write(dir.join("enabled.json"), text).map_err(|_| "Could not save plugins".into())
}

fn read(dir: &Path, id: &str) -> Result<String, String> {
    if !valid_id(id) {
        return Err("Unknown plugin".into());
    }
    let path = dir.join(format!("{id}.js"));
    let size = std::fs::metadata(&path).map_err(|_| "Unknown plugin")?.len();
    if size > MAX_SOURCE as u64 {
        return Err("That plugin is too large".into());
    }
    std::fs::read_to_string(path).map_err(|_| "Could not read that plugin".into())
}

fn list(dir: &Path) -> Vec<Info> {
    let on = enabled(dir);
    let mut found: Vec<Info> = std::fs::read_dir(dir).into_iter().flatten().flatten()
        .filter_map(|entry| entry.file_name().to_str()?.strip_suffix(".js").map(str::to_owned))
        .filter_map(|id| {
            let source = read(dir, &id).ok()?;
            let (name, permissions) = header(&source).ok()?;
            Some(Info { enabled: on.get(&id) == Some(&hash(&source)), id, name, permissions })
        })
        .take(MAX_PLUGINS)
        .collect();
    found.sort_by(|a, b| a.name.cmp(&b.name));
    found
}

#[tauri::command]
pub fn plugins_list(app: AppHandle) -> Result<Vec<Info>, String> {
    Ok(list(&folder(&app)?))
}

/// Adds a plugin, switched off. The same name replaces the earlier version.
#[tauri::command]
pub fn plugin_install(app: AppHandle, state: State<'_, Plugins>, source: String) -> Result<Vec<Info>, String> {
    if source.len() > MAX_SOURCE {
        return Err("That plugin is too large".into());
    }
    let (name, _) = header(&source)?;
    let dir = folder(&app)?;
    let id = hash(&name.to_lowercase())[..16].to_owned();
    if list(&dir).iter().filter(|plugin| plugin.id != id).count() >= MAX_PLUGINS {
        return Err(format!("Up to {MAX_PLUGINS} plugins"));
    }
    std::fs::create_dir_all(&dir).map_err(|_| "Could not save that plugin")?;
    std::fs::write(dir.join(format!("{id}.js")), source).map_err(|_| "Could not save that plugin")?;
    stop(&state, &id);
    Ok(list(&dir))
}

#[tauri::command]
pub fn plugin_enable(app: AppHandle, state: State<'_, Plugins>, id: String, on: bool) -> Result<Vec<Info>, String> {
    let dir = folder(&app)?;
    let source = read(&dir, &id)?;
    let mut map = enabled(&dir);
    stop(&state, &id);
    if on {
        map.insert(id.clone(), hash(&source));
    } else {
        map.remove(&id);
    }
    save_enabled(&dir, &map)?;
    if on {
        start(&app, &state, &id, source);
    }
    Ok(list(&dir))
}

#[tauri::command]
pub fn plugin_remove(app: AppHandle, state: State<'_, Plugins>, id: String) -> Result<Vec<Info>, String> {
    let dir = folder(&app)?;
    read(&dir, &id)?;
    stop(&state, &id);
    let mut map = enabled(&dir);
    map.remove(&id);
    save_enabled(&dir, &map)?;
    std::fs::remove_file(dir.join(format!("{id}.js"))).map_err(|_| "Could not remove that plugin")?;
    Ok(list(&dir))
}

/// Starts what was left on, once the main window can hear from plugins.
#[tauri::command]
pub fn plugins_start(app: AppHandle, state: State<'_, Plugins>) -> Result<(), String> {
    let dir = folder(&app)?;
    for plugin in list(&dir).into_iter().filter(|plugin| plugin.enabled) {
        if state.0.lock().is_ok_and(|running| !running.contains_key(&plugin.id)) {
            start(&app, &state, &plugin.id, read(&dir, &plugin.id)?);
        }
    }
    Ok(())
}

fn stop(state: &Plugins, id: &str) {
    // Dropping the sender ends the plugin's thread after its current event.
    if let Ok(mut running) = state.0.lock() {
        running.remove(id);
    }
}

fn start(app: &AppHandle, state: &Plugins, id: &str, source: String) {
    let Ok((name, permissions)) = header(&source) else { return };
    let (sender, events) = mpsc::sync_channel::<String>(16);
    let app = app.clone();
    let _ = std::thread::Builder::new().name("plugin".into()).stack_size(2 * 1024 * 1024).spawn(move || {
        let target = app.clone();
        let result = run(&source, &permissions, events, move |request| match request {
            Request::Action(action) => remote::send(&target, action),
            Request::Notify(text) => { let _ = target.emit_to("main", NOTICE, text); }
        });
        if let Err(error) = result {
            eprintln!("[plugin] {name} stopped: {error}");
            let _ = app.emit_to("main", STOPPED, format!("{name} stopped"));
        }
    });
    if let Ok(mut running) = state.0.lock() {
        running.insert(id.to_owned(), sender);
    }
}

#[derive(Debug, PartialEq)]
enum Request {
    Action(remote::Action),
    Notify(String),
}

/// Runs a plugin until its events end or it breaks a limit.
fn run(source: &str, permissions: &[&'static str], events: mpsc::Receiver<String>, send: impl Fn(Request) + 'static) -> Result<(), String> {
    let runtime = Runtime::new().map_err(|e| e.to_string())?;
    runtime.set_memory_limit(MEMORY);
    runtime.set_max_stack_size(STACK);
    let deadline = Arc::new(Mutex::new(Instant::now() + TURN));
    let watched = deadline.clone();
    runtime.set_interrupt_handler(Some(Box::new(move || watched.lock().map_or(true, |at| Instant::now() > *at))));
    let context = Context::full(&runtime).map_err(|e| e.to_string())?;

    let allowed = permissions.to_vec();
    let recent = Mutex::new(Vec::<Instant>::new());
    let ask = move |name: String, value: Option<f64>, text: String| -> bool {
        let notify = name == "notify";
        if !allowed.contains(if notify { &"notify" } else { &"control" }) {
            return false;
        }
        let Ok(mut recent) = recent.lock() else { return false };
        recent.retain(|at| at.elapsed() < Duration::from_secs(10));
        if recent.len() >= MAX_ACTIONS {
            return false;
        }
        let request = if notify {
            let text: String = text.chars().filter(|c| !c.is_control()).take(120).collect();
            Some(Request::Notify(text)).filter(|_| !name.is_empty())
        } else {
            remote::action(&name, value).map(Request::Action)
        };
        let Some(request) = request else { return false };
        recent.push(Instant::now());
        send(request);
        true
    };
    let turn = |code: &dyn Fn(&rquickjs::Ctx<'_>) -> Result<(), String>| -> Result<(), String> {
        *deadline.lock().map_err(|_| "stopped")? = Instant::now() + TURN;
        context.with(|ctx| {
            code(&ctx)?;
            // Promise callbacks count towards the same turn.
            ctx.drain_jobs().map_err(|_| "failed in a promise".to_owned())
        })?;
        // A promise can swallow the interruption, so check the clock as well.
        if deadline.lock().map_or(true, |at| Instant::now() > *at) {
            return Err("took too long".into());
        }
        Ok(())
    };
    context.with(|ctx| {
        let function = Function::new(ctx.clone(), ask).map_err(|e| e.to_string())?;
        ctx.globals().set("__send", function).map_err(|e| e.to_string())
    })?;
    turn(&|ctx| ctx.eval::<(), _>(PRELUDE).catch(ctx).map_err(|e| e.to_string()))?;
    turn(&|ctx| ctx.eval::<(), _>(source).catch(ctx).map_err(|e| e.to_string()))?;
    for event in events {
        if !permissions.contains(&"read") {
            continue;
        }
        turn(&|ctx| {
            let handler: Function = ctx.globals().get("__event").map_err(|e| e.to_string())?;
            handler.call::<_, ()>((event.as_str(),)).catch(ctx).map_err(|e| e.to_string())
        })?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn play(source: &str, permissions: &[&'static str], events: &[Player]) -> (Result<(), String>, Vec<Request>) {
        let (sender, receiver) = mpsc::sync_channel(16);
        for event in events {
            sender.send(serde_json::to_string(event).unwrap()).unwrap();
        }
        drop(sender);
        let asked = Arc::new(Mutex::new(Vec::new()));
        let kept = asked.clone();
        let result = run(source, permissions, receiver, move |request| kept.lock().unwrap().push(request));
        let asked = std::mem::take(&mut *asked.lock().unwrap());
        (result, asked)
    }
    fn song(title: &str) -> Player {
        Player { playing: true, title: Some(title.into()), ..Player::default() }
    }

    #[test]
    fn hears_songs_and_acts_only_with_permission() {
        let source = "malice.on('track', (p) => { if (p.title === 'Skip me') malice.next(); malice.notify('Now: ' + p.title); });";
        let events = [song("One"), song("One"), song("Skip me")];
        let (result, asked) = play(source, &["read", "control", "notify"], &events);
        assert_eq!(result, Ok(()));
        assert_eq!(asked, [Request::Notify("Now: One".into()), Request::Action(remote::action("next", None).unwrap()), Request::Notify("Now: Skip me".into())]);
        assert_eq!(play(source, &["read"], &events).1, []);
        assert_eq!(play(source, &["control", "notify"], &events).1, []);
        assert_eq!(play("malice.volume(5); malice.volume(0.5)", &["control"], &[]).1.len(), 1);
    }

    #[test]
    fn has_nothing_but_the_language() {
        let source = "for (const name of ['fetch','XMLHttpRequest','WebSocket','require','process','std','os','window','__TAURI_INTERNALS__','setTimeout','__send','print'])
            if (typeof globalThis[name] !== 'undefined') throw new Error(name);";
        assert_eq!(play(source, &[], &[]).0, Ok(()));
        assert!(play("import('fs').then(() => malice.next(), () => {});", &["control"], &[]).1.is_empty());
    }

    #[test]
    fn stops_plugins_that_never_finish_or_eat_memory() {
        let started = Instant::now();
        assert!(play("while (true) {}", &[], &[]).0.is_err());
        assert!(play("const a = []; while (true) a.push('x'.repeat(100000) + a.length);", &[], &[]).0.is_err());
        assert!(play("const f = () => f(); f();", &[], &[]).0.is_err());
        assert!(play("const again = () => Promise.resolve().then(again); again();", &[], &[]).0.is_err());
        assert!(play("(async () => { while (true) { try { await null; } catch {} } })();", &[], &[]).0.is_err());
        assert!(play("Promise.resolve().then(() => { while (true) {} }).catch(() => {});", &[], &[]).0.is_err());
        assert!(play("const g = () => { try { for (;;) ; } finally { g(); } }; g();", &[], &[]).0.is_err());
        assert!(started.elapsed() < Duration::from_secs(8));
        assert_eq!(play("for (let i = 0; i < 100; i++) malice.next();", &["control"], &[]).1.len(), MAX_ACTIONS);
    }

    #[test]
    fn reads_the_header_and_refuses_unknown_permissions() {
        assert_eq!(header("// @name Test\n// @permissions read, control read\ncode()"), Ok(("Test".into(), vec!["read", "control"])));
        assert!(header("// @name Test\n// @permissions files").is_err());
        assert!(header("code(); // @name Late").is_err());
        assert!(!valid_id("../../etc/passwd"));
    }
}
