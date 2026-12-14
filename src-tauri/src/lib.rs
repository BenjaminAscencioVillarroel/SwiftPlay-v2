mod core;
mod media;
mod platforms;
mod social;
mod webviews;
mod youtube;

use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use tauri::image::Image;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};

const APP_USER_MODEL_ID: &str = "SwiftPlay.V2.Desktop";

struct TrayState(TrayIcon);

fn app_data_dir() -> Option<PathBuf> {
    std::env::var("LOCALAPPDATA")
        .ok()
        .map(|p| PathBuf::from(p).join("SwiftPlay-v2"))
}

pub fn is_test_instance() -> bool {
    static IS_TEST: OnceLock<bool> = OnceLock::new();
    *IS_TEST.get_or_init(|| std::env::args().any(|a| a == "--wp-test"))
}

pub fn active_profile_dir() -> Option<PathBuf> {
    let base = app_data_dir()?;
    if is_test_instance() {
        Some(base.join("wp_test"))
    } else {
        Some(base)
    }
}

fn port_file_path() -> Option<PathBuf> {
    app_data_dir().map(|d| d.join("instance.port"))
}

fn try_focus_existing_instance() -> bool {
    let Some(pf) = port_file_path() else {
        return false;
    };
    let Ok(raw) = fs::read_to_string(&pf) else {
        return false;
    };
    let Ok(port) = raw.trim().parse::<u16>() else {
        return false;
    };
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    #[cfg(target_os = "windows")]
    win32::allow_foreground();
    if let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(250)) {
        let _ = stream.set_read_timeout(Some(Duration::from_millis(450)));
        let _ = stream.write_all(b"SHOW\n");
        let _ = stream.flush();
        let mut ack = [0u8; 8];
        if let Ok(n) = stream.read(&mut ack) {
            if n > 0 && ack[..n].starts_with(b"OK") {
                return true;
            }
        }
    }
    let _ = fs::remove_file(pf);
    false
}

fn start_instance_listener(app: AppHandle) {
    let Some(dir) = app_data_dir() else {
        return;
    };
    let _ = fs::create_dir_all(&dir);
    let Ok(listener) = TcpListener::bind("127.0.0.1:0") else {
        return;
    };
    if let Ok(addr) = listener.local_addr() {
        let _ = fs::write(dir.join("instance.port"), addr.port().to_string());
    }
    thread::spawn(move || {
        for conn in listener.incoming().flatten() {
            let mut s = conn;
            let mut buf = [0u8; 32];
            let _ = s.read(&mut buf);
            if let Some(win) = app.get_webview_window("main") {
                #[cfg(target_os = "windows")]
                let alive = win.hwnd().map(|h| win32::is_alive(h.0 as isize)).unwrap_or(false);
                #[cfg(not(target_os = "windows"))]
                let alive = true;

                if alive {
                    let _ = s.write_all(b"OK\n");
                    let _ = s.flush();
                    let h = app.clone();
                    let app_for_ui = app.clone();
                    let _ = h.run_on_main_thread(move || {
                        if let Some(w) = app_for_ui.get_webview_window("main") {
                            let _ = w.unminimize();
                            let _ = w.show();
                            #[cfg(target_os = "windows")]
                            if let Ok(hwnd) = w.hwnd() {
                                let _ = win32::bring_to_front(hwnd.0 as isize);
                            }
                            let _ = w.set_focus();
                        }
                    });
                } else {
                    if let Some(pf) = port_file_path() {
                        let _ = fs::remove_file(pf);
                    }
                    std::process::exit(0);
                }
            }
        }
    });
}

#[cfg(target_os = "windows")]
mod win32 {
    use std::ffi::c_void;

    #[link(name = "shell32")]
    extern "system" {
        fn SetCurrentProcessExplicitAppUserModelID(app_id: *const u16) -> i32;
        fn SHChangeNotify(event_id: i32, flags: u32, item1: *const c_void, item2: *const c_void);
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: isize,
            attr: u32,
            pv_attr: *const c_void,
            cb_attr: u32,
        ) -> i32;
    }

    #[link(name = "user32")]
    extern "system" {
        fn AllowSetForegroundWindow(dw_process_id: u32) -> i32;
        fn ShowWindow(hwnd: isize, n_cmd_show: i32) -> i32;
        fn SetForegroundWindow(hwnd: isize) -> i32;
        fn BringWindowToTop(hwnd: isize) -> i32;
        fn IsWindow(hwnd: isize) -> i32;
        fn IsWindowVisible(hwnd: isize) -> i32;
    }

    pub fn allow_foreground() {
        unsafe {
            let _ = AllowSetForegroundWindow(0xFFFF_FFFF);
        }
    }

    pub fn is_alive(hwnd: isize) -> bool {
        unsafe { IsWindow(hwnd) != 0 && IsWindowVisible(hwnd) != 0 }
    }

    pub fn bring_to_front(hwnd: isize) -> bool {
        unsafe {
            if IsWindow(hwnd) == 0 {
                return false;
            }
            let _ = ShowWindow(hwnd, 9); // SW_RESTORE
            let _ = BringWindowToTop(hwnd);
            SetForegroundWindow(hwnd) != 0
        }
    }

    pub fn set_app_user_model_id(app_id: &str) {
        let mut wide: Vec<u16> = app_id.encode_utf16().collect();
        wide.push(0);
        unsafe {
            let _ = SetCurrentProcessExplicitAppUserModelID(wide.as_ptr());
        }
    }

    pub fn set_titlebar_dark(hwnd: isize, dark: bool) {
        let val: i32 = if dark { 1 } else { 0 };
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd,
                20,
                (&val as *const i32).cast::<c_void>(),
                std::mem::size_of::<i32>() as u32,
            );
        }
    }

    pub fn notify_shell_icons() {
        unsafe {
            SHChangeNotify(0x0800_0000, 0x0000, std::ptr::null(), std::ptr::null());
        }
    }
}

static LAST_ICON_SIG: OnceLock<Mutex<String>> = OnceLock::new();

