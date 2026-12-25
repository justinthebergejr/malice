//! Jellyfin: a music server the listener runs themself. Sign-in with a username and
//! password gives an access token; the token, server address and user live in the OS
//! credential store, never in settings files. Browsing returns the same item shape as
//! YouTube Music browsing (with `jf-` IDs), and audio is the original file, downloaded in
//! ranges into the media cache by `stream.rs`, like a YouTube song.

use std::io::Read;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::playback::{Playback, StreamResponse};
use crate::{artwork, stream};

const KEYRING_SERVICE: &str = "com.malice.player";
const SESSION_KEY: &str = "jellyfin-session";
const CLIENT: &str = "Malice";
const PAGE: u32 = 100;
const MAX_JSON_BYTES: u64 = 16 * 1024 * 1024;
/// Containers the web views on Windows and macOS play, and the cache file extension each
/// is stored under.
const CONTAINERS: &[(&str, &str)] = &[
    ("mp3", "mp3"), ("flac", "flac"), ("m4a", "m4a"), ("mp4", "m4a"), ("aac", "aac"),
    ("ogg", "ogg"), ("oga", "ogg"), ("opus", "opus"), ("wav", "wav"), ("webm", "webm"), ("webma", "webm"),
];
pub const CACHE_EXTS: &[&str] = &["mp3", "flac", "m4a", "aac", "ogg", "opus", "wav", "webm"];

#[derive(Serialize, Deserialize, Clone)]
struct Session {
    server: String,
    server_name: String,
    user_id: String,
    user_name: String,
    token: String,
    device_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub server: String,
    pub server_name: String,
    pub user: String,
}

impl From<&Session> for Status {
    fn from(session: &Session) -> Self {
        Self { server: session.server.clone(), server_name: session.server_name.clone(), user: session.user_name.clone() }
    }
}

/// `None` until first read from the credential store; then the session or `None`.
static SESSION: Mutex<Option<Option<Session>>> = Mutex::new(None);

fn session() -> Option<Session> {
    let mut slot = SESSION.lock().ok()?;
    if slot.is_none() {
        let stored = keyring::Entry::new(KEYRING_SERVICE, SESSION_KEY).ok()
            .and_then(|entry| entry.get_password().ok())
            .and_then(|text| serde_json::from_str::<Session>(&text).ok());
        *slot = Some(stored);
    }
    slot.clone().flatten()
}

fn store(session: Option<&Session>) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, SESSION_KEY).map_err(|_| "Credential store unavailable")?;
    match session {
        Some(session) => {
            let text = serde_json::to_string(session).map_err(|_| "Could not save the Jellyfin sign-in")?;
            entry.set_password(&text).map_err(|_| "Could not save to the credential store")?;
        }
        None => { let _ = entry.delete_credential(); }
    }
    if let Ok(mut slot) = SESSION.lock() { *slot = Some(session.cloned()); }
    Ok(())
}

fn signed_in() -> Result<Session, String> {
    session().ok_or_else(|| "Not connected".to_string())
}

pub fn status() -> Option<Status> {
    session().as_ref().map(Status::from)
}

// ---- HTTP ------------------------------------------------------------------------------

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(8)).timeout(Duration::from_secs(20))
        .redirects(0).build()
}

fn quoted(value: &str) -> String {
    value.chars().filter(|c| !c.is_control() && *c != '"' && *c != ',').collect()
}

/// Jellyfin's client identification, with the token once signed in.
fn authorization(device_id: &str, token: Option<&str>) -> String {
    let device = quoted(&std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).unwrap_or_else(|_| "Desktop".into()));
    let mut header = format!(
        "MediaBrowser Client=\"{CLIENT}\", Device=\"{}\", DeviceId=\"{}\", Version=\"{}\"",
        if device.is_empty() { "Desktop".into() } else { device }, quoted(device_id), env!("CARGO_PKG_VERSION"),
    );
    if let Some(token) = token { header.push_str(&format!(", Token=\"{}\"", quoted(token))); }
    header
}

fn read_json(response: ureq::Response) -> Result<Value, String> {
    let mut bytes = Vec::new();
    response.into_reader().take(MAX_JSON_BYTES + 1).read_to_end(&mut bytes).map_err(|_| "Jellyfin read failed")?;
    if bytes.len() as u64 > MAX_JSON_BYTES { return Err("Jellyfin response too large".into()); }
    serde_json::from_slice(&bytes).map_err(|_| "Invalid Jellyfin response".to_string())
}

