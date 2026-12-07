use std::sync::atomic::{AtomicBool, Ordering};
use tauri::webview::{Color, NewWindowResponse, PermissionKind, PermissionResponse, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Rect, Size, WebviewUrl};

pub const GEMINI_LABEL: &str = "gemini-child";
static GEMINI_VISIBLE: AtomicBool = AtomicBool::new(false);

const GEMINI_URL: &str = "https://gemini.google.com/app";
const GEMINI_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";

const GEMINI_INIT_SCRIPT: &str = r#"
(function() {
  try {
    if (window.__SP_GM_INIT) return;
    window.__SP_GM_INIT = true;
    const style = document.createElement('style');
    style.textContent = `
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

fn focus_main_webview(app: &AppHandle) {
    if let Some(main_wv) = app.get_webview("main") {
        let _ = main_wv.set_focus();
    } else if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.set_focus();
    }
}

fn open_url_external(url: &str) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = std::process::Command::new("cmd.exe")
            .args(["/C", "start", "", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
}

pub fn is_gemini_visible() -> bool {
    GEMINI_VISIBLE.load(Ordering::SeqCst)
}

pub fn close_gemini(app: &AppHandle) {
    GEMINI_VISIBLE.store(false, Ordering::SeqCst);
    if let Some(wv) = app.get_webview(GEMINI_LABEL) {
        let _ = wv.close();
    }
}

#[tauri::command]
pub async fn gemini_open(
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

    if let Some(existing) = app.get_webview(GEMINI_LABEL) {
        let _ = existing.set_bounds(Rect {
            position: Position::Logical(LogicalPosition::new(px, py)),
            size: Size::Logical(LogicalSize::new(pw, ph)),
        });
        if visible {
            GEMINI_VISIBLE.store(true, Ordering::SeqCst);
            let _ = existing.show();
            crate::discord_webview::sync_zorder_for_app(&app);
            crate::set_webview_memory_low(&existing, false);
        } else {
            let _ = existing.hide();
            if GEMINI_VISIBLE.swap(false, Ordering::SeqCst) {
                focus_main_webview(&app);
            }
            crate::set_webview_memory_low(&existing, true);
            crate::sys_metrics::schedule_trim_memory_delayed(1500);
        }
        return Ok(true);
    }

    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || -> Result<bool, String> {
        let win = app_clone
            .get_window("main")
            .ok_or_else(|| "Ventana principal no encontrada".to_string())?;
        let parsed_url: tauri::Url = GEMINI_URL
            .parse()
            .map_err(|e| format!("URL inválida: {}", e))?;

        let app_nav = app_clone.clone();
        // Sin data_directory separado, WebView2 reutiliza el mismo Browser, GPU y red de "main".
        let builder = WebviewBuilder::new(GEMINI_LABEL, WebviewUrl::External(parsed_url))
            .user_agent(GEMINI_USER_AGENT)
            .background_color(Color(11, 12, 14, 255))
            .initialization_script(GEMINI_INIT_SCRIPT)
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
                PermissionKind::Microphone | PermissionKind::Camera => PermissionResponse::Allow,
                _ => PermissionResponse::Default,
            })
            .on_new_window(|url, _features| {
                let host = url.host_str().unwrap_or("").to_lowercase();
                let is_google_auth = host == "gemini.google.com"
                    || host == "accounts.google.com"
                    || host == "accounts.youtube.com"
                    || host == "google.com"
                    || host.ends_with(".google.com")
                    || host.ends_with(".gstatic.com")
                    || host.ends_with(".googleusercontent.com");
                if is_google_auth {
                    NewWindowResponse::Allow
                } else {
                    if url.scheme() == "http" || url.scheme() == "https" {
                        open_url_external(url.as_str());
                    }
                    NewWindowResponse::Deny
                }
            });

        let child = win
            .add_child(
                builder,
                LogicalPosition::new(px, py),
                LogicalSize::new(pw, ph),
            )
            .map_err(|e| format!("No se pudo montar Gemini WebView: {}", e))?;

        if visible {
            GEMINI_VISIBLE.store(true, Ordering::SeqCst);
            let _ = child.show();
            let _ = child.set_bounds(Rect {
                position: Position::Logical(LogicalPosition::new(px, py)),
                size: Size::Logical(LogicalSize::new(pw, ph)),
            });
            crate::discord_webview::sync_zorder_for_app(&app_clone);
            crate::set_webview_memory_low(&child, false);
        } else {
            GEMINI_VISIBLE.store(false, Ordering::SeqCst);
            let _ = child.hide();
            crate::set_webview_memory_low(&child, true);
            crate::sys_metrics::schedule_trim_memory_delayed(1500);
        }
        Ok(true)
    })
    .await
    .map_err(|e| format!("Error montando Gemini WebView: {}", e))?
}

#[tauri::command]
pub async fn gemini_set_bounds(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<bool, String> {
    let Some(wv) = app.get_webview(GEMINI_LABEL) else {
        return Ok(false);
    };
    if visible && width > 40.0 && height > 40.0 {
        GEMINI_VISIBLE.store(true, Ordering::SeqCst);
        let _ = wv.set_bounds(Rect {
            position: Position::Logical(LogicalPosition::new(x.max(0.0), y.max(0.0))),
            size: Size::Logical(LogicalSize::new(width.max(100.0), height.max(100.0))),
        });
        let _ = wv.show();
        crate::discord_webview::sync_zorder_for_app(&app);
        crate::set_webview_memory_low(&wv, false);
    } else {
        let _ = wv.hide();
        if GEMINI_VISIBLE.swap(false, Ordering::SeqCst) {
            focus_main_webview(&app);
        }
        crate::set_webview_memory_low(&wv, true);
        crate::sys_metrics::schedule_trim_memory_delayed(1500);
    }
    Ok(true)
}

#[tauri::command]
pub async fn gemini_hibernate(app: AppHandle) -> Result<bool, String> {
    if let Some(wv) = app.get_webview(GEMINI_LABEL) {
        wv.close()
            .map_err(|e| format!("Error cerrando Gemini: {}", e))?;
    }
    if GEMINI_VISIBLE.swap(false, Ordering::SeqCst) {
        focus_main_webview(&app);
    }
    Ok(true)
}

#[tauri::command]
pub async fn gemini_reload(app: AppHandle) -> Result<bool, String> {
    if let Some(wv) = app.get_webview(GEMINI_LABEL) {
        wv.eval("window.location.reload()")
            .map_err(|e| format!("Error recargando Gemini: {}", e))?;
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub fn gemini_is_mounted(app: AppHandle) -> bool {
    app.get_webview(GEMINI_LABEL).is_some()
}