#[cfg(target_os = "windows")]
fn update_windows_shortcut_icons(desktop_ico: &PathBuf, taskbar_ico: &PathBuf) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let exe_s = std::env::current_exe()
        .map(|p| p.to_string_lossy().replace('\'', "''"))
        .unwrap_or_default();
    let d_ico = desktop_ico.to_string_lossy().replace('\'', "''");
    let t_ico = taskbar_ico.to_string_lossy().replace('\'', "''");
    let aumid = APP_USER_MODEL_ID;
    let script = format!(
        "$ws = New-Object -ComObject WScript.Shell; \
        $exe = '{exe_s}'; \
        $dIco = '{d_ico},0'; \
        $tIco = '{t_ico},0'; \
        $desk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'SwiftPlay v2.lnk'; \
        $start = Join-Path ([Environment]::GetFolderPath('Programs')) 'SwiftPlay v2.lnk'; \
        $pinDir = Join-Path $env:APPDATA 'Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar'; \
        $targets = @(); \
        if (Test-Path -LiteralPath $desk) {{ \
            $s = $ws.CreateShortcut($desk); \
            if ($exe) {{ $s.TargetPath = $exe; $s.WorkingDirectory = (Split-Path $exe -Parent) }}; \
            $s.IconLocation = $dIco; $s.Save(); \
            $targets += $desk; \
        }}; \
        $s2 = $ws.CreateShortcut($start); \
        if ($exe) {{ $s2.TargetPath = $exe; $s2.WorkingDirectory = (Split-Path $exe -Parent) }}; \
        $s2.IconLocation = $tIco; $s2.Save(); \
        $targets += $start; \
        if (Test-Path -LiteralPath $pinDir) {{ \
            Get-ChildItem -LiteralPath $pinDir -Filter 'SwiftPlay v2*.lnk' -ErrorAction SilentlyContinue | ForEach-Object {{ \
                $ps = $ws.CreateShortcut($_.FullName); \
                if ($exe) {{ $ps.TargetPath = $exe; $ps.WorkingDirectory = (Split-Path $exe -Parent) }}; \
                $ps.IconLocation = $tIco; $ps.Save(); \
                $targets += $_.FullName; \
            }}; \
        }}; \
        $cs = @'\n\
using System;\n\
using System.Runtime.InteropServices;\n\
using System.Runtime.InteropServices.ComTypes;\n\
public static class SpLnkAumid {{\n\
    [StructLayout(LayoutKind.Sequential, Pack=4)]\n\
    struct PROPERTYKEY {{ public Guid fmtid; public uint pid; }}\n\
    [StructLayout(LayoutKind.Explicit, Size=24)]\n\
    struct PROPVARIANT {{ [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr pwszVal; }}\n\
    [ComImport, Guid(\"886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99\"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]\n\
    interface IPropertyStore {{\n\
        [PreserveSig] int GetCount(out uint c);\n\
        [PreserveSig] int GetAt(uint i, out PROPERTYKEY pk);\n\
        [PreserveSig] int GetValue(ref PROPERTYKEY pk, out PROPVARIANT pv);\n\
        [PreserveSig] int SetValue(ref PROPERTYKEY pk, ref PROPVARIANT pv);\n\
        [PreserveSig] int Commit();\n\
    }}\n\
    [ComImport, Guid(\"00021401-0000-0000-C000-000000000046\")]\n\
    class ShellLink {{}}\n\
    [DllImport(\"ole32.dll\")] static extern int PropVariantClear(ref PROPVARIANT pv);\n\
    public static void SetAumid(string path, string aumid) {{\n\
        var lnk = new ShellLink();\n\
        try {{\n\
            var pf = (IPersistFile)lnk;\n\
            pf.Load(path, 2);\n\
            var ps = (IPropertyStore)lnk;\n\
            var pk = new PROPERTYKEY {{ fmtid = new Guid(\"9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3\"), pid = 5 }};\n\
            var pv = new PROPVARIANT {{ vt = 31, pwszVal = Marshal.StringToCoTaskMemUni(aumid) }};\n\
            try {{\n\
                int hr1 = ps.SetValue(ref pk, ref pv);\n\
                if (hr1 < 0) Marshal.ThrowExceptionForHR(hr1);\n\
                int hr2 = ps.Commit();\n\
                if (hr2 < 0) Marshal.ThrowExceptionForHR(hr2);\n\
                pf.Save(path, true);\n\
            }} finally {{ PropVariantClear(ref pv); }}\n\
        }} finally {{ Marshal.ReleaseComObject(lnk); }}\n\
    }}\n\
}}\n\
'@; \
        try {{ Add-Type -TypeDefinition $cs -ErrorAction SilentlyContinue | Out-Null; foreach ($t in $targets) {{ [SpLnkAumid]::SetAumid($t, '{aumid}') }} }} catch {{}}"
    );

    let _ = Command::new("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
}

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((n >> 6) & 63) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(n & 63) as usize] as char } else { '=' });
    }
    out
}

#[cfg(target_os = "windows")]
struct ToastWorkerState {
    child: std::process::Child,
    stdin: std::process::ChildStdin,
    rx: std::sync::mpsc::Receiver<String>,
}

#[cfg(target_os = "windows")]
static TOAST_WORKER: OnceLock<Mutex<Option<ToastWorkerState>>> = OnceLock::new();
static TOAST_TAG_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
static TOAST_TAG_GEN: OnceLock<Mutex<std::collections::HashMap<String, u64>>> = OnceLock::new();

fn toast_tag_gen_map() -> &'static Mutex<std::collections::HashMap<String, u64>> {
    TOAST_TAG_GEN.get_or_init(|| Mutex::new(std::collections::HashMap::new()))
}

fn next_toast_tag_gen(tag: &str) -> u64 {
    if let Ok(mut g) = toast_tag_gen_map().lock() {
        let entry = g.entry(tag.to_string()).or_insert(0);
        *entry += 1;
        return *entry;
    }
    1
}

fn is_latest_toast_tag_gen(tag: &str, gen: u64) -> bool {
    if let Ok(g) = toast_tag_gen_map().lock() {
        return g.get(tag).copied() == Some(gen);
    }
    true
}

pub fn shutdown_toast_worker() {
    #[cfg(target_os = "windows")]
    if let Some(slot) = TOAST_WORKER.get() {
        if let Ok(mut g) = slot.try_lock() {
            if let Some(mut w) = g.take() {
                let _ = w.child.kill();
                let _ = w.child.wait();
            }
        }
    }
}

