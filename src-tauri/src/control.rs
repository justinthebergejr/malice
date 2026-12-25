//! The local control API: other programs on this computer (Stream Deck, scripts) can read
//! what is playing and press the player's buttons.
//!
//! Off until switched on. It listens on 127.0.0.1 only and every request needs the key made
//! when it was switched on. Web pages are refused outright: a request with an `Origin`, or
//! with a `Host` that isn't this address (DNS rebinding), never reaches the key check.

use crate::remote::{self, Remote};
use serde::Serialize;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tiny_http::{Header, Method, Request, Response, Server};

pub const PORT: u16 = 47_821;
const KEYRING_SERVICE: &str = "com.malice.player";
const KEYRING_USER: &str = "control-api-key";

#[derive(Default)]
pub struct Control(Mutex<Option<Arc<Server>>>);

#[derive(Serialize)]
pub struct Status {
    port: u16,
    key: String,
}

fn stored_key() -> Option<String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).ok()?.get_password().ok().filter(|key| key.len() == 48)
}

fn new_key() -> Result<String, String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|_| "Could not make a key")?;
    let key: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).and_then(|entry| entry.set_password(&key)).map_err(|_| "Credential store unavailable")?;
    Ok(key)
}

/// Switches the API on or off. `renew` replaces the key, which ends every program's access.
#[tauri::command]
pub async fn control_set(app: AppHandle, state: State<'_, Control>, on: bool, renew: bool) -> Result<Option<Status>, String> {
    let mut running = state.0.lock().map_err(|_| "Control API unavailable")?;
    if let Some(server) = running.take() {
        server.unblock();
    }
    if !on {
        return Ok(None);
    }
    let key = match stored_key().filter(|_| !renew) {
        Some(key) => key,
        None => new_key()?,
    };
    let server = bind()?;
    *running = Some(server.clone());
    let expected = key.clone();
    std::thread::spawn(move || serve(&server, &expected, |request| respond(&app, request)));
    Ok(Some(Status { port: PORT, key }))
}

/// The port may take a moment to free up after a restart of the API.
fn bind() -> Result<Arc<Server>, String> {
    for attempt in 0..10 {
        match Server::http(("127.0.0.1", PORT)) {
            Ok(server) => return Ok(Arc::new(server)),
            Err(_) if attempt < 9 => std::thread::sleep(Duration::from_millis(50)),
            Err(_) => break,
        }
    }
    Err(format!("Port {PORT} is in use by another program"))
}

struct Reply(u16, serde_json::Value);

fn serve(server: &Server, key: &str, handle: impl Fn(&Request) -> Reply) {
    for request in server.incoming_requests() {
        let Reply(status, body) = match refuse(&request, key) {
            Some(reply) => reply,
            None => handle(&request),
        };
        let json = Header::from_bytes("Content-Type", "application/json").expect("static header");
        let private = Header::from_bytes("Cache-Control", "no-store").expect("static header");
        let _ = request.respond(Response::from_string(body.to_string()).with_status_code(status).with_header(json).with_header(private));
    }
}

fn header<'a>(request: &'a Request, name: &'static str) -> Option<&'a str> {
    request.headers().iter().find(|h| h.field.equiv(name)).map(|h| h.value.as_str())
}

fn refuse(request: &Request, key: &str) -> Option<Reply> {
    let port = request.header_port();
    let host = header(request, "Host").unwrap_or("");
    if header(request, "Origin").is_some() || (host != format!("127.0.0.1:{port}") && host != format!("localhost:{port}")) {
        return Some(Reply(403, serde_json::json!({ "error": "Web pages can't use this" })));
    }
    let given = header(request, "Authorization").and_then(|value| value.strip_prefix("Bearer ")).unwrap_or("");
    (!same(given.as_bytes(), key.as_bytes())).then(|| Reply(401, serde_json::json!({ "error": "Missing or wrong key" })))
}

/// Compares in the same time wherever the first difference is.
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |difference, (x, y)| difference | (x ^ y)) == 0
}

/// `GET /v1/player`, or `POST /v1/<action>` with `?value=` for seek and volume.
fn respond(app: &AppHandle, request: &Request) -> Reply {
    let (path, query) = request.url().split_once('?').unwrap_or((request.url(), ""));
    let Some(name) = path.strip_prefix("/v1/") else { return Reply(404, serde_json::json!({ "error": "Not found" })) };
    match request.method() {
        Method::Get if name == "player" => Reply(200, serde_json::json!(app.state::<Remote>().player())),
        Method::Post => {
            let value = url::form_urlencoded::parse(query.as_bytes()).find(|(key, _)| key == "value").and_then(|(_, value)| value.parse().ok());
            match remote::action(name, value) {
                Some(action) => {
                    remote::send(app, action);
                    Reply(200, serde_json::json!({ "ok": true }))
                }
                None => Reply(400, serde_json::json!({ "error": "Unknown action or value" })),
            }
        }
        _ => Reply(404, serde_json::json!({ "error": "Not found" })),
    }
}

trait LocalPort {
    fn header_port(&self) -> u16;
}
impl LocalPort for Request {
    /// The port the API runs on; tests use a free one, given in `X-Test-Port`.
    fn header_port(&self) -> u16 {
        #[cfg(test)]
        if let Some(port) = header(self, "X-Test-Port").and_then(|p| p.parse().ok()) {
            return port;
        }
        PORT
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn needs_the_key_and_refuses_web_pages() {
        let server = Arc::new(Server::http("127.0.0.1:0").unwrap());
        let port = server.server_addr().to_ip().unwrap().port();
        let running = server.clone();
        let thread = std::thread::spawn(move || serve(&running, "secret", |_| Reply(200, serde_json::json!({ "ok": true }))));
        let status = |headers: &[(&str, &str)]| {
            let mut request = ureq::get(&format!("http://127.0.0.1:{port}/v1/player")).set("X-Test-Port", &port.to_string());
            for (name, value) in headers {
                request = request.set(name, value);
            }
            match request.call() {
                Ok(response) => response.status(),
                Err(ureq::Error::Status(code, _)) => code,
                Err(error) => panic!("{error}"),
            }
        };
        assert_eq!(status(&[("Authorization", "Bearer secret")]), 200);
        assert_eq!(status(&[]), 401);
        assert_eq!(status(&[("Authorization", "Bearer secres")]), 401);
        assert_eq!(status(&[("Authorization", "Bearer secret"), ("Origin", "https://evil.example")]), 403);
        assert_eq!(status(&[("Authorization", "Bearer secret"), ("Host", "evil.example")]), 403);
        server.unblock();
        thread.join().unwrap();
    }
}
