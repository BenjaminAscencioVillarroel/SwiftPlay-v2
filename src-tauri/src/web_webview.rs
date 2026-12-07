use std::sync::atomic::{AtomicBool, Ordering};
use tauri::webview::{Color, NewWindowResponse, PageLoadEvent, PermissionKind, PermissionResponse, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Rect, Size, Webview, WebviewUrl};

pub const WEB_LABEL: &str = "web-child";
static WEB_VISIBLE: AtomicBool = AtomicBool::new(false);

const DEFAULT_WEB_URL: &str = "https://www.google.com/";
const WEB_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";

const WEB_INIT_SCRIPT: &str = r#"
(function() {
  try {
    if (window.self !== window.top) return;
    if (window.__SP_WEB_INIT) return;
    window.__SP_WEB_INIT = true;
    window.__SP_WEB_HIDDEN = false;

    const style = document.createElement('style');
    style.textContent = `
      ::-webkit-scrollbar { width: 7px; height: 7px; }
      ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.16); border-radius: 4px; }
      ::-webkit-scrollbar-track { background: transparent; }
      html.sp-web-hidden *, html.sp-web-hidden *::before, html.sp-web-hidden *::after {
        animation-play-state: paused !important;
        transition: none !important;
      }
    `;
    const inject = () => {
      if (document.head && !style.parentNode) document.head.appendChild(style);
    };
    inject();
    document.addEventListener('DOMContentLoaded', inject, { once: true });

    try {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => (window.__SP_WEB_HIDDEN ? 'hidden' : 'visible')
      });
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => Boolean(window.__SP_WEB_HIDDEN)
      });
    } catch (_) {}

    let lastMetaUrl = '';
    let metaTimer = null;
    const sendMeta = () => {
      try {
        const href = String(window.location.href || '');
        if (!href || (!href.startsWith('http://') && !href.startsWith('https://')) || href.startsWith('https://swiftplay.local/')) return;
        const cleanUrl = href.split('#')[0];
        if (cleanUrl === lastMetaUrl) return;
        lastMetaUrl = cleanUrl;
        const title = String(document.title || '').trim();
        const ping = 'https://swiftplay.local/web-meta?url=' + encodeURIComponent(href) + '&title=' + encodeURIComponent(title);
        window.location.href = ping;
      } catch (_) {}
    };
    const scheduleMeta = (delay = 150) => {
      if (metaTimer) clearTimeout(metaTimer);
      metaTimer = setTimeout(sendMeta, delay);
    };

    const origPushState = history.pushState;
    if (typeof origPushState === 'function') {
      history.pushState = function() {
        const ret = origPushState.apply(this, arguments);
        scheduleMeta(80);
        return ret;
      };
    }
    window.addEventListener('popstate', () => scheduleMeta(80));
    window.addEventListener('load', () => scheduleMeta(180));

    const emitKey = (keyName) => {
      try {
        window.location.href = 'https://swiftplay.local/key/' + encodeURIComponent(keyName) + '?n=' + Date.now();
      } catch (_) {}
    };

    window.addEventListener('keydown', function(e) {
      try {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        const code = e.code || '';
        if (code === 'MediaPlayPause') {
          e.preventDefault();
          emitKey('MediaPlayPause');
        }
      } catch (_) {}
    }, true);
  } catch (_) {}
})();
"#;

pub fn is_web_visible() -> bool {
    WEB_VISIBLE.load(Ordering::SeqCst)
}

fn focus_main_webview(app: &AppHandle) {
    if let Some(main_wv) = app.get_webview("main") {
        let _ = main_wv.set_focus();
    }
}

fn set_web_page_hidden(wv: &Webview, hidden: bool) {
    let js = if hidden {
        "window.__SP_WEB_HIDDEN = true; try { if (document.documentElement) document.documentElement.classList.add('sp-web-hidden'); window.dispatchEvent(new Event('blur')); document.dispatchEvent(new Event('visibilitychange')); } catch (_) {}"
    } else {
        "window.__SP_WEB_HIDDEN = false; try { if (document.documentElement) document.documentElement.classList.remove('sp-web-hidden'); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); } catch (_) {}"
    };
    let _ = wv.eval(js);
}