fn fnv1a_toast_u64(s: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in s.as_bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

fn fnv1a_toast_hex(s: &str) -> String {
    let h = fnv1a_toast_u64(s);
    format!("{h:016x}")
}

pub fn stable_toast_tag(seed: &str) -> String {
    let h = fnv1a_toast_u64(seed) & 0xffff_ffff_ffff;
    format!("dc_{h:012x}")
}

pub fn append_app_log(module: &str, msg: &str) {
    static APP_LOG_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    let lock = APP_LOG_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock();
    let Some(dir) = active_profile_dir() else {
        return;
    };
    let _ = fs::create_dir_all(&dir);
    let log_path = dir.join("swiftplay_debug.log");
    if let Ok(meta) = fs::metadata(&log_path) {
        if meta.len() > 524_288 {
            if let Ok(bytes) = fs::read(&log_path) {
                let start = bytes.len().saturating_sub(131_072);
                let slice = &bytes[start..];
                let trimmed = match slice.iter().position(|&b| b == b'\n') {
                    Some(pos) if pos + 1 < slice.len() => &slice[pos + 1..],
                    _ => slice,
                };
                let _ = fs::write(&log_path, trimmed);
            }
        }
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let secs = now.as_secs();
    let ms = now.subsec_millis();
    let mod_clean: String = module
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(24)
        .collect();
    let mod_tag = if mod_clean.is_empty() {
        "APP".to_string()
    } else {
        mod_clean.to_ascii_uppercase()
    };
    let inst_tag = if is_test_instance() { "TEST" } else { "MAIN" };
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(&log_path) {
        let clean = msg.replace('\r', " ").replace('\n', " ");
        let _ = writeln!(f, "[{secs}.{ms:03}] [{inst_tag}] [{mod_tag}] {clean}");
    }
}

#[tauri::command]
fn app_log(module: String, msg: String) {
    let trimmed: String = msg.chars().take(600).collect();
    append_app_log(&module, &trimmed);
}

#[tauri::command]
fn get_app_build_info() -> serde_json::Value {
    let log_path = active_profile_dir()
        .map(|d| d.join("swiftplay_debug.log").to_string_lossy().to_string())
        .unwrap_or_default();
    serde_json::json!({
        "version": env!("CARGO_PKG_VERSION"),
        "sha": env!("SP_GIT_SHA"),
        "build_tag": env!("SP_BUILD_TAG"),
        "branch": env!("SP_GIT_BRANCH"),
        "is_test_instance": is_test_instance(),
        "log_path": log_path,
    })
}

#[tauri::command]
fn spawn_wp_test_instance() -> Result<String, String> {
    if is_test_instance() {
        return Err("Ya estás ejecutando la instancia de pruebas.".to_string());
    }
    let Some(base_dir) = app_data_dir() else {
        return Err("No se encontró %LOCALAPPDATA%.".to_string());
    };
    let test_dir = base_dir.join("wp_test");
    fs::create_dir_all(&test_dir)
        .map_err(|e| format!("No se pudo crear carpeta wp_test: {e}"))?;
    let test_state_path = test_dir.join("state.json");

    let main_st = core::storage::load_app_state().unwrap_or_default();
    let mut test_st = core::storage::load_state_from_path(&test_state_path).unwrap_or_default();

    test_st.discord_auto_connect = false;
    if test_st.watchparty_relay_url.trim().is_empty() && !main_st.watchparty_relay_url.trim().is_empty() {
        test_st.watchparty_relay_url = main_st.watchparty_relay_url.clone();
    }
    if !test_st.watchparty_username.trim().is_empty() {
        test_st.watchparty_code = test_st.watchparty_username.trim().to_ascii_uppercase();
        if test_st.watchparty_display_name.trim().is_empty() {
            test_st.watchparty_display_name = test_st.watchparty_username.trim().to_string();
        }
    } else {
        if test_st.watchparty_code.trim().len() < 4 || !test_st.watchparty_code.starts_with("TEST-") {
            let raw = core::storage::generate_wp_code();
            let suf = raw.split('-').nth(1).unwrap_or("0001");
            test_st.watchparty_code = format!("TEST-{suf}");
        }
        if test_st.watchparty_secret.trim().len() < 16 {
            test_st.watchparty_secret = core::storage::generate_wp_secret();
        }
        if test_st.watchparty_display_name.trim().is_empty() {
            test_st.watchparty_display_name = "Invitado Test".to_string();
        }
    }
    let main_user = main_st.watchparty_username.trim().to_string();
    let main_code = if !main_user.is_empty() {
        main_user.to_ascii_uppercase()
    } else {
        main_st.watchparty_code.trim().to_ascii_uppercase()
    };
    if main_code.len() >= 3
        && main_code != test_st.watchparty_code
        && !test_st.watchparty_friends.iter().any(|f| f.code.eq_ignore_ascii_case(&main_code))
    {
        let main_name = if !main_user.is_empty() {
            main_user
        } else if !main_st.watchparty_display_name.trim().is_empty() {
            main_st.watchparty_display_name.clone()
        } else {
            "Principal".to_string()
        };
        test_st.watchparty_friends.insert(0, core::storage::WatchPartyFriend {
            code: main_code,
            name: main_name,
        });
    }

    let final_code = test_st.watchparty_code.clone();
    core::storage::save_state_to_path(&test_state_path, test_st)?;

    let exe = std::env::current_exe().map_err(|e| format!("No se pudo ubicar el ejecutable: {e}"))?;
    let mut cmd = Command::new(&exe);
    cmd.arg("--wp-test")
        .env_remove("WEBVIEW2_USER_DATA_FOLDER")
        .env_remove("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS");
    cmd.spawn()
        .map_err(|e| format!("No se pudo abrir la instancia de pruebas: {e}"))?;

    append_app_log("WATCHPARTY", &format!("spawn_test_instance code={final_code}"));
    Ok(final_code)
}

pub fn append_discord_log(msg: &str) {
    append_app_log("DISCORD", msg);
    static LOG_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    let lock = LOG_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock();
    let Some(dir) = app_data_dir() else {
        return;
    };
    let _ = fs::create_dir_all(&dir);
    let log_path = dir.join("discord_notify.log");
    if let Ok(meta) = fs::metadata(&log_path) {
        if meta.len() > 131_072 {
            if let Ok(bytes) = fs::read(&log_path) {
                let start = bytes.len().saturating_sub(32_768);
                let slice = &bytes[start..];
                let trimmed = match slice.iter().position(|&b| b == b'\n') {
                    Some(pos) if pos + 1 < slice.len() => &slice[pos + 1..],
                    _ => slice,
                };
                let _ = fs::write(&log_path, trimmed);
            }
        }
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let secs = now.as_secs();
    let ms = now.subsec_millis();
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(&log_path) {
        let clean = msg.replace('\r', " ").replace('\n', " ");
        let _ = writeln!(f, "[{secs}.{ms:03}] {clean}");
    }
}

async fn resolve_cached_toast_icon(url: &str) -> Option<String> {
    let raw_clean = url.trim();
    if !raw_clean.starts_with("https://") {
        return None;
    }
    let normalized;
    let clean = if raw_clean.contains("cdn.discordapp.com") && raw_clean.contains(".webp") {
        normalized = raw_clean.replace(".webp", ".png");
        normalized.as_str()
    } else {
        raw_clean
    };
    let dir = app_data_dir()?.join("icons").join("toast_avatars");
    if fs::create_dir_all(&dir).is_err() {
        return None;
    }
    let dest = dir.join(format!("{}.png", fnv1a_toast_hex(clean)));
    if dest.exists() {
        return Some(dest.to_string_lossy().to_string());
    }
    let resp = crate::media::hls_proxy::shared_http()
        .get(clean)
        .timeout(Duration::from_secs(2))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let bytes = resp.bytes().await.ok()?;
    if bytes.is_empty() || bytes.len() > 2_000_000 {
        return None;
    }
    if fs::write(&dest, &bytes).is_ok() {
        if let Ok(entries) = fs::read_dir(&dir) {
            let mut files: Vec<_> = entries
                .flatten()
                .filter_map(|e| {
                    let meta = e.metadata().ok()?;
                    let mtime = meta.modified().ok()?;
                    Some((mtime, e.path()))
                })
                .collect();
            if files.len() > 24 {
                files.sort_by_key(|(t, _)| *t);
                for (_, p) in files.iter().take(files.len() - 24) {
                    let _ = fs::remove_file(p);
                }
            }
        }
        return Some(dest.to_string_lossy().to_string());
    }
    None
}

#[cfg(target_os = "windows")]
fn toast_worker_slot() -> &'static Mutex<Option<ToastWorkerState>> {
    TOAST_WORKER.get_or_init(|| Mutex::new(None))
}

#[cfg(target_os = "windows")]
fn send_worker_json(payload: &str, timeout_secs: u64) -> bool {
    use std::io::{BufRead, BufReader, Write};
    use std::os::windows::process::CommandExt;
    use std::process::Stdio;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let Ok(mut guard) = toast_worker_slot().lock() else {
        return false;
    };

    for attempt in 0..2 {
        let needs_spawn = match guard.as_mut() {
            Some(w) => matches!(w.child.try_wait(), Ok(Some(_)) | Err(_)),
            None => true,
        };
        let was_existing = !needs_spawn;

        if needs_spawn {
            guard.take();
            let aumid = APP_USER_MODEL_ID;
            let worker_ps = format!(
                "[Console]::InputEncoding = [System.Text.Encoding]::UTF8\n\
                $null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]\n\
                $null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]\n\
                Add-Type -TypeDefinition 'using System; using System.Threading; public static class SpIdle {{ static Timer _t; public static void Arm(int ms) {{ if (_t == null) _t = new Timer(_ => Environment.Exit(0), null, ms, Timeout.Infinite); else _t.Change(ms, Timeout.Infinite); }} }}'\n\
                $notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{aumid}')\n\
                [SpIdle]::Arm(60000)\n\
                while ($null -ne ($line = [Console]::In.ReadLine())) {{\n\
                    [SpIdle]::Arm(-1)\n\
                    if ($line.Trim().Length -gt 0) {{\n\
                        try {{\n\
                            $req = ConvertFrom-Json $line\n\
                            if ([string]$req.action -eq 'remove') {{\n\
                                $t = [string]$req.tag\n\
                                if ($t) {{ try {{ [Windows.UI.Notifications.ToastNotificationManager]::History.Remove($t, 'sp_dc', '{aumid}') }} catch {{}} }}\n\
                                [Console]::Out.WriteLine('OK')\n\
                            }} else {{\n\
                                $xml = New-Object Windows.Data.Xml.Dom.XmlDocument\n\
                                $ico = [string]$req.icon\n\
                                if ($ico -and (Test-Path -LiteralPath $ico)) {{\n\
                                    $xml.LoadXml('<toast duration=\"short\"><visual><binding template=\"ToastGeneric\"><image placement=\"appLogoOverride\" hint-crop=\"circle\" src=\"\"/><text></text><text></text></binding></visual><audio silent=\"true\"/></toast>')\n\
                                    $xml.GetElementsByTagName('image').Item(0).SetAttribute('src', 'file:///' + ($ico -replace '\\\\', '/'))\n\
                                }} else {{\n\
                                    $xml.LoadXml('<toast duration=\"short\"><visual><binding template=\"ToastGeneric\"><text></text><text></text></binding></visual><audio silent=\"true\"/></toast>')\n\
                                }}\n\
                                $texts = $xml.GetElementsByTagName('text')\n\
                                $texts.Item(0).AppendChild($xml.CreateTextNode([string]$req.title)) | Out-Null\n\
                                $texts.Item(1).AppendChild($xml.CreateTextNode([string]$req.body)) | Out-Null\n\
                                $toast = [Windows.UI.Notifications.ToastNotification]::new($xml)\n\
                                $tag = [string]$req.tag\n\
                                if ($tag) {{ $toast.Tag = $tag; $toast.Group = 'sp_dc' }}\n\
                                $notifier.Show($toast)\n\
                                [Console]::Out.WriteLine('OK')\n\
                            }}\n\
                        }} catch {{\n\
                            [Console]::Out.WriteLine('ERR:' + ($_.Exception.Message -replace '[\\r\\n]+', ' '))\n\
                        }}\n\
                    }}\n\
                    [SpIdle]::Arm(60000)\n\
                }}"
            );
            let utf16le: Vec<u8> = worker_ps.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
            let encoded = base64_encode(&utf16le);
            let Ok(mut child) = Command::new("powershell.exe")
                .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &encoded])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
            else {
                return false;
            };
            let Some(stdin) = child.stdin.take() else {
                let _ = child.kill();
                return false;
            };
            let Some(stdout) = child.stdout.take() else {
                let _ = child.kill();
                return false;
            };
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::spawn(move || {
                let mut reader = BufReader::new(stdout);
                let mut buf = String::new();
                while reader.read_line(&mut buf).ok().filter(|&n| n > 0).is_some() {
                    let s = buf.trim().to_string();
                    buf.clear();
                    if !s.is_empty() && tx.send(s).is_err() {
                        break;
                    }
                }
            });
            *guard = Some(ToastWorkerState { child, stdin, rx });
        }

        let Some(w) = guard.as_mut() else {
            return false;
        };
        if writeln!(w.stdin, "{payload}").is_err() || w.stdin.flush().is_err() {
            if let Some(mut dead) = guard.take() {
                let _ = dead.child.kill();
                let _ = dead.child.wait();
            }
            if was_existing && attempt == 0 {
                continue;
            }
            return false;
        }
        match w.rx.recv_timeout(Duration::from_secs(timeout_secs)) {
            Ok(s) if s == "OK" => return true,
            Ok(s) => {
                append_discord_log(&format!("[TOAST_WORKER] err={s}"));
                return false;
            }
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                if let Some(mut dead) = guard.take() {
                    let _ = dead.child.kill();
                    let _ = dead.child.wait();
                }
                if was_existing && attempt == 0 {
                    continue;
                }
                append_discord_log("[TOAST_WORKER] worker_disconnected");
                return false;
            }
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                append_discord_log("[TOAST_WORKER] timeout");
                if let Some(mut dead) = guard.take() {
                    let _ = dead.child.kill();
                    let _ = dead.child.wait();
                }
                return false;
            }
        }
    }
    false
}

