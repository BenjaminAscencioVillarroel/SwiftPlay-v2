use tauri::webview::{Color, NewWindowResponse, PermissionKind, PermissionResponse, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Rect, Size, WebviewUrl};

pub const DISCORD_LABEL: &str = "discord-child";
const DISCORD_URL: &str = "https://discord.com/app";
const DISCORD_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";

const DISCORD_INIT_SCRIPT: &str = r#"
(function() {
  try {
    if (window.__SP_DC_INIT) return;
    window.__SP_DC_INIT = true;
    const style = document.createElement('style');
    style.textContent = `
      /* Ocultar banner/aviso de descargar Discord Desktop App */
      [class*="downloadButton"],
      [class*="notice-"][class*="info-"],
      a[href*="/download"][class*="button"] {
        display: none !important;
      }
      ::-webkit-scrollbar { width: 7px; height: 7px; }
      ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.16); border-radius: 4px; }
      ::-webkit-scrollbar-track { background: transparent; }
    `;
    const inject = () => {
      if (document.head && !style.parentNode) document.head.appendChild(style);
    };
    inject();
    document.addEventListener('DOMContentLoaded', inject, { once: true });

    const emitKey = (keyName) => {
      try {
        window.location.href = 'https://swiftplay.local/key/' + encodeURIComponent(keyName) + '?n=' + Date.now();
      } catch (_) {}
    };

    window.addEventListener('keydown', function(e) {
      try {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        const rawTarget = e.target && e.target.closest
          ? e.target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')
          : null;
        const active = document.activeElement;
        const checkEl = rawTarget || active;
        const tag = checkEl && checkEl.tagName ? checkEl.tagName.toUpperCase() : '';
        const isTyping = Boolean(
          checkEl && (
            tag === 'INPUT' ||
            tag === 'TEXTAREA' ||
            tag === 'SELECT' ||
            checkEl.isContentEditable ||
            (checkEl.getAttribute && (checkEl.getAttribute('contenteditable') === 'true' || checkEl.getAttribute('role') === 'textbox'))
          )
        );
        if (isTyping) return;

        if (e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          emitKey(e.shiftKey ? 'shift_tab' : 'tab');
        } else if ((e.key === 't' || e.key === 'T') && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          emitKey('t');
        } else if ((e.key === 'r' || e.key === 'R') && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          emitKey('r');
        } else if (e.key === 'Escape') {
          emitKey('escape');
        }
      } catch (_) {}
    }, true);
  } catch (_) {}
})();
"#;

fn run_discord_toggle_js(app: &AppHandle, kind: &str) {
    let Some(wv) = app.get_webview(DISCORD_LABEL) else {
        return;
    };
    let js = format!(
        r#"(function(kind) {{
  try {{
    const keywords = kind === 'mute'
      ? ['silenciar', 'desactivar silencio', 'mute', 'unmute']
      : ['ensordecer', 'deafen', 'undeafen'];
    const panels = document.querySelector('[class*="panels_"], section[aria-label]') || document;
    const btns = Array.from(panels.querySelectorAll('button, [role="switch"]'));
    for (const b of btns) {{
      const lbl = ((b.getAttribute('aria-label') || '') + ' ' + (b.title || '')).toLowerCase();
      if (keywords.some(k => lbl.includes(k))) {{
        b.click();
        return;
      }}
    }}
    const switches = Array.from(panels.querySelectorAll('button[aria-checked], [role="switch"][aria-checked]'));
    const idx = kind === 'mute' ? 0 : 1;
    if (switches[idx]) switches[idx].click();
  }} catch (_) {{}}
}})('{kind}');"#
    );
    let _ = wv.eval(&js);
}

pub fn toggle_discord_mute(app: &AppHandle) {
    run_discord_toggle_js(app, "mute");
}

pub fn toggle_discord_deafen(app: &AppHandle) {
    run_discord_toggle_js(app, "deafen");
}

pub fn parse_discord_unread(title: &str) -> (u32, bool) {
    let trimmed = title.trim();
    if let Some(rest) = trimmed.strip_prefix('(') {
        if let Some(end) = rest.find(')') {
            let num_str = rest[..end].trim();
            if let Ok(n) = num_str.parse::<u32>() {
                return (n, n > 0);
            }
        }
    }
    if trimmed.starts_with('•') || trimmed.starts_with('·') || trimmed.starts_with('*') {
        return (0, true);
    }
    (0, false)
}

