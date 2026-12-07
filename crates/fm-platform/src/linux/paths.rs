//! App folders on Linux, after the XDG Base Directory specification.
//!
//! | Folder  | Path |
//! |---------|------|
//! | config  | `$XDG_CONFIG_HOME/fontfu` (default `~/.config`) |
//! | data    | `$XDG_DATA_HOME/fontfu` (default `~/.local/share`) |
//! | cache   | `$XDG_CACHE_HOME/fontfu` (default `~/.cache`) |
//! | logs    | `$XDG_STATE_HOME/fontfu/logs` (default `~/.local/state`) |
//! | library | `~/Fonts` (not `~/.local/share/fonts`, which fontconfig activates) |
//!
//! Relative `XDG_*` values are ignored, as the specification requires.
//!
//! Inside a Flatpak the `XDG_*` variables name the app's own folders under
//! `~/.var/app/<id>/`, which is right for the four folders above. The fonts
//! folder fontconfig reads and the trash are the host's: [`host_data_home`]
//! (ADR 0034).
//!
//! The IPC socket (ADR 0016) is `$XDG_RUNTIME_DIR/fontfu/fm.sock`, or
//! `fm.sock` in the data folder when `XDG_RUNTIME_DIR` is unset or relative.

use std::path::PathBuf;

use crate::ipc::{IpcName, SOCKET_FILE};
use crate::paths::{AppPaths, Env, LIBRARY_DIR, PathError, XDG_DIR};

pub(crate) fn resolve(env: &Env<'_>) -> Result<AppPaths, PathError> {
    let home = env.required_dir("HOME")?;
    let xdg = |var: &str, default: &[&str]| -> PathBuf {
        env.dir(var)
            .unwrap_or_else(|| default.iter().fold(home.clone(), |p, part| p.join(part)))
            .join(XDG_DIR)
    };
    Ok(AppPaths {
        config: xdg("XDG_CONFIG_HOME", &[".config"]),
        data: xdg("XDG_DATA_HOME", &[".local", "share"]),
        cache: xdg("XDG_CACHE_HOME", &[".cache"]),
        logs: xdg("XDG_STATE_HOME", &[".local", "state"]).join("logs"),
        library: home.join(LIBRARY_DIR),
    })
}

/// The folders fontconfig reads by default: `/usr/share/fonts`,
/// `/usr/local/share/fonts`, `$XDG_DATA_HOME/fonts` (`~/.local/share/fonts`)
/// and the old `~/.fonts`.
pub(crate) fn font_folders(env: &Env<'_>) -> Vec<PathBuf> {
    let mut folders: Vec<PathBuf> = ["/usr/share/fonts", "/usr/local/share/fonts"]
        .into_iter()
        .map(PathBuf::from)
        .collect();
    folders.extend(host_data_home(env).map(|d| d.join("fonts")));
    folders.extend(env.dir("HOME").map(|h| h.join(".fonts")));
    folders
}

/// The user's data folder as the host's desktop sees it: `$XDG_DATA_HOME`
/// (default `~/.local/share`). Inside a Flatpak `XDG_DATA_HOME` is the app's
/// own `~/.var/app/<id>/data`, which no other program reads, so there it is
/// `$HOST_XDG_DATA_HOME` (Flatpak sets it when the host has the variable) or
/// `~/.local/share` (ADR 0034). The Flatpak is known by `FLATPAK_ID`, which
/// `flatpak run` always sets. `None` when no variable gives an absolute path.
pub(crate) fn host_data_home(env: &Env<'_>) -> Option<PathBuf> {
    let var = if super::in_flatpak(env.0, false) {
        "HOST_XDG_DATA_HOME"
    } else {
        "XDG_DATA_HOME"
    };
    env.dir(var)
        .or_else(|| env.dir("HOME").map(|h| h.join(".local").join("share")))
}

pub(crate) fn ipc_name(env: &Env<'_>, paths: &AppPaths) -> IpcName {
    let dir = env
        .dir("XDG_RUNTIME_DIR")
        .map_or_else(|| paths.data.clone(), |run| run.join(XDG_DIR));
    IpcName::Socket(dir.join(SOCKET_FILE))
}

#[cfg(test)]
mod tests {
    use crate::paths::test_env as env;
    use crate::{AppPaths, Os};
    use std::path::PathBuf;