#[cfg(target_os = "windows")]
fn dispatch_toast_worker(title: &str, body: &str, icon_path: Option<&str>, tag: &str) -> bool {
    let clean_t: String = title.replace('\r', " ").replace('\n', " ").chars().take(120).collect();
    let clean_b: String = body.replace('\r', " ").replace('\n', " ").chars().take(200).collect();
    let payload = serde_json::json!({
        "action": "show",
        "title": clean_t,
        "body": clean_b,
        "icon": icon_path.unwrap_or(""),
        "tag": tag,
    })
    .to_string();
    send_worker_json(&payload, 5)
}

#[cfg(target_os = "windows")]
fn remove_toast_worker(tag: &str) {
    let Ok(guard) = toast_worker_slot().try_lock() else {
        let payload = serde_json::json!({ "action": "remove", "tag": tag }).to_string();
        let _ = send_worker_json(&payload, 3);
        return;
    };
    let alive = guard.as_ref().is_some();
    drop(guard);
    if alive {
        let payload = serde_json::json!({ "action": "remove", "tag": tag }).to_string();
        let _ = send_worker_json(&payload, 3);
    }
}

pub fn send_windows_toast_tagged(
    title: &str,
    body: &str,
    icon_url: Option<&str>,
    dismiss_ms: u64,
    replace_tag: Option<&str>,
    on_shown: Option<Box<dyn FnOnce() + Send>>,
) {
    let t = title.trim().to_string();
    let b = body.trim().to_string();
    if t.is_empty() && b.is_empty() {
        return;
    }
    let ico = icon_url.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let fixed_tag = replace_tag
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    tauri::async_runtime::spawn(async move {
        let icon_local = match ico.as_deref() {
            Some(u) => resolve_cached_toast_icon(u).await,
            None => None,
        };
        #[cfg(target_os = "windows")]
        let (shown, tag_used, gen_used) = {
            let tag = match fixed_tag {
                Some(rt) => rt,
                None => {
                    let seq = TOAST_TAG_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    format!("sp{seq}")
                }
            };
            let gen = next_toast_tag_gen(&tag);
            let tag_c = tag.clone();
            let icon_log = icon_local.clone().unwrap_or_else(|| "none".to_string());
            let ok = tokio::task::spawn_blocking(move || {
                dispatch_toast_worker(&t, &b, icon_local.as_deref(), &tag_c)
            })
            .await
            .unwrap_or(false);
            if tag.starts_with("dc_") || !ok {
                append_discord_log(&format!(
                    "[TOAST] tag={} icon={} shown={}",
                    tag,
                    icon_log,
                    ok
                ));
            }
            (ok, tag, gen)
        };
        #[cfg(not(target_os = "windows"))]
        let (shown, tag_used, gen_used) = (false, String::new(), 0u64);
        if shown {
            if let Some(cb) = on_shown {
                cb();
            }
            if dismiss_ms > 500 && !tag_used.is_empty() {
                #[cfg(target_os = "windows")]
                {
                    tokio::time::sleep(Duration::from_millis(dismiss_ms)).await;
                    if is_latest_toast_tag_gen(&tag_used, gen_used) {
                        let _ = tokio::task::spawn_blocking(move || remove_toast_worker(&tag_used)).await;
                    }
                }
            }
        }
    });
}

pub fn send_windows_toast_rich(
    title: &str,
    body: &str,
    icon_url: Option<&str>,
    dismiss_ms: u64,
    on_shown: Option<Box<dyn FnOnce() + Send>>,
) {
    send_windows_toast_tagged(title, body, icon_url, dismiss_ms, None, on_shown);
}

pub fn send_windows_toast(title: &str, body: &str) {
    send_windows_toast_rich(title, body, None, 4000, None);
}

#[tauri::command]
fn send_native_notification(title: String, body: String) {
    send_windows_toast_rich(&title, &body, None, 4500, None);
}

#[tauri::command]
fn ping_v2() -> &'static str {
    "swiftplay-v2-ready"
}

#[tauri::command]
fn win_start_dragging(app: AppHandle) -> Result<(), String> {
    let win = app
        .get_window("main")
        .ok_or_else(|| "Ventana main no encontrada".to_string())?;
    win.start_dragging().map_err(|e| {
        append_app_log("WIN", &format!("start_dragging err={e}"));
        e.to_string()
    })
}

#[tauri::command]
fn win_toggle_maximize(app: AppHandle) -> Result<bool, String> {
    let win = app
        .get_window("main")
        .ok_or_else(|| "Ventana main no encontrada".to_string())?;
    let was_max = win.is_maximized().unwrap_or(false);
    let res = if was_max {
        win.unmaximize()
    } else {
        win.maximize()
    };
    res.map_err(|e| {
        append_app_log("WIN", &format!("toggle_maximize err={e}"));
        e.to_string()
    })?;
    Ok(!was_max)
}

#[tauri::command]
fn win_minimize(app: AppHandle) -> Result<(), String> {
    let win = app
        .get_window("main")
        .ok_or_else(|| "Ventana main no encontrada".to_string())?;
    win.minimize().map_err(|e| {
        append_app_log("WIN", &format!("minimize err={e}"));
        e.to_string()
    })
}

