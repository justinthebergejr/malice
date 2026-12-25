//! The system's sound output devices.
//!
//! macOS: listed and chosen through Core Audio, which changes the system output (the web
//! view has no device choice of its own). Windows: WebView2 can send Malice's sound to a
//! device by itself, so the frontend does it and nothing here is needed.

use serde::Serialize;

#[derive(Serialize, Debug, PartialEq)]
pub struct Device {
    id: String,
    name: String,
}

#[derive(Serialize, Debug)]
pub struct Outputs {
    devices: Vec<Device>,
    current: Option<String>,
}

#[tauri::command]
pub fn output_devices() -> Result<Outputs, String> {
    imp::list()
}

#[tauri::command]
pub fn output_select(id: String) -> Result<(), String> {
    imp::select(&id)
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use super::Outputs;
    pub fn list() -> Result<Outputs, String> {
        Err("Not supported here".into())
    }
    pub fn select(_id: &str) -> Result<(), String> {
        Err("Not supported here".into())
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use super::{Device, Outputs};
    use std::ffi::{c_char, c_void, CStr};

    #[repr(C)]
    struct Address {
        selector: u32,
        scope: u32,
        element: u32,
    }
    type CfString = *const c_void;

    #[link(name = "CoreAudio", kind = "framework")]
    unsafe extern "C" {
        fn AudioObjectGetPropertyDataSize(object: u32, address: *const Address, qualifier_size: u32, qualifier: *const c_void, size: *mut u32) -> i32;
        fn AudioObjectGetPropertyData(object: u32, address: *const Address, qualifier_size: u32, qualifier: *const c_void, size: *mut u32, data: *mut c_void) -> i32;
        fn AudioObjectSetPropertyData(object: u32, address: *const Address, qualifier_size: u32, qualifier: *const c_void, size: u32, data: *const c_void) -> i32;
    }
    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFStringGetCString(string: CfString, buffer: *mut c_char, size: isize, encoding: u32) -> u8;
        fn CFRelease(object: *const c_void);
    }

    const SYSTEM: u32 = 1;
    const GLOBAL: u32 = u32::from_be_bytes(*b"glob");
    const OUTPUT: u32 = u32::from_be_bytes(*b"outp");
    const DEVICES: u32 = u32::from_be_bytes(*b"dev#");
    const DEFAULT_OUTPUT: u32 = u32::from_be_bytes(*b"dOut");
    const STREAMS: u32 = u32::from_be_bytes(*b"stm#");
    const NAME: u32 = u32::from_be_bytes(*b"lnam");
    const UID: u32 = u32::from_be_bytes(*b"uid ");
    const UTF8: u32 = 0x0800_0100;

    fn address(selector: u32, scope: u32) -> Address {
        Address { selector, scope, element: 0 }
    }

    fn size_of(object: u32, address: &Address) -> Option<u32> {
        let mut size = 0;
        // SAFETY: both pointers are valid for the call; no qualifier is passed.
        let status = unsafe { AudioObjectGetPropertyDataSize(object, address, 0, std::ptr::null(), &mut size) };
        (status == 0).then_some(size)
    }

    fn text(object: u32, selector: u32) -> Option<String> {
        let mut string: CfString = std::ptr::null();
        let mut size = std::mem::size_of::<CfString>() as u32;
        // SAFETY: these selectors return one retained CFString, which fits `string`.
        let status = unsafe {
            AudioObjectGetPropertyData(object, &address(selector, GLOBAL), 0, std::ptr::null(), &mut size, (&mut string as *mut CfString).cast())
        };
        if status != 0 || string.is_null() {
            return None;
        }
        let mut buffer = [0 as c_char; 512];
        // SAFETY: `string` is a live CFString we own; the buffer length is passed exactly and
        // the result is null-terminated when the call succeeds.
        unsafe {
            let copied = CFStringGetCString(string, buffer.as_mut_ptr(), buffer.len() as isize, UTF8);
            CFRelease(string);
            (copied != 0).then(|| CStr::from_ptr(buffer.as_ptr()).to_string_lossy().into_owned())
        }
    }

    fn outputs() -> Result<Vec<(u32, Device)>, String> {
        let devices = address(DEVICES, GLOBAL);
        let mut size = size_of(SYSTEM, &devices).ok_or("Sound devices unavailable")?;
        let mut ids = vec![0u32; size as usize / 4];
        // SAFETY: `ids` holds `size` bytes, and `size` is updated to what was written.
        let status = unsafe { AudioObjectGetPropertyData(SYSTEM, &devices, 0, std::ptr::null(), &mut size, ids.as_mut_ptr().cast()) };
        if status != 0 {
            return Err("Sound devices unavailable".into());
        }
        ids.truncate(size as usize / 4);
        Ok(ids
            .into_iter()
            .filter(|id| size_of(*id, &address(STREAMS, OUTPUT)).is_some_and(|size| size > 0))
            .filter_map(|id| Some((id, Device { id: text(id, UID)?, name: text(id, NAME)? })))
            .collect())
    }

    pub fn list() -> Result<Outputs, String> {
        let mut current = 0u32;
        let mut size = 4;
        // SAFETY: the default output is one 32-bit device number.
        let status = unsafe {
            AudioObjectGetPropertyData(SYSTEM, &address(DEFAULT_OUTPUT, GLOBAL), 0, std::ptr::null(), &mut size, (&mut current as *mut u32).cast())
        };
        let outputs = outputs()?;
        let current = outputs.iter().find(|(id, _)| status == 0 && *id == current).map(|(_, device)| device.id.clone());
        Ok(Outputs { devices: outputs.into_iter().map(|(_, device)| device).collect(), current })
    }

    pub fn select(id: &str) -> Result<(), String> {
        let (number, _) = outputs()?.into_iter().find(|(_, device)| device.id == id).ok_or("That device is not connected")?;
        // SAFETY: the property takes one 32-bit device number, passed with its exact size.
        let status = unsafe {
            AudioObjectSetPropertyData(SYSTEM, &address(DEFAULT_OUTPUT, GLOBAL), 0, std::ptr::null(), 4, (&number as *const u32).cast())
        };
        if status == 0 { Ok(()) } else { Err("Could not switch to that device".into()) }
    }

    #[cfg(test)]
    mod tests {
        #[test]
        fn lists_named_devices_and_refuses_unknown_ones() {
            // Machines without sound hardware (CI) list nothing; that is fine too.
            if let Ok(found) = super::list() {
                assert!(found.devices.iter().all(|device| !device.id.is_empty() && !device.name.is_empty()));
                assert!(found.current.is_none_or(|id| found.devices.iter().any(|device| device.id == id)));
            }
            assert!(super::select("no-such-device").is_err());
        }
    }
}