fn http_error(error: ureq::Error) -> String {
    match error {
        ureq::Error::Status(401, _) => "Sign-in expired".into(),
        ureq::Error::Status(code, _) if (300..400).contains(&code) => "Jellyfin server moved; check the address".into(),
        ureq::Error::Status(code, _) => format!("Jellyfin HTTP {code}"),
        ureq::Error::Transport(_) => "Jellyfin server unreachable".into(),
    }
}

fn get(session: &Session, path: &str, query: &[(&str, String)]) -> Result<Value, String> {
    let mut request = agent().get(&format!("{}{path}", session.server))
        .set("Authorization", &authorization(&session.device_id, Some(&session.token)))
        .set("Accept", "application/json");
    for (name, value) in query { request = request.query(name, value); }
    let result = request.call().map_err(http_error).and_then(read_json);
    if result.as_ref().err().is_some_and(|e| e == "Sign-in expired") {
        // The token was revoked on the server (signed out there, or user removed).
        let _ = store(None);
    }
    result
}

/// `/Items` for the user: the 10.9+ route, else the older per-user route.
fn items(session: &Session, query: &[(&str, String)]) -> Result<Value, String> {
    let mut with_user = query.to_vec();
    with_user.push(("userId", session.user_id.clone()));
    match get(session, "/Items", &with_user) {
        Err(error) if error == "Jellyfin HTTP 404" || error == "Jellyfin HTTP 400" =>
            get(session, &format!("/Users/{}/Items", session.user_id), query),
        other => other,
    }
}

// ---- Sign-in ---------------------------------------------------------------------------

/// `host:8096` → `http://host:8096`; keeps a reverse-proxy path, drops query and slashes.
fn normalize_server(raw: &str) -> Result<String, String> {
    let raw = raw.trim();
    if raw.is_empty() || raw.len() > 512 { return Err("Enter your Jellyfin server address".into()); }
    let with_scheme = if raw.contains("://") { raw.to_owned() } else { format!("http://{raw}") };
    let mut url = url::Url::parse(&with_scheme).map_err(|_| "Invalid server address")?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none_or(str::is_empty)
        || !url.username().is_empty() || url.password().is_some() {
        return Err("Invalid server address".into());
    }
    url.set_query(None);
    url.set_fragment(None);
    Ok(url.as_str().trim_end_matches('/').to_owned())
}

fn random_hex(bytes: usize) -> Result<String, String> {
    let mut raw = vec![0u8; bytes];
    getrandom::fill(&mut raw).map_err(|_| "Random source unavailable")?;
    Ok(raw.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn sign_in(server: &str, username: &str, password: &str) -> Result<Status, String> {
    let mut server = normalize_server(server)?;
    let username = username.trim();
    if username.is_empty() || username.len() > 256 || password.len() > 1024 { return Err("Enter your username".into()); }
    // Confirm it is a Jellyfin server first. A plain http→https redirect is followed once,
    // so the saved address is the one that answers.
    let public = |base: &str| agent().get(&format!("{base}/System/Info/Public")).call();
    let info = match public(&server) {
        Err(ureq::Error::Status(code, response)) if (300..400).contains(&code) => {
            let location = response.header("Location").unwrap_or("").to_owned();
            let moved = location.strip_suffix("/System/Info/Public").map(normalize_server).transpose()?
                .ok_or("Jellyfin server moved; check the address")?;
            server = moved;
            public(&server).map_err(http_error)?
        }
        other => other.map_err(http_error)?,
    };
    let info = read_json(info)?;
    let product = info.get("ProductName").and_then(Value::as_str).unwrap_or("");
    if !product.to_ascii_lowercase().contains("jellyfin") { return Err("Not a Jellyfin server".into()); }
    let server_name = text(&info, "ServerName").unwrap_or_else(|| "Jellyfin".into());

    let device_id = session().map(|s| s.device_id).filter(|d| !d.is_empty()).map_or_else(|| random_hex(16), Ok)?;
    let response = agent().post(&format!("{server}/Users/AuthenticateByName"))
        .set("Authorization", &authorization(&device_id, None))
        .set("Accept", "application/json")
        .set("Content-Type", "application/json")
        .send_string(&json!({ "Username": username, "Pw": password }).to_string())
        .map_err(|error| match error {
            ureq::Error::Status(401, _) => "Wrong username or password".to_string(),
            other => http_error(other),
        })?;
    let auth = read_json(response)?;
    let token = text(&auth, "AccessToken").ok_or("Invalid Jellyfin response")?;
    let user = auth.get("User").ok_or("Invalid Jellyfin response")?;
    let user_id = text(user, "Id").and_then(|id| clean_id(&id)).ok_or("Invalid Jellyfin response")?;
    let session = Session {
        server, server_name, user_id, token, device_id,
        user_name: text(user, "Name").unwrap_or_else(|| username.to_owned()),
    };
    store(Some(&session))?;
    Ok(Status::from(&session))
}

pub fn sign_out() -> Result<(), String> {
    if let Some(session) = session() {
        // Best effort: end the token on the server too.
        let _ = agent().post(&format!("{}/Sessions/Logout", session.server))
            .set("Authorization", &authorization(&session.device_id, Some(&session.token))).call();
    }
    store(None)
}

// ---- Items -----------------------------------------------------------------------------

fn text(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned)
}

/// Jellyfin IDs are GUIDs, sent as 32 hex digits (sometimes with dashes).
fn clean_id(raw: &str) -> Option<String> {
    let id: String = raw.chars().filter(|c| *c != '-').collect::<String>().to_ascii_lowercase();
    (id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit())).then_some(id)
}