#[tauri::command]
fn get_app_metrics() -> core::sys_metrics::AppMetricsSnapshot {
    core::sys_metrics::collect_metrics()
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let clean = url.trim();
    if !(clean.starts_with("https://") || clean.starts_with("http://")) {
        return Err("URL inválida".into());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", clean])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("No se pudo abrir el enlace: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn sync_brand_icons(
    app: AppHandle,
    rgba: Vec<u8>,
    size: u32,
    ico_desktop: Vec<u8>,
    ico_taskbar: Vec<u8>,
    sig: String,
    is_light: bool,
) -> Result<(), String> {
    if is_test_instance() {
        return Ok(());
    }
    if rgba.len() != (size * size * 4) as usize {
        return Err("invalid icon rgba length".into());
    }

    let app_handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let icon_img = Image::new_owned(rgba, size, size);
        if let Some(win) = app_handle.get_webview_window("main") {
            let _ = win.set_icon(icon_img.clone());
            #[cfg(target_os = "windows")]
            if let Ok(hwnd) = win.hwnd() {
                win32::set_titlebar_dark(hwnd.0 as isize, !is_light);
            }
        }
        if let Some(tray_state) = app_handle.try_state::<TrayState>() {
            let _ = tray_state.0.set_icon(Some(icon_img));
        }
    });

    #[cfg(target_os = "windows")]
    {
        if let Some(base_dir) = app_data_dir() {
            let icons_dir = base_dir.join("icons");
            if fs::create_dir_all(&icons_dir).is_ok() {
                let desk_ico = icons_dir.join("swiftplay_desktop.ico");
                let task_ico = icons_dir.join("swiftplay_taskbar.ico");

                let sig_lock = LAST_ICON_SIG.get_or_init(|| Mutex::new(String::new()));
                let prev_sig = sig_lock.lock().map(|g| g.clone()).unwrap_or_default();
                let icons_missing = !desk_ico.exists() || !task_ico.exists();
                let sig_changed = prev_sig != sig;

                let mut had_legacy = false;
                if let Ok(entries) = fs::read_dir(&icons_dir) {
                    for entry in entries.flatten() {
                        let name = entry.file_name().to_string_lossy().to_string();
                        if name.starts_with("swiftplay_desktop_")
                            || name.starts_with("swiftplay_taskbar_")
                        {
                            had_legacy = true;
                            let _ = fs::remove_file(entry.path());
                        }
                    }
                }

                if icons_missing || sig_changed || had_legacy {
                    if !ico_desktop.is_empty() {
                        let _ = fs::write(&desk_ico, &ico_desktop);
                    }
                    if !ico_taskbar.is_empty() {
                        let _ = fs::write(&task_ico, &ico_taskbar);
                    }
                    if let Ok(mut g) = sig_lock.lock() {
                        *g = sig;
                    }
                    update_windows_shortcut_icons(&desk_ico, &task_ico);
                    win32::notify_shell_icons();
                }
            }
        }
    }

    Ok(())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    shutdown_toast_worker();
    core::hotkeys::shutdown_hotkeys();
    webviews::discord::close_discord(&app);
    webviews::gemini::close_gemini(&app);
    webviews::browser::close_web(&app);
    social::watchparty::shutdown_watchparty();
    if !is_test_instance() {
        if let Some(pf) = port_file_path() {
            let _ = fs::remove_file(pf);
        }
    }
    app.exit(0);
    std::process::exit(0);
}

#[derive(serde::Serialize, Clone)]
struct UpdateReadyInfo {
    ready: bool,
    source: String,
}

#[derive(serde::Serialize, Clone)]
struct UpdateBuildStatus {
    building: bool,
    phase: String,
    origin: String,
    pct: u8,
    ready: bool,
    up_to_date: bool,
    error: String,
}

fn update_build_state() -> &'static Mutex<UpdateBuildStatus> {
    static BUILD_STATE: OnceLock<Mutex<UpdateBuildStatus>> = OnceLock::new();
    BUILD_STATE.get_or_init(|| {
        Mutex::new(UpdateBuildStatus {
            building: false,
            phase: String::new(),
            origin: String::new(),
            pct: 0,
            ready: false,
            up_to_date: false,
            error: String::new(),
        })
    })
}

fn emit_build_status(app: &AppHandle, status: UpdateBuildStatus) {
    if let Ok(mut guard) = update_build_state().lock() {
        *guard = status.clone();
    }
    let _ = app.emit("update-build-progress", &status);
}

fn find_project_root_for_build() -> Option<PathBuf> {
    if let Ok(exe) = std::env::current_exe() {
        let mut cur = exe.parent().map(|p| p.to_path_buf());
        for _ in 0..6 {
            if let Some(ref dir) = cur {
                if dir.join("src-tauri").join("Cargo.toml").is_file() {
                    return Some(dir.clone());
                }
                cur = dir.parent().map(|p| p.to_path_buf());
            }
        }
    }
    if let Ok(mut cur) = std::env::current_dir() {
        for _ in 0..4 {
            if cur.join("src-tauri").join("Cargo.toml").is_file() {
                return Some(cur);
            }
            if !cur.pop() {
                break;
            }
        }
    }
    None
}

fn fnv1a_update(mut h: u64, bytes: &[u8]) -> u64 {
    const PRIME: u64 = 0x0000_0100_0000_01b3;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(PRIME);
    }
    h
}

fn collect_hash_files(root: &std::path::Path, dir: &std::path::Path, out: &mut Vec<(String, PathBuf)>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for ent in entries.flatten() {
        let p = ent.path();
        if p.is_dir() {
            collect_hash_files(root, &p, out);
        } else if p.is_file() {
            if let Ok(rel) = p.strip_prefix(root) {
                let norm = rel.to_string_lossy().replace('\\', "/");
                out.push((norm, p));
            }
        }
    }
}

fn compute_source_tree_hash(repo_root: &std::path::Path) -> String {
    let mut files: Vec<(String, PathBuf)> = Vec::new();
    collect_hash_files(repo_root, &repo_root.join("ui"), &mut files);
    collect_hash_files(repo_root, &repo_root.join("src-tauri").join("src"), &mut files);
    for rel in [
        "src-tauri/Cargo.toml",
        "src-tauri/tauri.conf.json",
        "src-tauri/build.rs",
    ] {
        let p = repo_root.join(rel);
        if p.is_file() {
            files.push((rel.to_string(), p));
        }
    }
    files.sort_by(|a, b| a.0.cmp(&b.0));
    files.dedup_by(|a, b| a.0 == b.0);

    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for (rel, path) in files {
        h = fnv1a_update(h, rel.as_bytes());
        h = fnv1a_update(h, &[0]);
        if let Ok(bytes) = fs::read(&path) {
            h = fnv1a_update(h, &bytes);
        }
        h = fnv1a_update(h, &[0xff]);
    }
    format!("{h:016x}")
}

fn resolve_cargo_bin() -> PathBuf {
    if let Some(home) = std::env::var_os("USERPROFILE") {
        let candidate = PathBuf::from(home).join(".cargo").join("bin").join("cargo.exe");
        if candidate.is_file() {
            return candidate;
        }
    }
    PathBuf::from("cargo")
}

#[tauri::command]
fn get_update_build_status() -> UpdateBuildStatus {
    let mut st = update_build_state()
        .lock()
        .map(|g| g.clone())
        .unwrap_or(UpdateBuildStatus {
            building: false,
            phase: String::new(),
            origin: String::new(),
            pct: 0,
            ready: false,
            up_to_date: false,
            error: String::new(),
        });
    if !st.building {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                if dir.join("swiftplay-v2.next.exe").exists() {
                    st.ready = true;
                    st.pct = 100;
                    if st.origin.is_empty() {
                        st.origin = "local".to_string();
                    }
                    if st.phase.is_empty() {
                        st.phase = "Actualización lista".to_string();
                    }
                }
            }
        }
    }
    st
}