    #[test]
    fn defaults_follow_the_xdg_spec() {
        let p = AppPaths::resolve(Os::Linux, env(&[("HOME", "/home/ada")])).expect("resolves");
        let home = PathBuf::from("/home/ada");
        let state = home.join(".local").join("state").join("fontfu");
        assert_eq!(p.config, home.join(".config").join("fontfu"));
        assert_eq!(p.data, home.join(".local").join("share").join("fontfu"));
        assert_eq!(p.cache, home.join(".cache").join("fontfu"));
        assert_eq!(p.logs, state.join("logs"));
        assert_eq!(p.library, home.join("Fonts"));
    }

    #[test]
    fn honours_absolute_xdg_variables_and_ignores_relative_ones() {
        let p = AppPaths::resolve(
            Os::Linux,
            env(&[
                ("HOME", "/home/ada"),
                ("XDG_CONFIG_HOME", "/cfg"),
                ("XDG_DATA_HOME", "/data"),
                ("XDG_CACHE_HOME", "relative/cache"),
                ("XDG_STATE_HOME", ""),
            ]),
        )
        .expect("resolves");
        let home = PathBuf::from("/home/ada");
        let state = home.join(".local").join("state").join("fontfu");
        assert_eq!(p.config, PathBuf::from("/cfg").join("fontfu"));
        assert_eq!(p.data, PathBuf::from("/data").join("fontfu"));
        assert_eq!(p.cache, home.join(".cache").join("fontfu"));
        assert_eq!(p.logs, state.join("logs"));
    }

    #[test]
    fn never_points_at_the_fontconfig_user_folders() {
        let p = AppPaths::resolve(Os::Linux, env(&[("HOME", "/home/ada")])).expect("resolves");
        let home = PathBuf::from("/home/ada");
        assert_ne!(p.library, home.join(".local").join("share").join("fonts"));
        assert_ne!(p.library, home.join(".fonts"));
    }

    #[test]
    fn inside_a_flatpak_the_data_home_is_the_hosts() {
        use super::host_data_home;
        use crate::paths::Env;
        let at = |vars: &[(&str, &str)]| {
            let get = env(vars);
            host_data_home(&Env(&get))
        };
        let sandbox = "/home/ada/.var/app/app.fontfu.desktop/data";
        // Outside a Flatpak: the XDG rule.
        assert_eq!(
            at(&[("HOME", "/home/ada"), ("XDG_DATA_HOME", "/data")]),
            Some(PathBuf::from("/data"))
        );
        assert_eq!(
            at(&[("HOME", "/home/ada")]),
            Some(PathBuf::from("/home/ada").join(".local").join("share"))
        );
        // Inside: never the sandbox's own data folder.
        let inside = [
            ("HOME", "/home/ada"),
            ("XDG_DATA_HOME", sandbox),
            ("FLATPAK_ID", "app.fontfu.desktop"),
        ];
        assert_eq!(
            at(&inside),
            Some(PathBuf::from("/home/ada").join(".local").join("share"))
        );
        let mut moved = inside.to_vec();
        moved.push(("HOST_XDG_DATA_HOME", "/host/data"));
        assert_eq!(at(&moved), Some(PathBuf::from("/host/data")));
        moved.pop();
        moved.push(("HOST_XDG_DATA_HOME", "relative"));
        assert_eq!(
            at(&moved),
            Some(PathBuf::from("/home/ada").join(".local").join("share"))
        );
        assert_eq!(at(&[]), None);
        // The folder fontconfig reads for the user follows it.
        let folders = crate::paths::system_font_folders_for(Os::Linux, env(&inside));
        assert!(
            folders.contains(&PathBuf::from("/home/ada/.local/share/fonts")),
            "{folders:?}"
        );
        assert!(
            !folders.iter().any(|f| f.starts_with(sandbox)),
            "{folders:?}"
        );
    }

    #[test]
    fn the_ipc_socket_is_in_the_runtime_folder_or_the_data_folder() {
        let paths = AppPaths::resolve(Os::Linux, env(&[("HOME", "/home/ada")])).expect("resolves");
        let run = paths.ipc_name_for(
            Os::Linux,
            env(&[("HOME", "/home/ada"), ("XDG_RUNTIME_DIR", "/run/user/1000")]),
        );
        assert_eq!(
            run,
            crate::IpcName::Socket(
                PathBuf::from("/run/user/1000")
                    .join("fontfu")
                    .join("fm.sock")
            )
        );
        for vars in [&[("HOME", "/home/ada")][..], &[("XDG_RUNTIME_DIR", "run")]] {
            assert_eq!(
                paths.ipc_name_for(Os::Linux, env(vars)),
                crate::IpcName::Socket(paths.data.join("fm.sock")),
                "{vars:?}"
            );
        }
    }
}
