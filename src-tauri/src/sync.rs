//! Encrypted sync through a folder the listener already shares between their devices
//! (iCloud Drive, Dropbox, Syncthing). There is no Malice server.
//!
//! Each device writes only its own file, so two devices never fight over one, and reads the
//! others'. A file is sealed with AES-256-GCM under a key made from the passphrase
//! (Argon2id), so whoever runs the folder sees only sizes and times. The passphrase stays in
//! the OS credential store. The folder is chosen in the system's own dialog, never by the
//! webview.

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

const KEYRING_SERVICE: &str = "com.malice.player";
const KEYRING_USER: &str = "sync-passphrase";
const MAGIC: &[u8] = b"MALICE-SYNC-1\n";
const SALT: usize = 16;
const NONCE: usize = 12;
const MAX_FILE: u64 = 32 * 1024 * 1024;
const MAX_DEVICES: usize = 20;
const MIN_PASSPHRASE: usize = 12;

#[derive(Clone, Serialize, Deserialize)]
struct Config {
    folder: PathBuf,
    device: String,
    /// This device's salt; every other file names its own.
    salt: String,
}

/// Keys already made from the passphrase, by salt: each takes a noticeable moment.
#[derive(Default)]
pub struct Sync(Mutex<HashMap<[u8; SALT], [u8; 32]>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    folder: String,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Exchange {
    others: Vec<String>,
    /// Files made with another passphrase, or damaged.
    unreadable: usize,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex<const N: usize>(text: &str) -> Option<[u8; N]> {
    if text.len() != N * 2 || !text.is_ascii() {
        return None;
    }
    let mut out = [0u8; N];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&text[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(out)
}

fn random<const N: usize>() -> Result<[u8; N], String> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(|_| "Random source unavailable")?;
    Ok(bytes)
}

fn derive(passphrase: &str, salt: &[u8; SALT]) -> Result<[u8; 32], String> {
    let params = Params::new(64 * 1024, 3, 1, Some(32)).map_err(|_| "Encryption unavailable")?;
    let mut key = [0u8; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(passphrase.as_bytes(), salt, &mut key).map_err(|_| "Encryption unavailable")?;
    Ok(key)
}

struct Keys<'a> {
    passphrase: &'a str,
    known: &'a mut HashMap<[u8; SALT], [u8; 32]>,
}

impl Keys<'_> {
    fn get(&mut self, salt: [u8; SALT]) -> Result<[u8; 32], String> {
        if let Some(key) = self.known.get(&salt) {
            return Ok(*key);
        }
        let key = derive(self.passphrase, &salt)?;
        self.known.insert(salt, key);
        Ok(key)
    }
}

fn seal(keys: &mut Keys<'_>, salt: [u8; SALT], name: &str, text: &str) -> Result<Vec<u8>, String> {
    let cipher = Aes256Gcm::new(&Key::<Aes256Gcm>::from(keys.get(salt)?));
    let nonce: [u8; NONCE] = random()?;
    // The file's name is authenticated too: one device's file can't be passed off as another's.
    let sealed = cipher.encrypt(&Nonce::from(nonce), Payload { msg: text.as_bytes(), aad: name.as_bytes() }).map_err(|_| "Encryption failed")?;
    Ok([MAGIC, &salt, &nonce, &sealed].concat())
}

fn open(keys: &mut Keys<'_>, name: &str, bytes: &[u8]) -> Option<String> {
    let rest = bytes.strip_prefix(MAGIC)?;
    let salt: [u8; SALT] = rest.get(..SALT)?.try_into().ok()?;
    let nonce: [u8; NONCE] = rest.get(SALT..SALT + NONCE)?.try_into().ok()?;
    let cipher = Aes256Gcm::new(&Key::<Aes256Gcm>::from(keys.get(salt).ok()?));
    let text = cipher.decrypt(&Nonce::from(nonce), Payload { msg: rest.get(SALT + NONCE..)?, aad: name.as_bytes() }).ok()?;
    String::from_utf8(text).ok()
}

fn file_name(device: &str) -> String {
    format!("malice-{device}.sync")
}

fn is_ours(name: &str) -> bool {
    name.strip_prefix("malice-").and_then(|n| n.strip_suffix(".sync")).is_some_and(|id| unhex::<8>(id).is_some())
}

/// Reads every other device's file, then writes this one's if there is something new.
fn exchange(config: &Config, keys: &mut Keys<'_>, data: Option<&str>) -> Result<Exchange, String> {
    let own = file_name(&config.device);
    let entries = std::fs::read_dir(&config.folder).map_err(|_| "The sync folder can't be opened")?;
    let (mut others, mut unreadable) = (Vec::new(), 0);
    let mut names: Vec<String> = entries.flatten().filter_map(|e| e.file_name().into_string().ok()).filter(|n| is_ours(n) && *n != own).collect();
    names.sort();
    for name in names.into_iter().take(MAX_DEVICES) {
        let path = config.folder.join(&name);
        let small = std::fs::symlink_metadata(&path).is_ok_and(|m| m.is_file() && m.len() <= MAX_FILE);
        match small.then(|| std::fs::read(&path).ok()).flatten().and_then(|bytes| open(keys, &name, &bytes)) {
            Some(text) => others.push(text),
            None => unreadable += 1,
        }
    }
    if let Some(data) = data {
        let salt = unhex(&config.salt).ok_or("Sync needs to be set up again")?;
        let sealed = seal(keys, salt, &own, data)?;
        if sealed.len() as u64 > MAX_FILE {
            return Err("Too much to sync".into());
        }
        crate::library_fs::atomic_write(&config.folder.join(&own), &sealed).map_err(|_| "The sync folder can't be written")?;
    }
    Ok(Exchange { others, unreadable })
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|_| "No app data folder")?.join("sync.json"))
}