#[tauri::command]
fn start_background_update(app: AppHandle) -> Result<bool, String> {
    if let Ok(guard) = update_build_state().lock() {
        if guard.building {
            return Ok(false);
        }
    }

    let Some(repo) = find_project_root_for_build() else {
        return Err("No se encontró la carpeta del proyecto (src-tauri/Cargo.toml).".to_string());
    };
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .ok_or_else(|| "No se pudo determinar la carpeta del ejecutable.".to_string())?;

    emit_build_status(
        &app,
        UpdateBuildStatus {
            building: true,
            phase: "Comprobando cambios...".to_string(),
            origin: "checking".to_string(),
            pct: 5,
            ready: false,
            up_to_date: false,
            error: String::new(),
        },
    );

    thread::spawn(move || {
        let compiled_sha = env!("SP_GIT_SHA").trim();
        let compiled_hash = env!("SP_SOURCE_HASH").trim();
        let current_hash_before = compute_source_tree_hash(&repo);
        let mut origin = "local".to_string();
        if repo.join(".git").exists() {
            let head_before = run_git_cmd(&repo, &["rev-parse", "--short", "HEAD"])
                .filter(|o| o.status.success())
                .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                .unwrap_or_default();
            let is_dirty = run_git_cmd(&repo, &["status", "--porcelain"])
                .map(|o| !String::from_utf8_lossy(&o.stdout).trim().is_empty())
                .unwrap_or(false);
            if is_dirty {
                if current_hash_before == compiled_hash {
                    emit_build_status(
                        &app,
                        UpdateBuildStatus {
                            building: false,
                            phase: "Sin cambios".to_string(),
                            origin: "none".to_string(),
                            pct: 100,
                            ready: false,
                            up_to_date: true,
                            error: String::new(),
                        },
                    );
                    return;
                }
                origin = "local".to_string();
            } else {
                emit_build_status(
                    &app,
                    UpdateBuildStatus {
                        building: true,
                        phase: "Comprobando Git...".to_string(),
                        origin: "checking".to_string(),
                        pct: 10,
                        ready: false,
                        up_to_date: false,
                        error: String::new(),
                    },
                );
                let _ = run_git_cmd(&repo, &["pull", "--ff-only"]);
                let head_after = run_git_cmd(&repo, &["rev-parse", "--short", "HEAD"])
                    .filter(|o| o.status.success())
                    .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                    .unwrap_or_default();
                let current_hash_after = compute_source_tree_hash(&repo);
                if !head_after.is_empty() && head_after != head_before {
                    origin = "git".to_string();
                } else if current_hash_after != compiled_hash
                    || (!head_after.is_empty() && head_after != compiled_sha)
                {
                    origin = "local".to_string();
                } else {
                    if let Ok(mut cache) = git_update_cache().lock() {
                        cache.remote_ahead = false;
                        cache.last_check = Some(Instant::now());
                    }
                    emit_build_status(
                        &app,
                        UpdateBuildStatus {
                            building: false,
                            phase: "Sin cambios".to_string(),
                            origin: "none".to_string(),
                            pct: 100,
                            ready: false,
                            up_to_date: true,
                            error: String::new(),
                        },
                    );
                    return;
                }
            }
        } else if current_hash_before == compiled_hash {
            emit_build_status(
                &app,
                UpdateBuildStatus {
                    building: false,
                    phase: "Sin cambios".to_string(),
                    origin: "none".to_string(),
                    pct: 100,
                    ready: false,
                    up_to_date: true,
                    error: String::new(),
                },
            );
            return;
        }

        let target_dir = app_data_dir()
            .map(|d| d.join("cargo_target"))
            .unwrap_or_else(|| repo.join("src-tauri").join("target"));
        let _ = fs::create_dir_all(&target_dir);

        let cargo_bin = resolve_cargo_bin();
        let manifest_path = repo.join("src-tauri").join("Cargo.toml");
        let mut cmd = Command::new(&cargo_bin);
        cmd.args([
            "build",
            "--release",
            "--manifest-path",
            &manifest_path.to_string_lossy(),
            "--target-dir",
            &target_dir.to_string_lossy(),
        ])
        .current_dir(&repo)
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
            if let Some(home) = std::env::var_os("USERPROFILE") {
                let cargo_dir = PathBuf::from(home).join(".cargo").join("bin");
                let cur_path = std::env::var("PATH").unwrap_or_default();
                cmd.env("PATH", format!("{};{}", cargo_dir.display(), cur_path));
            }
        }

        emit_build_status(
            &app,
            UpdateBuildStatus {
                building: true,
                phase: "Compilando SwiftPlay v2...".to_string(),
                origin: origin.clone(),
                pct: 18,
                ready: false,
                up_to_date: false,
                error: String::new(),
            },
        );

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                emit_build_status(
                    &app,
                    UpdateBuildStatus {
                        building: false,
                        phase: "Error al iniciar compilación".to_string(),
                        origin: origin.clone(),
                        pct: 0,
                        ready: false,
                        up_to_date: false,
                        error: format!("No se pudo ejecutar cargo: {e}"),
                    },
                );
                return;
            }
        };

        let mut compiled_count: u32 = 0;
        let mut last_emit = Instant::now();
        let mut last_err_line = String::new();
        if let Some(stderr) = child.stderr.take() {
            let reader = BufReader::new(stderr);
            for line_res in reader.lines() {
                let Ok(line) = line_res else {
                    break;
                };
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if trimmed.starts_with("error") {
                    last_err_line = trimmed.to_string();
                }
                let mut phase_msg: Option<String> = None;
                let mut pct_val: Option<u8> = None;
                if let Some(rest) = trimmed.strip_prefix("Compiling ") {
                    compiled_count += 1;
                    let crate_name = rest.split_whitespace().next().unwrap_or("módulo");
                    let p = if crate_name == "swiftplay-v2" {
                        86
                    } else {
                        (18 + ((compiled_count * 64) / (compiled_count + 10))).min(82) as u8
                    };
                    phase_msg = Some(format!("Compilando {crate_name}..."));
                    pct_val = Some(p);
                } else if trimmed.starts_with("Finished ") {
                    phase_msg = Some("Enlazando ejecutable...".to_string());
                    pct_val = Some(93);
                }

                if let (Some(ph), Some(p)) = (phase_msg, pct_val) {
                    if last_emit.elapsed() >= Duration::from_millis(140) || p >= 86 {
                        last_emit = Instant::now();
                        emit_build_status(
                            &app,
                            UpdateBuildStatus {
                                building: true,
                                phase: ph,
                                origin: origin.clone(),
                                pct: p,
                                ready: false,
                                up_to_date: false,
                                error: String::new(),
                            },
                        );
                    }
                }
            }
        }

        let status = match child.wait() {
            Ok(s) => s,
            Err(e) => {
                emit_build_status(
                    &app,
                    UpdateBuildStatus {
                        building: false,
                        phase: "Error compilando".to_string(),
                        origin: origin.clone(),
                        pct: 0,
                        ready: false,
                        up_to_date: false,
                        error: format!("Error esperando compilación: {e}"),
                    },
                );
                return;
            }
        };

        if !status.success() {
            emit_build_status(
                &app,
                UpdateBuildStatus {
                    building: false,
                    phase: "Falló la compilación".to_string(),
                    origin: origin.clone(),
                    pct: 0,
                    ready: false,
                    up_to_date: false,
                    error: if last_err_line.is_empty() {
                        "Error al compilar SwiftPlay v2.".to_string()
                    } else {
                        last_err_line
                    },
                },
            );
            return;
        }

        let built_exe = target_dir.join("release").join("swiftplay-v2.exe");
        if !built_exe.is_file() {
            emit_build_status(
                &app,
                UpdateBuildStatus {
                    building: false,
                    phase: "Binario no encontrado".to_string(),
                    origin: origin.clone(),
                    pct: 0,
                    ready: false,
                    up_to_date: false,
                    error: "No se encontró el ejecutable compilado.".to_string(),
                },
            );
            return;
        }

        emit_build_status(
            &app,
            UpdateBuildStatus {
                building: true,
                phase: "Preparando actualización...".to_string(),
                origin: origin.clone(),
                pct: 96,
                ready: false,
                up_to_date: false,
                error: String::new(),
            },
        );

        let next_exe = exe_dir.join("swiftplay-v2.next.exe");
        if let Err(e) = fs::copy(&built_exe, &next_exe) {
            emit_build_status(
                &app,
                UpdateBuildStatus {
                    building: false,
                    phase: "Error al copiar binario".to_string(),
                    origin: origin.clone(),
                    pct: 0,
                    ready: false,
                    up_to_date: false,
                    error: format!("No se pudo preparar swiftplay-v2.next.exe: {e}"),
                },
            );
            return;
        }

        let built_dll = target_dir.join("release").join("WebView2Loader.dll");
        if built_dll.is_file() && !exe_dir.join("WebView2Loader.dll").exists() {
            let _ = fs::copy(&built_dll, exe_dir.join("WebView2Loader.dll"));
        }

        if let Ok(mut cache) = git_update_cache().lock() {
            cache.remote_ahead = false;
            cache.last_check = Some(Instant::now());
        }

        emit_build_status(
            &app,
            UpdateBuildStatus {
                building: false,
                phase: "Actualización lista".to_string(),
                origin,
                pct: 100,
                ready: true,
                up_to_date: false,
                error: String::new(),
            },
        );
    });

    Ok(true)
}

struct GitUpdateCache {
    last_check: Option<std::time::Instant>,
    remote_ahead: bool,
    checking: bool,
}

fn git_update_cache() -> &'static Mutex<GitUpdateCache> {
    static GIT_UPDATE_STATE: OnceLock<Mutex<GitUpdateCache>> = OnceLock::new();
    GIT_UPDATE_STATE.get_or_init(|| {
        Mutex::new(GitUpdateCache {
            last_check: None,
            remote_ahead: false,
            checking: false,
        })
    })
}

fn parse_ls_remote_sha(output: &str) -> Option<String> {
    for line in output.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(tok) = trimmed.split_whitespace().next() {
            if tok.len() == 40 && tok.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Some(tok.to_ascii_lowercase());
            }
        }
    }
    None
}

fn find_git_repo_root() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let mut cur = exe.parent().map(|p| p.to_path_buf());
    for _ in 0..5 {
        if let Some(ref dir) = cur {
            if dir.join(".git").exists() {
                return Some(dir.clone());
            }
            cur = dir.parent().map(|p| p.to_path_buf());
        }
    }
    None
}