fn apply_web_visibility(app: &AppHandle, wv: &Webview, visible: bool) {
    if visible {
        WEB_VISIBLE.store(true, Ordering::SeqCst);
        let _ = wv.show();
        crate::discord_webview::sync_zorder_for_app(app);
        crate::set_webview_memory_low(wv, false);
        set_web_page_hidden(wv, false);
        let _ = wv.set_focus();
    } else {
        let _ = wv.hide();
        if WEB_VISIBLE.swap(false, Ordering::SeqCst) {
            focus_main_webview(app);
        }
        set_web_page_hidden(wv, true);
        crate::set_webview_memory_low(wv, true);
        crate::sys_metrics::schedule_trim_memory_delayed(1500);
    }
}

pub fn close_web(app: &AppHandle) {
    if let Some(wv) = app.get_webview(WEB_LABEL) {
        let _ = wv.close();
    }
    WEB_VISIBLE.store(false, Ordering::SeqCst);
}

fn parse_target_url(raw: Option<String>) -> Result<tauri::Url, String> {
    let candidate = raw
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_WEB_URL.to_string());
    let parsed: tauri::Url = candidate
        .parse()
        .map_err(|e| format!("URL inválida: {}", e))?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed),
        other => Err(format!("Esquema no permitido: {}", other)),
    }
}