fn config(path: &Path) -> Option<Config> {
    let config: Config = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
    unhex::<8>(&config.device)?;
    Some(config)
}

fn status_of(config: &Config) -> Status {
    Status { folder: config.folder.file_name().map_or_else(String::new, |n| n.to_string_lossy().into_owned()) }
}

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|_| "Credential store unavailable".into())
}

#[tauri::command]
pub fn sync_status(app: AppHandle) -> Result<Option<Status>, String> {
    Ok(config(&config_path(&app)?).as_ref().map(status_of))
}

/// Asks for the folder, checks the passphrase against files already there, and saves both.
#[tauri::command]
pub async fn sync_setup(app: AppHandle, passphrase: String) -> Result<Option<Status>, String> {
    use tauri_plugin_dialog::DialogExt;
    if passphrase.chars().count() < MIN_PASSPHRASE || passphrase.len() > 512 {
        return Err(format!("Use at least {MIN_PASSPHRASE} characters"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let Some(picked) = app.dialog().file().blocking_pick_folder() else { return Ok(None) };
        let folder = picked.into_path().map_err(|_| "That folder can't be used")?;
        let path = config_path(&app)?;
        // The same device keeps its file when it is set up again.
        let device = config(&path).map_or_else(|| random::<8>().map(|id| hex(&id)), |old| Ok(old.device))?;
        let config = Config { folder, device, salt: hex(&random::<SALT>()?) };
        let state = app.state::<Sync>();
        let mut known = state.0.lock().map_err(|_| "Sync unavailable")?;
        known.clear();
        let found = exchange(&config, &mut Keys { passphrase: &passphrase, known: &mut known }, None)?;
        if found.others.is_empty() && found.unreadable > 0 {
            known.clear();
            return Err("That passphrase doesn't open the files already in this folder".to_owned());
        }
        entry()?.set_password(&passphrase).map_err(|_| "Credential store unavailable")?;
        let text = serde_json::to_vec(&config).map_err(|_| "Could not save sync")?;
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        crate::library_fs::atomic_write(&path, &text).map_err(|_| "Could not save sync")?;
        Ok(Some(status_of(&config)))
    }).await.map_err(|_| "Sync failed")?
}

/// Stops syncing here. Files in the folder stay, for the other devices.
#[tauri::command]
pub fn sync_off(app: AppHandle, state: State<'_, Sync>) -> Result<(), String> {
    if let Ok(mut known) = state.0.lock() {
        known.clear();
    }
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => {}
        Err(_) => return Err("Could not remove the saved passphrase".into()),
    }
    match std::fs::remove_file(config_path(&app)?) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err("Could not turn sync off".into()),
        _ => Ok(()),
    }
}

/// `data` is this device's document, or nothing when it hasn't changed.
#[tauri::command]
pub async fn sync_exchange(app: AppHandle, data: Option<String>) -> Result<Exchange, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let config = config(&config_path(&app)?).ok_or("Sync is off")?;
        let passphrase = entry()?.get_password().map_err(|_| "Sync needs its passphrase again")?;
        let state = app.state::<Sync>();
        let mut known = state.0.lock().map_err(|_| "Sync unavailable")?;
        exchange(&config, &mut Keys { passphrase: &passphrase, known: &mut known }, data.as_deref())
    }).await.map_err(|_| "Sync failed")?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn device(folder: &Path, id: u8) -> Config {
        Config { folder: folder.into(), device: hex(&[id; 8]), salt: hex(&[id; SALT]) }
    }
    fn with(passphrase: &str, config: &Config, data: Option<&str>) -> Exchange {
        exchange(config, &mut Keys { passphrase, known: &mut HashMap::new() }, data).unwrap()
    }

    #[test]
    fn devices_read_each_other_and_nothing_is_readable_without_the_passphrase() {
        let dir = std::env::temp_dir().join(format!("malice-sync-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (a, b) = (device(&dir, 1), device(&dir, 2));
        assert_eq!(with("correct horse battery", &a, Some("from a: secret song")), Exchange { others: vec![], unreadable: 0 });
        assert_eq!(with("correct horse battery", &b, Some("from b")).others, ["from a: secret song"]);
        assert_eq!(with("correct horse battery", &a, None).others, ["from b"]);
        assert_eq!(with("wrong passphrase!", &b, None), Exchange { others: vec![], unreadable: 1 });

        let path = dir.join(file_name(&a.device));
        let mut bytes = std::fs::read(&path).unwrap();
        assert!(!bytes.windows(6).any(|w| w == b"secret"));
        // Passed off as another device's file, or changed by one bit: refused.
        std::fs::copy(&path, dir.join(file_name(&hex(&[3; 8])))).unwrap();
        *bytes.last_mut().unwrap() ^= 1;
        std::fs::write(&path, bytes).unwrap();
        std::fs::write(dir.join("malice-notes.sync"), "someone else's file").unwrap();
        assert_eq!(with("correct horse battery", &b, None), Exchange { others: vec![], unreadable: 2 });
        std::fs::remove_dir_all(&dir).ok();
    }
}