fn open_url_external(url: &str) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let _ = std::process::Command::new("cmd.exe")
            .args(["/C", "start", "", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
}

#[cfg(target_os = "windows")]
fn ensure_child_zorder(parent_hwnd: isize) {
    if parent_hwnd == 0 {
        return;
    }
    #[repr(C)]
    #[derive(Default)]
    struct RectW {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }
    const GWL_STYLE: i32 = -16;
    const WS_CLIPSIBLINGS: i32 = 0x04000000;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;

    #[link(name = "user32")]
    extern "system" {
        fn FindWindowExW(
            parent: isize,
            child_after: isize,
            class_name: *const u16,
            window_name: *const u16,
        ) -> isize;
        fn GetWindowLongW(hwnd: isize, n_index: i32) -> i32;
        fn SetWindowLongW(hwnd: isize, n_index: i32, dw_new_long: i32) -> i32;
        fn GetClientRect(hwnd: isize, rect: *mut RectW) -> i32;
        fn SetWindowPos(
            hwnd: isize,
            insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
    }

    let mut class_utf16: Vec<u16> = "WRY_WEBVIEW".encode_utf16().collect();
    class_utf16.push(0);

    unsafe {
        let mut p_rect = RectW::default();
        GetClientRect(parent_hwnd, &mut p_rect);
        let p_w = p_rect.right - p_rect.left;
        let p_h = p_rect.bottom - p_rect.top;

        let mut cur = FindWindowExW(parent_hwnd, 0, class_utf16.as_ptr(), std::ptr::null());
        let mut child_to_raise: isize = 0;
        while cur != 0 {
            let st = GetWindowLongW(cur, GWL_STYLE);
            if (st & WS_CLIPSIBLINGS) == 0 {
                SetWindowLongW(cur, GWL_STYLE, st | WS_CLIPSIBLINGS);
                SetWindowPos(
                    cur,
                    0,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
            let mut c_rect = RectW::default();
            if GetClientRect(cur, &mut c_rect) != 0 {
                let c_w = c_rect.right - c_rect.left;
                let c_h = c_rect.bottom - c_rect.top;
                if c_w < p_w || c_h < p_h {
                    child_to_raise = cur;
                }
            }
            cur = FindWindowExW(parent_hwnd, cur, class_utf16.as_ptr(), std::ptr::null());
        }
        if child_to_raise != 0 {
            SetWindowPos(
                child_to_raise,
                0,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn ensure_child_zorder(_parent_hwnd: isize) {}

fn sync_zorder_for_app(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    if let Some(win) = app.get_window("main") {
        if let Ok(hwnd) = win.hwnd() {
            let hwnd_val = hwnd.0 as isize;
            let _ = win.run_on_main_thread(move || {
                ensure_child_zorder(hwnd_val);
            });
        }
    }
}

pub fn close_discord(app: &AppHandle) {
    if let Some(wv) = app.get_webview(DISCORD_LABEL) {
        let _ = wv.close();
    }
}

#[tauri::command]
pub async fn discord_open(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<bool, String> {
    let px = x.max(0.0);
    let py = y.max(0.0);
    let pw = width.max(100.0);
    let ph = height.max(100.0);

    if let Some(existing) = app.get_webview(DISCORD_LABEL) {
        let _ = existing.set_bounds(Rect {
            position: Position::Logical(LogicalPosition::new(px, py)),
            size: Size::Logical(LogicalSize::new(pw, ph)),
        });
        if visible {
            let _ = existing.show();
            sync_zorder_for_app(&app);
        } else {
            let _ = existing.hide();
        }
        return Ok(true);
    }

    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || -> Result<bool, String> {
        let win = app_clone
            .get_window("main")
            .ok_or_else(|| "Ventana principal no encontrada".to_string())?;
        let parsed_url: tauri::Url = DISCORD_URL
            .parse()
            .map_err(|e| format!("URL inválida: {}", e))?;

        let app_nav = app_clone.clone();
        // IMPORTANTE: sin data_directory separado, WebView2 reutiliza el mismo Browser, GPU y red de "main".
        let builder = WebviewBuilder::new(DISCORD_LABEL, WebviewUrl::External(parsed_url))
            .user_agent(DISCORD_USER_AGENT)
            .background_color(Color(11, 12, 14, 255))
            .initialization_script(DISCORD_INIT_SCRIPT)
            .on_navigation(move |url| {
                if url.host_str() == Some("swiftplay.local") {
                    if let Some(rest) = url.path().strip_prefix("/key/") {
                        let key_name = rest.trim_matches('/');
                        if !key_name.is_empty() {
                            let _ = app_nav.emit(
                                "discord-key",
                                serde_json::json!({ "key": key_name }),
                            );
                        }
                    }
                    return false;
                }
                true
            })
            .on_permission_request(|_wv, kind| match kind {
                PermissionKind::Microphone
                | PermissionKind::Camera
                | PermissionKind::Notifications => PermissionResponse::Allow,
                _ => PermissionResponse::Default,
            })
            .on_new_window(|url, _features| {
                let host = url.host_str().unwrap_or("").to_lowercase();
                let is_discord_auth = host == "discord.com"
                    || host.ends_with(".discord.com")
                    || host == "discordapp.com"
                    || host.ends_with(".discordapp.com")
                    || host == "accounts.google.com"
                    || host.ends_with(".hcaptcha.com")
                    || host == "hcaptcha.com"
                    || host.ends_with(".cloudflare.com")
                    || host == "challenges.cloudflare.com";
                if is_discord_auth {
                    NewWindowResponse::Allow
                } else {
                    if url.scheme() == "http" || url.scheme() == "https" {
                        open_url_external(url.as_str());
                    }
                    NewWindowResponse::Deny
                }
            })
            .on_document_title_changed(|wv, title| {
                let (unread_count, has_unread) = parse_discord_unread(&title);
                let _ = wv.app_handle().emit(
                    "discord-status",
                    serde_json::json!({
                        "title": title,
                        "unread_count": unread_count,
                        "has_unread": has_unread
                    }),
                );
            });

        let child = win
            .add_child(
                builder,
                LogicalPosition::new(px, py),
                LogicalSize::new(pw, ph),
            )
            .map_err(|e| format!("No se pudo montar Discord WebView: {}", e))?;

        if visible {
            let _ = child.show();
            sync_zorder_for_app(&app_clone);
        } else {
            let _ = child.hide();
        }
        Ok(true)
    })
    .await
    .map_err(|e| format!("Error montando Discord WebView: {}", e))?
}

#[tauri::command]
pub async fn discord_set_bounds(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<bool, String> {
    let Some(wv) = app.get_webview(DISCORD_LABEL) else {
        return Ok(false);
    };
    if visible && width > 40.0 && height > 40.0 {
        let _ = wv.set_bounds(Rect {
            position: Position::Logical(LogicalPosition::new(x.max(0.0), y.max(0.0))),
            size: Size::Logical(LogicalSize::new(width.max(100.0), height.max(100.0))),
        });
        let _ = wv.show();
        sync_zorder_for_app(&app);
    } else {
        let _ = wv.hide();
    }
    Ok(true)
}

#[tauri::command]
pub async fn discord_hibernate(app: AppHandle) -> Result<bool, String> {
    if let Some(wv) = app.get_webview(DISCORD_LABEL) {
        wv.close()
            .map_err(|e| format!("Error hibernando Discord: {}", e))?;
    }
    Ok(true)
}

#[tauri::command]
pub async fn discord_reload(app: AppHandle) -> Result<bool, String> {
    if let Some(wv) = app.get_webview(DISCORD_LABEL) {
        wv.eval("window.location.reload()")
            .map_err(|e| format!("Error recargando Discord: {}", e))?;
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub fn discord_is_mounted(app: AppHandle) -> bool {
    app.get_webview(DISCORD_LABEL).is_some()
}

#[cfg(test)]
mod tests {
    use super::parse_discord_unread;

    #[test]
    fn test_parse_discord_unread() {
        assert_eq!(parse_discord_unread("(3) Discord | #general"), (3, true));
        assert_eq!(parse_discord_unread("• Discord | Mensajes directos"), (0, true));
        assert_eq!(parse_discord_unread("Discord | Amigos"), (0, false));
    }
}