#[tauri::command]
pub async fn web_open(
    app: AppHandle,
    url: Option<String>,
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
    let has_explicit_url = url.as_ref().map(|s| !s.trim().is_empty()).unwrap_or(false);
    let parsed_url = parse_target_url(url)?;

    if let Some(existing) = app.get_webview(WEB_LABEL) {
        let _ = existing.set_bounds(Rect {
            position: Position::Logical(LogicalPosition::new(px, py)),
            size: Size::Logical(LogicalSize::new(pw, ph)),
        });
        if has_explicit_url {
            crate::set_webview_memory_low(&existing, false);
            let _ = existing.eval("try{window.stop();}catch(_){}");
            let _ = existing.navigate(parsed_url);
        }
        apply_web_visibility(&app, &existing, visible);
        return Ok(true);
    }

    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || -> Result<bool, String> {
        let win = app_clone
            .get_window("main")
            .ok_or_else(|| "Ventana principal no encontrada".to_string())?;

        let app_nav = app_clone.clone();
        let app_nw = app_clone.clone();
        let app_pl = app_clone.clone();
        // Sin data_directory separado, WebView2 reutiliza el mismo Browser, GPU y red de "main".
        let builder = WebviewBuilder::new(WEB_LABEL, WebviewUrl::External(parsed_url))
            .user_agent(WEB_USER_AGENT)
            .background_color(Color(11, 12, 14, 255))
            .initialization_script(WEB_INIT_SCRIPT)
            .on_page_load(move |wv, payload| {
                match payload.event() {
                    PageLoadEvent::Started => {
                        let _ = app_pl.emit("web-loading", serde_json::json!({ "loading": true }));
                    }
                    PageLoadEvent::Finished => {
                        if WEB_VISIBLE.load(Ordering::SeqCst) {
                            let _ = wv.show();
                            crate::discord_webview::sync_zorder_for_app(&app_pl);
                        }
                        let _ = app_pl.emit("web-loading", serde_json::json!({ "loading": false }));
                    }
                }
            })
            .on_navigation(move |nav_url| {
                if nav_url.host_str() == Some("swiftplay.local") {
                    if nav_url.path() == "/web-meta" {
                        let mut meta_url = String::new();
                        let mut meta_title = String::new();
                        for (k, v) in nav_url.query_pairs() {
                            if k == "url" {
                                meta_url = v.into_owned();
                            } else if k == "title" {
                                meta_title = v.into_owned();
                            }
                        }
                        if meta_url.starts_with("http://") || meta_url.starts_with("https://") {
                            let _ = app_nav.emit(
                                "web-meta",
                                serde_json::json!({ "url": meta_url, "title": meta_title }),
                            );
                        }
                        return false;
                    }
                    if let Some(rest) = nav_url.path().strip_prefix("/key/") {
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
                if matches!(nav_url.scheme(), "http" | "https") {
                    let _ = app_nav.emit(
                        "web-nav",
                        serde_json::json!({ "url": nav_url.as_str() }),
                    );
                }
                true
            })
            .on_permission_request(|_wv, kind| match kind {
                PermissionKind::Microphone
                | PermissionKind::Camera
                | PermissionKind::ClipboardRead => PermissionResponse::Allow,
                _ => PermissionResponse::Default,
            })
            .on_new_window(move |new_url, _features| {
                let host = new_url.host_str().unwrap_or("").to_lowercase();
                let is_oauth = host == "accounts.google.com"
                    || host == "appleid.apple.com"
                    || host == "login.live.com"
                    || host == "github.com"
                    || host == "api.twitter.com"
                    || host.ends_with(".auth0.com");
                if is_oauth {
                    return NewWindowResponse::Allow;
                }
                if matches!(new_url.scheme(), "http" | "https") {
                    if let Some(wv) = app_nw.get_webview(WEB_LABEL) {
                        crate::set_webview_memory_low(&wv, false);
                        let _ = wv.eval("try{window.stop();}catch(_){}");
                        let _ = wv.navigate(new_url);
                    }
                }
                NewWindowResponse::Deny
            });

        let child = win
            .add_child(
                builder,
                LogicalPosition::new(px, py),
                LogicalSize::new(pw, ph),
            )
            .map_err(|e| format!("No se pudo montar Web: {}", e))?;

        if visible {
            let _ = child.set_bounds(Rect {
                position: Position::Logical(LogicalPosition::new(px, py)),
                size: Size::Logical(LogicalSize::new(pw, ph)),
            });
        }
        apply_web_visibility(&app_clone, &child, visible);
        Ok(true)
    })
    .await
    .map_err(|e| format!("Error montando Web: {}", e))?
}

#[tauri::command]
pub async fn web_navigate(app: AppHandle, url: String) -> Result<bool, String> {
    let parsed_url = parse_target_url(Some(url))?;
    if let Some(wv) = app.get_webview(WEB_LABEL) {
        crate::set_webview_memory_low(&wv, false);
        let _ = wv.eval("try{window.stop();}catch(_){}");
        let _ = wv.hide();
        wv.navigate(parsed_url)
            .map_err(|e| format!("Error navegando: {}", e))?;
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub async fn web_set_bounds(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<bool, String> {
    let Some(wv) = app.get_webview(WEB_LABEL) else {
        return Ok(false);
    };
    if visible && width > 40.0 && height > 40.0 {
        let _ = wv.set_bounds(Rect {
            position: Position::Logical(LogicalPosition::new(x.max(0.0), y.max(0.0))),
            size: Size::Logical(LogicalSize::new(width.max(100.0), height.max(100.0))),
        });
        apply_web_visibility(&app, &wv, true);
    } else {
        apply_web_visibility(&app, &wv, false);
    }
    Ok(true)
}

#[tauri::command]
pub async fn web_back(app: AppHandle) -> Result<bool, String> {
    if let Some(wv) = app.get_webview(WEB_LABEL) {
        wv.eval("window.history.back()")
            .map_err(|e| format!("Error retrocediendo: {}", e))?;
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub async fn web_forward(app: AppHandle) -> Result<bool, String> {
    if let Some(wv) = app.get_webview(WEB_LABEL) {
        wv.eval("window.history.forward()")
            .map_err(|e| format!("Error avanzando: {}", e))?;
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub async fn web_reload(app: AppHandle) -> Result<bool, String> {
    if let Some(wv) = app.get_webview(WEB_LABEL) {
        wv.eval("window.location.reload()")
            .map_err(|e| format!("Error recargando Web: {}", e))?;
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub async fn web_hibernate(app: AppHandle) -> Result<bool, String> {
    if let Some(wv) = app.get_webview(WEB_LABEL) {
        wv.close()
            .map_err(|e| format!("Error cerrando Web: {}", e))?;
    }
    if WEB_VISIBLE.swap(false, Ordering::SeqCst) {
        focus_main_webview(&app);
    }
    Ok(true)
}

#[tauri::command]
pub fn web_is_mounted(app: AppHandle) -> bool {
    app.get_webview(WEB_LABEL).is_some()
}
