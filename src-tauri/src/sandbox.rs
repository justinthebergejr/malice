//! Limits on what a yt-dlp process may touch.
//!
//! yt-dlp is a third-party program that parses untrusted web pages, and it updates itself
//! from the network, so it gets no more than it needs. On macOS it runs under the system
//! sandbox: the listener's home folder, other disks and the keychain are closed to it, and
//! it can write only to the app's own cache and the temporary folder. It keeps ordinary
//! outgoing network access (it may need a proxy on any port) but can't accept connections.
//!
//! Windows and Linux: not limited yet; the rules in `sidecar.rs` still apply there.

use std::path::Path;
use std::process::Command;

/// A command for `bin` that may write to `writable` (and the temporary folder) only.
pub fn command(bin: &Path, writable: Option<&Path>) -> Command {
    imp::command(bin, writable)
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use super::*;
    pub fn command(bin: &Path, _writable: Option<&Path>) -> Command {
        Command::new(bin)
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use super::*;
    use std::path::PathBuf;

    const SANDBOX: &str = "/usr/bin/sandbox-exec";
    /// Later rules win. Paths come in as parameters, never pasted into the profile.
    const PROFILE: &str = r#"(version 1)
(allow default)
(deny file-write*)
(deny file-read* (subpath (param "HOME")) (subpath "/Volumes") (subpath "/Library/Keychains"))
(allow file-read-metadata (subpath (param "HOME")))
(allow file-read* (literal (param "BIN")))
(allow file-read* file-write* (subpath (param "WRITABLE")) (subpath (param "TMP")))
(allow file-write* (subpath "/dev"))
(deny network-inbound)
(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc") (global-name "com.apple.pasteboard.1"))
(deny appleevent-send)
"#;

    fn real(path: PathBuf) -> PathBuf {
        path.canonicalize().unwrap_or(path)
    }

    pub fn command(bin: &Path, writable: Option<&Path>) -> Command {
        let Some(home) = std::env::var_os("HOME").filter(|_| Path::new(SANDBOX).is_file()) else {
            eprintln!("[sandbox] unavailable; running {} without it", bin.display());
            return Command::new(bin);
        };
        let tmp = real(std::env::temp_dir());
        if let Some(dir) = writable {
            // It must exist to be resolved: the sandbox compares real paths.
            let _ = std::fs::create_dir_all(dir);
        }
        let writable = writable.map_or_else(|| tmp.clone(), |dir| real(dir.to_path_buf()));
        let bin = real(bin.to_path_buf());
        let mut command = Command::new(SANDBOX);
        // Programs yt-dlp starts (its JavaScript runtime) fail from a folder they can't read,
        // such as a development checkout in the home folder.
        command.current_dir(&writable);
        for (name, path) in [("HOME", real(home.into())), ("BIN", bin.clone()), ("WRITABLE", writable), ("TMP", tmp)] {
            let mut parameter = std::ffi::OsString::from(format!("{name}="));
            parameter.push(path);
            command.arg("-D").arg(parameter);
        }
        command.args(["-p", PROFILE]).arg(bin);
        command
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn ok(program: &str, args: &[&std::ffi::OsStr], writable: &Path) -> bool {
            command(Path::new(program), Some(writable)).args(args).output().unwrap().status.success()
        }

        #[test]
        fn home_is_closed_and_only_the_cache_is_writable() {
            let home = PathBuf::from(std::env::var_os("HOME").unwrap());
            let cache = std::env::temp_dir().join(format!("malice-sandbox-{}", std::process::id()));
            std::fs::create_dir_all(&cache).unwrap();
            assert!(!ok("/bin/ls", &[home.as_os_str()], &cache), "home must not be listed");
            let outside = home.join(format!(".malice-sandbox-test-{}", std::process::id()));
            assert!(!ok("/usr/bin/touch", &[outside.as_os_str()], &cache), "home must not be written");
            assert!(!outside.exists());
            let inside = cache.join("ok");
            assert!(ok("/usr/bin/touch", &[inside.as_os_str()], &cache));
            assert!(ok("/bin/cat", &[inside.as_os_str()], &cache));
            assert!(ok("/bin/ls", &[std::ffi::OsStr::new(".")], &cache), "it starts somewhere it can read");
            std::fs::remove_dir_all(&cache).ok();
        }
    }
}