/// `jf-<id>` from the frontend back to the server's ID.
fn item_id(raw: &str) -> Result<String, String> {
    raw.strip_prefix("jf-").and_then(clean_id).ok_or_else(|| "Invalid Jellyfin item".into())
}

fn ref_id(id: &str) -> String { format!("jf-{id}") }

fn names(value: &Value, key: &str) -> Vec<(String, String)> {
    value.get(key).and_then(Value::as_array).map(|list| list.iter().filter_map(|entry| {
        Some((text(entry, "Name")?, clean_id(&text(entry, "Id")?)?))
    }).take(8).collect()).unwrap_or_default()
}

/// One Jellyfin item as a Music item (the shape `parsePage` in `music.ts` reads).
fn to_item(raw: &Value) -> Option<Value> {
    let id = clean_id(&text(raw, "Id")?)?;
    let title = text(raw, "Name")?;
    let kind = match raw.get("Type").and_then(Value::as_str)? {
        "Audio" => "song",
        "MusicAlbum" => "album",
        "MusicArtist" => "artist",
        "Playlist" => "playlist",
        _ => return None,
    };
    let artists = if kind == "album" { names(raw, "AlbumArtists") } else { names(raw, "ArtistItems") };
    let artist = match kind {
        "artist" => String::new(),
        "album" => text(raw, "AlbumArtist").unwrap_or_else(|| join(&artists)),
        _ => { let joined = join(&artists); if joined.is_empty() { text(raw, "AlbumArtist").unwrap_or_default() } else { joined } }
    };
    let has_own = raw.get("ImageTags").and_then(|tags| tags.get("Primary")).is_some();
    let album_id = text(raw, "AlbumId").and_then(|a| clean_id(&a));
    let art = if has_own { Some(id.clone()) }
        else if raw.get("AlbumPrimaryImageTag").and_then(Value::as_str).is_some() { album_id.clone() }
        else { None };
    let seconds = raw.get("RunTimeTicks").and_then(Value::as_f64).map(|t| (t / 10_000_000.0).round()).unwrap_or(0.0);
    let detail = match kind {
        "album" => raw.get("ProductionYear").and_then(Value::as_u64).map(|y| y.to_string()),
        "playlist" => raw.get("ChildCount").and_then(Value::as_u64).map(|n| format!("{n} songs")),
        _ => None,
    };
    Some(json!({
        "id": ref_id(&id), "kind": kind, "title": title, "artist": artist,
        "album": if kind == "song" { text(raw, "Album") } else { None },
        "durationSec": seconds, "artUrl": art.map(|a| format!("jellyfin:image/{a}")),
        "detail": detail,
        "artists": artists.iter().map(|(name, id)| json!({ "name": name, "id": ref_id(id) })).collect::<Vec<_>>(),
        "albumId": if kind == "song" { album_id.map(|a| ref_id(&a)) } else { None },
        "available": true,
    }))
}