fn run_git_cmd(repo: &std::path::Path, args: &[&str]) -> Option<std::process::Output> {
    let mut cmd = Command::new("git");
    cmd.args(args)
        .current_dir(repo)
        .env("GIT_TERMINAL_PROMPT", "0");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.output().ok()
}

fn check_git_remote_ahead() -> bool {
    let Some(repo) = find_git_repo_root() else {
        return false;
    };
    let Some(branch_out) = run_git_cmd(&repo, &["rev-parse", "--abbrev-ref", "HEAD"]) else {
        return false;
    };
    if !branch_out.status.success() {
        return false;
    }
    let branch = String::from_utf8_lossy(&branch_out.stdout).trim().to_string();
    if branch.is_empty() || branch == "HEAD" {
        return false;
    }
    let Some(local_out) = run_git_cmd(&repo, &["rev-parse", "HEAD"]) else {
        return false;
    };
    if !local_out.status.success() {
        return false;
    }
    let local_sha = String::from_utf8_lossy(&local_out.stdout)
        .trim()
        .to_ascii_lowercase();
    if local_sha.is_empty() {
        return false;
    }
    let ref_arg = format!("refs/heads/{branch}");
    let Some(remote_out) = run_git_cmd(&repo, &["ls-remote", "origin", &ref_arg]) else {
        return false;
    };
    if !remote_out.status.success() {
        return false;
    }
    let remote_stdout = String::from_utf8_lossy(&remote_out.stdout);
    let Some(remote_sha) = parse_ls_remote_sha(&remote_stdout) else {
        return false;
    };
    if remote_sha == local_sha {
        return false;
    }
    match run_git_cmd(&repo, &["merge-base", "--is-ancestor", &remote_sha, "HEAD"]) {
        Some(out) => !out.status.success(),
        None => false,
    }
}

#[tauri::command]
fn check_update_ready() -> UpdateReadyInfo {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            if dir.join("swiftplay-v2.next.exe").exists() {
                return UpdateReadyInfo {
                    ready: true,
                    source: "local".to_string(),
                };
            }
        }
    }

    let mut ahead_now = false;
    let mut spawn_check = false;
    if let Ok(mut cache) = git_update_cache().lock() {
        ahead_now = cache.remote_ahead;
        let stale = cache
            .last_check
            .map(|t| t.elapsed() >= Duration::from_secs(180))
            .unwrap_or(true);
        if stale && !cache.checking {
            cache.checking = true;
            spawn_check = true;
        }
    }
    if spawn_check {
        thread::spawn(|| {
            let ahead = check_git_remote_ahead();
            if let Ok(mut cache) = git_update_cache().lock() {
                cache.remote_ahead = ahead;
                cache.last_check = Some(std::time::Instant::now());
                cache.checking = false;
            }
        });
    }

    UpdateReadyInfo {
        ready: ahead_now,
        source: if ahead_now {
            "git".to_string()
        } else {
            String::new()
        },
    }
}

#[tauri::command]
fn trigger_update_restart(app: AppHandle, quick_relaunch: Option<bool>) -> Result<(), String> {
    if let Some(pf) = port_file_path() {
        let _ = fs::remove_file(pf);
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let next_exe = exe
            .parent()
            .map(|dir| dir.join("swiftplay-v2.next.exe"))
            .filter(|p| p.exists());
        if next_exe.is_some() || quick_relaunch.unwrap_or(false) {
            shutdown_toast_worker();
            core::hotkeys::shutdown_hotkeys();
            webviews::discord::close_discord(&app);
            webviews::gemini::close_gemini(&app);
            webviews::browser::close_web(&app);
            social::watchparty::shutdown_watchparty();
            let exe_s = exe.to_string_lossy().replace('\'', "''");
            let move_step = match next_exe {
                Some(ref p) => {
                    let next_s = p.to_string_lossy().replace('\'', "''");
                    format!("if (Test-Path -LiteralPath '{next_s}') {{ Move-Item -Force -LiteralPath '{next_s}' -Destination '{exe_s}' }}; ")
                }
                None => String::new(),
            };
            let pid = std::process::id();
            let ps = format!(
                "$p = Get-Process -Id {pid} -ErrorAction SilentlyContinue; \
                if ($p) {{ $p.WaitForExit(4000) | Out-Null }}; \
                Start-Sleep -Milliseconds 180; \
                {move_step}\
                Remove-Item Env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS -ErrorAction SilentlyContinue; \
                Start-Process -FilePath '{exe_s}'"
            );
            let _ = Command::new("powershell.exe")
                .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &ps])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
            app.exit(0);
            return Ok(());
        }

        let mut repo_root = exe.parent().map(|p| p.to_path_buf());
        for _ in 0..5 {
            if let Some(ref cur) = repo_root {
                let bat = cur.join("Actualizar_SwiftPlay_v2.bat");
                if bat.exists() {
                    let _ = Command::new("cmd.exe")
                        .args(["/C", "start", "Actualizando SwiftPlay v2", "cmd.exe", "/C", &bat.to_string_lossy(), "--silent"])
                        .current_dir(cur)
                        .spawn()
                        .map_err(|e| e.to_string())?;
                    app.exit(0);
                    return Ok(());
                }
                repo_root = cur.parent().map(|p| p.to_path_buf());
            }
        }
        let _ = Command::new(&exe).spawn().map_err(|e| e.to_string())?;
        app.exit(0);
    }
    Ok(())
}

