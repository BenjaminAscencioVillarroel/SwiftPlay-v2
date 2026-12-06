mod discord_webview;
mod hls_proxy;
mod hotkeys;
mod kick_service;
mod live_chat;
mod storage;
mod sys_metrics;
mod twitch_service;
mod yt_auth;
mod yt_service;
mod ytm_service;

use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::Command;
use std::thread;
use std::time::Duration;

use tauri::image::Image;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WindowEvent};

const APP_USER_MODEL_ID: &str = "SwiftPlay.V2.Desktop";

struct TrayState(TrayIcon);

fn app_data_dir() -> Option<PathBuf> {
    std::env::var("LOCALAPPDATA")
        .ok()
        .map(|p| PathBuf::from(p).join("SwiftPlay-v2"))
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

#[cfg(target_os = "windows")]
fn update_windows_shortcut_icons(desktop_ico: &PathBuf, taskbar_ico: &PathBuf) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let d_ico = desktop_ico.to_string_lossy().replace('\'', "''");
    let t_ico = taskbar_ico.to_string_lossy().replace('\'', "''");
    let script = format!(
        "$ws = New-Object -ComObject WScript.Shell; \
        $desk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'SwiftPlay v2.lnk'; \
        $start = Join-Path ([Environment]::GetFolderPath('Programs')) 'SwiftPlay v2.lnk'; \
        if (Test-Path -LiteralPath $desk) {{ $s = $ws.CreateShortcut($desk); if ($s.IconLocation -ne '{d_ico},0') {{ $s.IconLocation = '{d_ico},0'; $s.Save() }} }}; \
        if (Test-Path -LiteralPath $start) {{ $s = $ws.CreateShortcut($start); if ($s.IconLocation -ne '{t_ico},0') {{ $s.IconLocation = '{t_ico},0'; $s.Save() }} }}"
    );

    let _ = Command::new("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
}

#[tauri::command]
fn ping_v2() -> &'static str {
    "swiftplay-v2-ready"
}

#[tauri::command]
fn get_app_metrics() -> sys_metrics::AppMetricsSnapshot {
    sys_metrics::collect_metrics()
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
                let clean_sig: String = sig
                    .chars()
                    .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                    .take(24)
                    .collect();
                let desk_ico = icons_dir.join(format!("swiftplay_desktop_{clean_sig}.ico"));
                let task_ico = icons_dir.join(format!("swiftplay_taskbar_{clean_sig}.ico"));

                let mut changed = false;
                if !desk_ico.exists() && !ico_desktop.is_empty() {
                    let _ = fs::write(&desk_ico, &ico_desktop);
                    changed = true;
                }
                if !task_ico.exists() && !ico_taskbar.is_empty() {
                    let _ = fs::write(&task_ico, &ico_taskbar);
                    changed = true;
                }

                if let Ok(entries) = fs::read_dir(&icons_dir) {
                    for entry in entries.flatten() {
                        let name = entry.file_name().to_string_lossy().to_string();
                        if (name.starts_with("swiftplay_desktop_")
                            && Some(name.as_str()) != desk_ico.file_name().and_then(|n| n.to_str()))
                            || (name.starts_with("swiftplay_taskbar_")
                                && Some(name.as_str())
                                    != task_ico.file_name().and_then(|n| n.to_str()))
                        {
                            let _ = fs::remove_file(entry.path());
                        }
                    }
                }

                if changed {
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
    hotkeys::shutdown_hotkeys();
    discord_webview::close_discord(&app);
    if let Some(pf) = port_file_path() {
        let _ = fs::remove_file(pf);
    }
    app.exit(0);
    std::process::exit(0);
}

#[tauri::command]
fn check_update_ready() -> bool {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            return dir.join("swiftplay-v2.next.exe").exists();
        }
    }
    false
}