fn join(artists: &[(String, String)]) -> String {
    artists.iter().map(|(name, _)| name.as_str()).collect::<Vec<_>>().join(", ")
}

const FIELDS: &str = "PrimaryImageAspectRatio,ProductionYear,ChildCount";

fn page(raw: Value, start: u32) -> Value {
    let list = raw.get("Items").and_then(Value::as_array).cloned().unwrap_or_default();
    let total = raw.get("TotalRecordCount").and_then(Value::as_u64).unwrap_or(0);
    let items: Vec<Value> = list.iter().filter_map(to_item).collect();
    let next = u64::from(start) + list.len() as u64;
    let continuation = (!list.is_empty() && next < total).then(|| next.to_string());
    json!({ "items": items, "continuation": continuation })
}

fn start_of(continuation: Option<&str>) -> Result<u32, String> {
    continuation.map_or(Ok(0), |c| c.parse::<u32>().map_err(|_| "Invalid Jellyfin continuation".to_string()))
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum BrowseKind { Albums, Artists, Playlists, Songs }

/// The listener's whole music library, one kind at a time, optionally searched.
pub fn browse(kind: BrowseKind, query: Option<&str>, continuation: Option<&str>) -> Result<Value, String> {
    let session = signed_in()?;
    let start = start_of(continuation)?;
    let mut params: Vec<(&str, String)> = vec![
        ("StartIndex", start.to_string()), ("Limit", PAGE.to_string()), ("Recursive", "true".into()),
        ("Fields", FIELDS.into()), ("EnableImageTypes", "Primary".into()), ("ImageTypeLimit", "1".into()),
    ];
    let query = query.map(str::trim).filter(|q| !q.is_empty());
    if let Some(query) = query {
        if query.len() > 200 { return Err("Search must be 1–200 bytes".into()); }
        params.push(("SearchTerm", query.to_owned()));
    }
    let sort = |by: &str| [("SortBy", by.to_owned()), ("SortOrder", "Ascending".to_owned())];
    let raw = match kind {
        BrowseKind::Artists => {
            params.push(("userId", session.user_id.clone()));
            params.extend(sort("SortName"));
            get(&session, "/Artists/AlbumArtists", &params)?
        }
        BrowseKind::Albums => {
            params.push(("IncludeItemTypes", "MusicAlbum".into()));
            params.extend(sort("AlbumArtist,SortName"));
            items(&session, &params)?
        }
        BrowseKind::Playlists => {
            params.push(("IncludeItemTypes", "Playlist".into()));
            params.push(("MediaTypes", "Audio".into()));
            params.extend(sort("SortName"));
            items(&session, &params)?
        }
        BrowseKind::Songs => {
            params.push(("IncludeItemTypes", "Audio".into()));
            params.extend(sort("AlbumArtist,Album,ParentIndexNumber,IndexNumber,SortName"));
            items(&session, &params)?
        }
    };
    Ok(page(raw, start))
}

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum CollectionKind { Album, Playlist }

/// An album's or playlist's songs, in order.
pub fn collection(id: &str, kind: CollectionKind, continuation: Option<&str>) -> Result<Value, String> {
    let session = signed_in()?;
    let id = item_id(id)?;
    let start = start_of(continuation)?;
    let mut params: Vec<(&str, String)> = vec![
        ("ParentId", id), ("StartIndex", start.to_string()), ("Limit", "200".into()),
        ("IncludeItemTypes", "Audio".into()), ("Fields", FIELDS.into()),
    ];
    // A playlist keeps its own order; an album goes by disc and track number.
    if kind == CollectionKind::Album { params.push(("SortBy", "ParentIndexNumber,IndexNumber,SortName".into())); }
    Ok(page(items(&session, &params)?, start))
}

/// An artist's albums and songs, in the `MusicArtist` shape the artist page reads.
pub fn artist(id: &str) -> Result<Value, String> {
    let session = signed_in()?;
    let id = item_id(id)?;
    let detail = items(&session, &[("Ids", id.clone()), ("Fields", "Overview".into())])?;
    let first = detail.get("Items").and_then(Value::as_array).and_then(|l| l.first()).cloned().unwrap_or(Value::Null);
    let name = text(&first, "Name").ok_or("Invalid Jellyfin item")?;
    let list = |types: &str, sort: &str, limit: &str| items(&session, &[
        ("AlbumArtistIds", id.clone()), ("Recursive", "true".into()), ("IncludeItemTypes", types.into()),
        ("SortBy", sort.into()), ("SortOrder", "Descending".into()), ("Limit", limit.into()), ("Fields", FIELDS.into()),
    ]).map(|raw| page(raw, 0)["items"].clone());
    let albums = list("MusicAlbum", "ProductionYear,SortName", "200")?;
    let songs = list("Audio", "PlayCount,SortName", "10")?;
    let has_art = first.get("ImageTags").and_then(|t| t.get("Primary")).is_some();
    Ok(json!({
        "id": ref_id(&id), "name": name, "description": text(&first, "Overview").map(|o| o.chars().take(4000).collect::<String>()),
        "subscribers": null, "artUrl": has_art.then(|| format!("jellyfin:image/{id}")), "songsPlaylist": null,
        "songs": songs, "albums": albums, "singles": [], "playlists": [], "kind": "artist", "verified": null, "subscribed": null,
    }))
}

/// A cover, sized for display. Bounded to JPEG/PNG/WebP like every other artwork read.
pub fn image(id: &str, size: u32) -> Result<Vec<u8>, String> {
    let session = signed_in()?;
    let id = clean_id(id).ok_or("Invalid Jellyfin item")?;
    let size = size.clamp(64, 1200).to_string();
    let response = agent().get(&format!("{}/Items/{id}/Images/Primary", session.server))
        .set("Authorization", &authorization(&session.device_id, Some(&session.token)))
        .query("maxWidth", &size).query("maxHeight", &size).query("quality", "90").query("format", "Jpg")
        .call().map_err(|_| "Artwork unavailable")?;
    artwork::read_image_bytes(response.into_reader())
}

/// The cache file extension for a Jellyfin container list such as `mov,mp4,m4a,3gp`.
fn container_ext(container: &str) -> Option<&'static str> {
    let parts: Vec<String> = container.split(',').map(|p| p.trim().to_ascii_lowercase()).collect();
    CONTAINERS.iter().find(|(name, _)| parts.iter().any(|p| p == name)).map(|(_, ext)| *ext)
}

