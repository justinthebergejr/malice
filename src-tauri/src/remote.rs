//! What the control API and plugins share: the player's current state, and the short list of
//! things they may ask the player to do.

use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::Instant;
use tauri::{AppHandle, Emitter, State};

pub const EVENT: &str = "remote://action";

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Player {
    pub playing: bool,
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub position_sec: f64,
    pub duration_sec: f64,
    pub volume: f64,
}

#[derive(Default)]
pub struct Remote(Mutex<Option<(Player, Instant)>>);

impl Remote {
    /// The last state sent, with the position moved on to now.
    pub fn player(&self) -> Player {
        let Some((mut player, at)) = self.0.lock().ok().and_then(|state| state.clone()) else { return Player::default() };
        if player.playing {
            player.position_sec += at.elapsed().as_secs_f64();
            if player.duration_sec > 0.0 {
                player.position_sec = player.position_sec.min(player.duration_sec);
            }
        }
        player
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Action {
    pub action: &'static str,
    pub value: Option<f64>,
}

/// Every action, with the range its value must be in.
const ACTIONS: [(&str, Option<(f64, f64)>); 7] = [
    ("play", None), ("pause", None), ("play-pause", None), ("next", None), ("previous", None),
    ("seek", Some((0.0, 86_400.0))), ("volume", Some((0.0, 1.0))),
];

pub fn action(name: &str, value: Option<f64>) -> Option<Action> {
    let (action, range) = ACTIONS.iter().find(|(known, _)| *known == name)?;
    match (range, value) {
        (None, _) => Some(Action { action, value: None }),
        (Some((low, high)), Some(value)) if value.is_finite() && (*low..=*high).contains(&value) => Some(Action { action, value: Some(value) }),
        _ => None,
    }
}

pub fn send(app: &AppHandle, action: Action) {
    let _ = app.emit_to("main", EVENT, action);
}

/// The main window reports each change here.
#[tauri::command]
pub fn remote_state(remote: State<'_, Remote>, plugins: State<'_, crate::plugins::Plugins>, player: Player) -> Result<(), String> {
    *remote.0.lock().map_err(|_| "Player state unavailable")? = Some((player.clone(), Instant::now()));
    plugins.broadcast(&player);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_actions_with_values_in_range() {
        assert_eq!(action("next", Some(4.0)), Some(Action { action: "next", value: None }));
        assert_eq!(action("volume", Some(0.5)).unwrap().value, Some(0.5));
        for (name, value) in [("volume", None), ("volume", Some(1.5)), ("seek", Some(f64::NAN)), ("seek", Some(-1.0)), ("quit", None)] {
            assert!(action(name, value).is_none(), "{name} {value:?}");
        }
    }
}