#[tauri::command]
fn trigger_update_restart(app: AppHandle) -> Result<(), String> {
    if let Some(pf) = port_file_path() {
        let _ = fs::remove_file(pf);
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        if let Some(dir) = exe.parent() {
            let next_exe = dir.join("swiftplay-v2.next.exe");
            if next_exe.exists() {
                let exe_s = exe.to_string_lossy().replace('\'', "''");
                let next_s = next_exe.to_string_lossy().replace('\'', "''");
                let pid = std::process::id();
                let ps = format!(
                    "$p = Get-Process -Id {pid} -ErrorAction SilentlyContinue; \
                    if ($p) {{ $p.WaitForExit(4000) | Out-Null }}; \
                    Start-Sleep -Milliseconds 180; \
                    if (Test-Path -LiteralPath '{next_s}') {{ Move-Item -Force -LiteralPath '{next_s}' -Destination '{exe_s}' }}; \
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "windows")]
    {
        win32::set_app_user_model_id(APP_USER_MODEL_ID);
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--js-flags=--max-old-space-size=384 --disable-features=msSmartScreenProtection,Translate,OptimizationHints,msEdgeShoppingAssist --disable-background-networking",
        );
    }

    if try_focus_existing_instance() {
        return;
    }

    tauri::Builder::default()
        .setup(|app| {
            start_instance_listener(app.handle().clone());

            let show_item = MenuItemBuilder::with_id("show", "Abrir SwiftPlay v2").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "Salir").build(app)?;
            let menu = MenuBuilder::new(app)
                .item(&show_item)
                .item(&quit_item)
                .build()?;

            let default_icon = Image::from_bytes(include_bytes!("../icons/icon.png"))?;

            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_icon(default_icon.clone());
                let _ = win.show();
                let _ = win.set_focus();
                #[cfg(target_os = "windows")]
                if let Ok(hwnd) = win.hwnd() {
                    win32::set_titlebar_dark(hwnd.0 as isize, true);
                }
            }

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
            let initial_hotkeys = storage::load_app_state()
                .map(|s| s.global_hotkeys)
                .unwrap_or_default();
            hotkeys::start_hotkeys(app.handle().clone(), initial_hotkeys);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed = event {
                hotkeys::shutdown_hotkeys();
                discord_webview::close_discord(window.app_handle());
                let _ = live_chat::close_live_chat();
                let _ = hls_proxy::hls_proxy_stop();
                yt_service::shutdown_ytdlp_worker();
                if let Some(pf) = port_file_path() {
                    let _ = fs::remove_file(pf);
                }
                window.app_handle().exit(0);
            }
        })
        .invoke_handler(tauri::generate_handler![
            ping_v2,
            sync_brand_icons,
            quit_app,
            check_update_ready,
            trigger_update_restart,
            get_app_metrics,
            open_external_url,
            storage::load_app_state,
            storage::save_app_state,
            twitch_service::twitch_get_streams,
            twitch_service::twitch_get_channels_status,
            twitch_service::twitch_search_channels,
            twitch_service::twitch_resolve_stream,
            kick_service::kick_get_streams,
            kick_service::kick_get_channels_status,
            kick_service::kick_search_channels,
            kick_service::kick_resolve_stream,
            hls_proxy::hls_proxy_stop,
            live_chat::open_live_chat,
            live_chat::close_live_chat,
            yt_auth::yt_get_account_status,
            yt_auth::yt_login_browser,
            yt_auth::yt_cancel_login,
            yt_auth::yt_logout,
            yt_service::yt_get_home_feed,
            yt_service::yt_search,
            yt_service::yt_get_channel_page,
            yt_service::yt_get_watch_meta,
            yt_service::yt_resolve_stream,
            yt_service::yt_prefetch_stream,
            yt_service::yt_check_favorites_uploads,
            ytm_service::ytm_get_home,
            ytm_service::ytm_search,
            ytm_service::ytm_get_library,
            ytm_service::ytm_get_history,
            ytm_service::ytm_get_radio,
            ytm_service::ytm_get_playlist,
            ytm_service::ytm_resolve_audio,
            discord_webview::discord_open,
            discord_webview::discord_set_bounds,
            discord_webview::discord_hibernate,
            discord_webview::discord_reload,
            discord_webview::discord_is_mounted,
            hotkeys::update_global_hotkeys
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar SwiftPlay v2");

    if let Some(pf) = port_file_path() {
        let _ = fs::remove_file(pf);
    }
}