/// A song's audio through the media server: cached file, download in progress, or a new
/// progressive download of the original file. Blocking; run it on a worker thread.
pub fn stream(playback: &Playback, id: &str) -> Result<StreamResponse, String> {
    let started = Instant::now();
    let id = item_id(id)?;
    let key = ref_id(&id);
    let job = playback.jobs.get(&format!("audio:{key}"));
    let _job = job.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let done = |url: String, path: &std::path::Path, via, duration_sec| Ok(StreamResponse {
        url, path: path.to_string_lossy().into_owned(), via, resolve_ms: started.elapsed().as_millis() as u64, duration_sec,
    });
    if let Some(path) = stream::cached_named(&playback.cache_dir, &key, CACHE_EXTS) {
        let media_id = playback.media.register(path.clone());
        return done(playback.media.url_for(&media_id), &path, "cache", None);
    }
    {
        let mut active = playback.streams.lock().map_err(|_| "Stream state unavailable")?;
        active.retain(|_, g| !g.failed() && !g.complete());
        if let Some(growing) = active.get(&key).cloned() {
            let media_id = playback.media.register_growing(growing.clone());
            return done(playback.media.url_for(&media_id), &growing.path, "stream", growing.duration());
        }
    }
    let session = signed_in()?;
    let detail = items(&session, &[("Ids", id.clone()), ("Fields", "MediaSources".into())])?;
    let item = detail.get("Items").and_then(Value::as_array).and_then(|l| l.first()).ok_or("Song unavailable")?;
    let source = item.get("MediaSources").and_then(Value::as_array).and_then(|l| l.first());
    let container = source.and_then(|s| text(s, "Container")).or_else(|| text(item, "Container")).unwrap_or_default();
    let ext = container_ext(&container).ok_or("This audio format can't be played yet")?;
    let size = source.and_then(|s| s.get("Size")).and_then(Value::as_u64);
    let duration = item.get("RunTimeTicks").and_then(Value::as_f64).map(|t| t / 10_000_000.0);
    let mut url = url::Url::parse(&format!("{}/Audio/{id}/stream", session.server)).map_err(|_| "Invalid server address")?;
    url.query_pairs_mut().append_pair("static", "true");
    if let Some(source_id) = source.and_then(|s| text(s, "Id")).and_then(|s| clean_id(&s)) {
        url.query_pairs_mut().append_pair("mediaSourceId", &source_id);
    }
    let headers = vec![("Authorization".to_owned(), authorization(&session.device_id, Some(&session.token)))];
    let growing = stream::start_trusted(url, ext, headers, size, &playback.cache_dir, &key)?;
    growing.set_duration(duration);
    if let Ok(mut active) = playback.streams.lock() { active.insert(key.clone(), growing.clone()); }
    eprintln!("[stream] {key} via jellyfin, playable after {}ms", started.elapsed().as_millis());
    let media_id = playback.media.register_growing(growing.clone());
    done(playback.media.url_for(&media_id), &growing.path, "stream", growing.duration())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn server_addresses_are_normalized() {
        assert_eq!(normalize_server("192.168.1.5:8096").unwrap(), "http://192.168.1.5:8096");
        assert_eq!(normalize_server(" https://media.example.com/jellyfin/?x=1 ").unwrap(), "https://media.example.com/jellyfin");
        assert!(normalize_server("ftp://host").is_err());
        assert!(normalize_server("https://user:pw@host").is_err());
        assert!(normalize_server("").is_err());
    }

    #[test]
    fn ids_must_be_guids() {
        assert_eq!(clean_id("0123456789ABCDEF0123456789abcdef").unwrap(), "0123456789abcdef0123456789abcdef");
        assert_eq!(clean_id("01234567-89ab-cdef-0123-456789abcdef").unwrap(), "0123456789abcdef0123456789abcdef");
        assert!(clean_id("../../etc").is_none());
        assert!(item_id("0123456789abcdef0123456789abcdef").is_err());
        assert!(item_id("jf-0123456789abcdef0123456789abcdef").is_ok());
    }

    #[test]
    fn containers_map_to_playable_extensions() {
        assert_eq!(container_ext("mov,mp4,m4a,3gp,3g2,mj2"), Some("m4a"));
        assert_eq!(container_ext("flac"), Some("flac"));
        assert_eq!(container_ext("MP3"), Some("mp3"));
        assert_eq!(container_ext("ape"), None);
        assert_eq!(container_ext("asf"), None);
    }

    #[test]
    fn songs_map_to_music_items() {
        let raw = json!({
            "Id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "Name": "Song", "Type": "Audio", "Album": "Record",
            "AlbumId": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "AlbumPrimaryImageTag": "tag",
            "ArtistItems": [{ "Name": "One", "Id": "cccccccccccccccccccccccccccccccc" }, { "Name": "Two", "Id": "dddddddddddddddddddddddddddddddd" }],
            "RunTimeTicks": 2_105_000_000u64,
        });
        let item = to_item(&raw).unwrap();
        assert_eq!(item["id"], "jf-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
        assert_eq!(item["kind"], "song");
        assert_eq!(item["artist"], "One, Two");
        assert_eq!(item["durationSec"], 211.0);
        assert_eq!(item["artUrl"], "jellyfin:image/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
        assert_eq!(item["albumId"], "jf-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
        assert_eq!(item["artists"][1]["id"], "jf-dddddddddddddddddddddddddddddddd");
        assert!(to_item(&json!({ "Id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "Name": "Movie", "Type": "Movie" })).is_none());
    }

    #[test]
    fn pages_continue_until_the_total() {
        let song = |n: u8| json!({ "Id": format!("{:032x}", n), "Name": "S", "Type": "Audio" });
        let first = page(json!({ "Items": [song(1), song(2)], "TotalRecordCount": 3 }), 0);
        assert_eq!(first["continuation"], "2");
        let last = page(json!({ "Items": [song(3)], "TotalRecordCount": 3 }), 2);
        assert!(last["continuation"].is_null());
    }

    #[test]
    fn header_values_cannot_break_out_of_quotes() {
        let header = authorization("dev\"ice", Some("to,ken\n"));
        assert!(header.contains("DeviceId=\"device\""));
        assert!(header.contains("Token=\"token\""));
    }
}