#[allow(deprecated)]
pub fn ensure_rustls_provider() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    ensure_rustls_provider();
    append_app_log(
        "BOOT",
        &format!("start tag={} branch={}", env!("SP_BUILD_TAG"), env!("SP_GIT_BRANCH")),
    );
    #[cfg(target_os = "windows")]
    {
        win32::set_app_user_model_id(APP_USER_MODEL_ID);
        if is_test_instance() {
            if let Some(wv_dir) = active_profile_dir().map(|d| d.join("webview2")) {
                let _ = fs::create_dir_all(&wv_dir);
                std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &wv_dir);
            }
        }
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--js-flags=--max-old-space-size=512 --disable-features=msSmartScreenProtection,Translate,OptimizationHints,msEdgeShoppingAssist --disable-background-networking --disable-background-timer-throttling --disable-renderer-backgrounding --autoplay-policy=no-user-gesture-required",
        );
    }

    if !is_test_instance() && try_focus_existing_instance() {
        return;
    }

    tauri::Builder::default()
        .setup(|app| {
            let is_test = is_test_instance();
            if !is_test {
                start_instance_listener(app.handle().clone());
            }

            let default_icon = Image::from_bytes(include_bytes!("../icons/icon.png"))?;

            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_icon(default_icon.clone());
                if is_test {
                    let _ = win.set_title("SwiftPlay v2 [TEST WP]");
                }
                let _ = win.show();
                let _ = win.set_focus();
                #[cfg(target_os = "windows")]
                if let Ok(hwnd) = win.hwnd() {
                    win32::set_titlebar_dark(hwnd.0 as isize, true);
                }
            }

            if !is_test {
                let show_item = MenuItemBuilder::with_id("show", "Abrir SwiftPlay v2").build(app)?;
                let quit_item = MenuItemBuilder::with_id("quit", "Salir").build(app)?;
                let menu = MenuBuilder::new(app)
                    .item(&show_item)
                    .item(&quit_item)
                    .build()?;

                let tray = TrayIconBuilder::with_id("main-tray")
                    .icon(default_icon)
                    .tooltip("SwiftPlay v2")
                    .menu(&menu)
                    .on_menu_event(|app, event| match event.id().as_ref() {
                        "show" => {
                            if let Some(win) = app.get_webview_window("main") {
                                let _ = win.unminimize();
                                let _ = win.show();
                                let _ = win.set_focus();
                            }
                        }
                        "quit" => {
                            if let Some(pf) = port_file_path() {
                                let _ = fs::remove_file(pf);
                            }
                            app.exit(0);
                        }
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            if let Some(win) = tray.app_handle().get_webview_window("main") {
                                let _ = win.unminimize();
                                let _ = win.show();
                                let _ = win.set_focus();
                            }
                        }
                    })
                    .build(app)?;

                app.manage(TrayState(tray));
            }
            let init_state = core::storage::load_app_state().unwrap_or_default();
            webviews::discord::set_discord_notify_config(
                init_state.discord_notify_mode.clone(),
                init_state.discord_allowed_channels.clone(),
            );
            if !is_test {
                core::hotkeys::start_hotkeys(app.handle().clone(), init_state.global_hotkeys);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            static WAS_MINIMIZED: std::sync::atomic::AtomicBool =
                std::sync::atomic::AtomicBool::new(false);
            match event {
                WindowEvent::Focused(focused) => {
                    webviews::discord::on_main_focus_changed(window.app_handle(), *focused);
                    if *focused && !window.is_minimized().unwrap_or(false) {
                        if let Some(wv) = window.app_handle().get_webview("main") {
                            core::webview_host::set_webview_memory_low(&wv, false);
                        }
                    }
                }
                WindowEvent::Resized(_) => {
                    let minimized = window.is_minimized().unwrap_or(false);
                    if WAS_MINIMIZED.swap(minimized, std::sync::atomic::Ordering::SeqCst)
                        != minimized
                    {
                        let app = window.app_handle();
                        if minimized {
                            for label in [
                                webviews::discord::DISCORD_LABEL,
                                webviews::gemini::GEMINI_LABEL,
                            ] {
                                if let Some(wv) = app.get_webview(label) {
                                    core::webview_host::set_webview_memory_low(&wv, true);
                                }
                            }
                            webviews::browser::set_all_web_memory_low(app, true);
                            core::sys_metrics::schedule_trim_memory_delayed(1200);
                        } else {
                            if let Some(wv) = app.get_webview("main") {
                                core::webview_host::set_webview_memory_low(&wv, false);
                            }
                            if webviews::discord::is_discord_visible() {
                                if let Some(wv) = app.get_webview(webviews::discord::DISCORD_LABEL) {
                                    core::webview_host::set_webview_memory_low(&wv, false);
                                }
                            }
                            if webviews::gemini::is_gemini_visible() {
                                if let Some(wv) = app.get_webview(webviews::gemini::GEMINI_LABEL) {
                                    core::webview_host::set_webview_memory_low(&wv, false);
                                }
                            }
                            webviews::browser::restore_active_web_memory(app);
                        }
                    }
                }
                WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed => {
                    shutdown_toast_worker();
                    core::hotkeys::shutdown_hotkeys();
                    webviews::discord::close_discord(window.app_handle());
                    webviews::gemini::close_gemini(window.app_handle());
                    webviews::browser::close_web(window.app_handle());
                    social::watchparty::shutdown_watchparty();
                    let _ = media::live_chat::close_live_chat();
                    let _ = media::hls_proxy::hls_proxy_stop();
                    youtube::video::shutdown_ytdlp_worker();
                    if !is_test_instance() {
                        if let Some(pf) = port_file_path() {
                            let _ = fs::remove_file(pf);
                        }
                    }
                    window.app_handle().exit(0);
                    if is_test_instance() {
                        std::process::exit(0);
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            ping_v2,
            win_start_dragging,
            win_toggle_maximize,
            win_minimize,
            sync_brand_icons,
            send_native_notification,
            quit_app,
            check_update_ready,
            trigger_update_restart,
            start_background_update,
            get_update_build_status,
            get_app_build_info,
            spawn_wp_test_instance,
            app_log,
            get_app_metrics,
            open_external_url,
            core::storage::load_app_state,
            core::storage::save_app_state,
            social::tickets::tickets_list,
            social::tickets::tickets_sync,
            social::tickets::tickets_save,
            platforms::twitch::twitch_get_streams,
            platforms::twitch::twitch_get_channels_status,
            platforms::twitch::twitch_search_channels,
            platforms::twitch::twitch_resolve_stream,
            platforms::kick::kick_get_streams,
            platforms::kick::kick_get_channels_status,
            platforms::kick::kick_search_channels,
            platforms::kick::kick_get_categories,
            platforms::kick::kick_get_category_streams,
            platforms::kick::kick_resolve_stream,
            media::hls_proxy::hls_proxy_stop,
            media::live_chat::open_live_chat,
            media::live_chat::close_live_chat,
            youtube::auth::yt_get_account_status,
            youtube::auth::yt_login_browser,
            youtube::auth::yt_cancel_login,
            youtube::auth::yt_logout,
            youtube::video::yt_get_home_feed,
            youtube::video::yt_search,
            youtube::video::yt_get_channel_page,
            youtube::video::yt_get_watch_meta,
            youtube::video::yt_resolve_stream,
            youtube::video::yt_prefetch_stream,
            youtube::video::yt_check_favorites_uploads,
            youtube::music::ytm_get_home,
            youtube::music::ytm_search,
            youtube::music::ytm_get_library,
            youtube::music::ytm_get_history,
            youtube::music::ytm_get_radio,
            youtube::music::ytm_get_playlist,
            youtube::music::ytm_get_artist,
            youtube::music::ytm_get_lyrics,
            youtube::music::ytm_resolve_audio,
            youtube::music::ytm_resolve_audio_bg,
            webviews::discord::discord_open,
            webviews::discord::discord_set_bounds,
            webviews::discord::discord_hibernate,
            webviews::discord::discord_reload,
            webviews::discord::discord_is_mounted,
            webviews::discord::dc_js_log,
            webviews::discord::update_discord_notify_config,
            webviews::gemini::gemini_open,
            webviews::gemini::gemini_set_bounds,
            webviews::gemini::gemini_hibernate,
            webviews::gemini::gemini_reload,
            webviews::gemini::gemini_is_mounted,
            webviews::browser::web_open,
            webviews::browser::web_navigate,
            webviews::browser::web_set_bounds,
            webviews::browser::web_hide_all,
            webviews::browser::web_back,
            webviews::browser::web_forward,
            webviews::browser::web_reload,
            webviews::browser::web_close_tab,
            webviews::browser::web_hibernate,
            webviews::browser::web_is_mounted,
            social::watchparty::wp_get_status,
            social::watchparty::wp_connect,
            social::watchparty::wp_disconnect,
            social::watchparty::wp_update_presence,
            social::watchparty::wp_set_friends,
            social::watchparty::wp_lookup_code,
            social::watchparty::wp_join_music_party,
            social::watchparty::wp_leave_music_party,
            social::watchparty::wp_party_sync,
            social::watchparty::wp_register,
            social::watchparty::wp_login,
            social::watchparty::wp_logout,
            social::watchparty::wp_check_username,
            social::watchparty::wp_relay_health,
            core::hotkeys::update_global_hotkeys
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar SwiftPlay v2");

    if !is_test_instance() {
        if let Some(pf) = port_file_path() {
            let _ = fs::remove_file(pf);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_ls_remote_sha() {
        let valid = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678\trefs/heads/main\n";
        assert_eq!(
            parse_ls_remote_sha(valid).as_deref(),
            Some("a1b2c3d4e5f60718293a4b5c6d7e8f9012345678")
        );
        let upper = "\n  ABCDEF0123456789ABCDEF0123456789ABCDEF01\trefs/heads/main\n";
        assert_eq!(
            parse_ls_remote_sha(upper).as_deref(),
            Some("abcdef0123456789abcdef0123456789abcdef01")
        );
        assert_eq!(parse_ls_remote_sha(""), None);
        assert_eq!(parse_ls_remote_sha("not-a-sha refs/heads/main"), None);
        assert!(stable_toast_tag("Benja|@Benja").len() <= 16);
    }

    #[test]
    fn test_toast_worker_show_and_remove() {
        #[cfg(target_os = "windows")]
        {
            let ico_path = app_data_dir()
                .map(|d| d.join("icons").join("swiftplay_desktop.ico"))
                .filter(|p| p.exists())
                .map(|p| p.to_string_lossy().to_string());
            let ok = dispatch_toast_worker(
                "Benja (SwiftPlay)",
                "Prueba rápida de notificación con foto circular",
                ico_path.as_deref(),
                "sp_test_unit",
            );
            assert!(ok, "toast worker failed to show notification");
            std::thread::sleep(Duration::from_millis(900));
            remove_toast_worker("sp_test_unit");
            shutdown_toast_worker();
        }
    }

    #[test]
    fn test_source_tree_hash_matches_build_rs() {
        let root = find_project_root_for_build().expect("project root");
        assert_eq!(compute_source_tree_hash(&root), env!("SP_SOURCE_HASH"));
    }
}
