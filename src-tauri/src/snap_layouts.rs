//! Windows 11 Snap Layouts for Malice's own title bar. Windows only offers the layouts
//! flyout over a real maximize button, and Malice draws its own, so hovering it asks
//! Windows for the flyout the way the keyboard does (Win+Z).

#[cfg(windows)]
pub fn show(window: &tauri::WebviewWindow) -> Result<(), String> {
    use std::mem::size_of;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_LWIN, VK_Z,
    };
    // Only for the window in front: Win+Z works on whichever window has focus.
    if !window.is_focused().unwrap_or(false) { return Ok(()); }
    let key = |vk: u16, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } },
    };
    let inputs = [key(VK_LWIN, false), key(VK_Z, false), key(VK_Z, true), key(VK_LWIN, true)];
    // SAFETY: a valid array of INPUT structs and its exact length and element size.
    let sent = unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() { Ok(()) } else { Err("Snap layouts unavailable".into()) }
}

#[cfg(not(windows))]
pub fn show(_window: &tauri::WebviewWindow) -> Result<(), String> { Ok(()) }
