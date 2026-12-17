use std::sync::atomic::{AtomicIsize, Ordering};
use tauri::webview::{
    Color, NewWindowResponse, PageLoadEvent, PermissionKind, PermissionResponse, WebviewBuilder,
};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Rect, Size, Webview,
    WebviewUrl,
};

pub const WEB_LABELS: [&str; 3] = ["web-tab-0", "web-tab-1", "web-tab-2"];
static ACTIVE_WEB_TAB: AtomicIsize = AtomicIsize::new(-1);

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

fn label_for_tab(tab_id: usize) -> Result<&'static str, String> {
    WEB_LABELS
        .get(tab_id)
        .copied()
        .ok_or_else(|| format!("Pestaña web inválida: {tab_id}"))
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
        "window.__SP_WEB_HIDDEN = false; try { if (document.documentElement) document.documentElement.classList.remove('sp-web-hidden'); document.dispatchEvent(new Event('visibilitychange')); } catch (_) {}"
    };
    let _ = wv.eval(js);
}

fn apply_active_web_tab(app: &AppHandle, active: Option<(usize, Rect)>) {
    let next_active = active.map(|(idx, _)| idx as isize).unwrap_or(-1);
    let prev = ACTIVE_WEB_TAB.swap(next_active, Ordering::SeqCst);
    if next_active != prev {
        if next_active >= 0 {
            crate::append_app_log("WEB", &format!("tab_show tab={next_active} prev={prev}"));
        } else {
            crate::append_app_log("WEB", &format!("hide_all prev={prev}"));
        }
    }

    for (idx, lbl) in WEB_LABELS.iter().enumerate() {
        let Some(wv) = app.get_webview(lbl) else {
            continue;
        };
        if let Some((active_idx, ref rect)) = active {
            if idx == active_idx {
                let _ = wv.set_bounds(Rect {
                    position: rect.position,
                    size: rect.size,
                });
                let _ = wv.show();
                crate::core::webview_host::set_webview_memory_low(&wv, false);
                set_web_page_hidden(&wv, false);
                continue;
            }
        }
        let _ = wv.hide();
        set_web_page_hidden(&wv, true);
        crate::core::webview_host::set_webview_memory_low(&wv, true);
    }

    if active.is_some() {
        crate::core::webview_host::sync_zorder_for_app(app);
    } else if prev >= 0 {
        focus_main_webview(app);
        crate::core::sys_metrics::schedule_trim_memory_delayed(1500);
    }
}

pub fn set_all_web_memory_low(app: &AppHandle, low: bool) {
    for lbl in WEB_LABELS {
        if let Some(wv) = app.get_webview(lbl) {
            crate::core::webview_host::set_webview_memory_low(&wv, low);
        }
    }
}

pub fn restore_active_web_memory(app: &AppHandle) {
    let idx = ACTIVE_WEB_TAB.load(Ordering::SeqCst);
    if idx >= 0 {
        if let Some(lbl) = WEB_LABELS.get(idx as usize) {
            if let Some(wv) = app.get_webview(lbl) {
                crate::core::webview_host::set_webview_memory_low(&wv, false);
            }
        }
    }
}

pub fn close_web(app: &AppHandle) {
    for lbl in WEB_LABELS {
        if let Some(wv) = app.get_webview(lbl) {
            let _ = wv.close();
        }
    }
    ACTIVE_WEB_TAB.store(-1, Ordering::SeqCst);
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

fn make_rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect {
        position: Position::Logical(LogicalPosition::new(x.max(0.0), y.max(0.0))),
        size: Size::Logical(LogicalSize::new(width.max(100.0), height.max(100.0))),
    }
}

#[tauri::command]
pub async fn web_open(
    app: AppHandle,
    tab_id: usize,
    url: Option<String>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<bool, String> {
    let label = label_for_tab(tab_id)?;
    let px = x.max(0.0);
    let py = y.max(0.0);
    let pw = width.max(100.0);
    let ph = height.max(100.0);
    let has_explicit_url = url.as_ref().map(|s| !s.trim().is_empty()).unwrap_or(false);
    let parsed_url = parse_target_url(url)?;
    let rect = make_rect(px, py, pw, ph);

    if let Some(existing) = app.get_webview(label) {
        if has_explicit_url {
            crate::core::webview_host::set_webview_memory_low(&existing, false);
            let _ = existing.eval("try{window.stop();}catch(_){}");
            let _ = existing.navigate(parsed_url);
        }
        if visible {
            apply_active_web_tab(&app, Some((tab_id, rect)));
        } else if ACTIVE_WEB_TAB.load(Ordering::SeqCst) == tab_id as isize {
            apply_active_web_tab(&app, None);
        } else {
            let _ = existing.hide();
            set_web_page_hidden(&existing, true);
            crate::core::webview_host::set_webview_memory_low(&existing, true);
        }
        return Ok(true);
    }

    let app_clone = app.clone();
    if visible {
        apply_active_web_tab(&app_clone, None);
    }
    tokio::task::spawn_blocking(move || -> Result<bool, String> {
        let win = app_clone
            .get_window("main")
            .ok_or_else(|| "Ventana principal no encontrada".to_string())?;

        let app_nav = app_clone.clone();
        let app_nw = app_clone.clone();
        let app_pl = app_clone.clone();
        // Sin data_directory separado, WebView2 reutiliza el mismo Browser, GPU y red de "main".
        let builder = WebviewBuilder::new(label, WebviewUrl::External(parsed_url))
            .user_agent(WEB_USER_AGENT)
            .background_color(Color(11, 12, 14, 255))
            .initialization_script(WEB_INIT_SCRIPT)
            .on_page_load(move |_wv, payload| {
                let loading = matches!(payload.event(), PageLoadEvent::Started);
                let _ = app_pl.emit(
                    "web-loading",
                    serde_json::json!({ "tabId": tab_id, "loading": loading }),
                );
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
                                serde_json::json!({
                                    "tabId": tab_id,
                                    "url": meta_url,
                                    "title": meta_title
                                }),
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
                        serde_json::json!({ "tabId": tab_id, "url": nav_url.as_str() }),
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
                    if let Some(wv) = app_nw.get_webview(label) {
                        crate::core::webview_host::set_webview_memory_low(&wv, false);
                        let _ = wv.eval("try{window.stop();}catch(_){}");
                        let _ = wv.navigate(new_url);
                    }
                }
                NewWindowResponse::Deny
            });

        let _child = win
            .add_child(
                builder,
                LogicalPosition::new(px, py),
                LogicalSize::new(pw, ph),
            )
            .map_err(|e| {
                crate::append_app_log("WEB", &format!("mount tab={tab_id} err={e}"));
                format!("No se pudo montar Web: {}", e)
            })?;
        crate::append_app_log("WEB", &format!("mounted tab={tab_id} visible={visible}"));

        if visible {
            apply_active_web_tab(&app_clone, Some((tab_id, make_rect(px, py, pw, ph))));
        } else {
            if let Some(wv) = app_clone.get_webview(label) {
                let _ = wv.hide();
                set_web_page_hidden(&wv, true);
                crate::core::webview_host::set_webview_memory_low(&wv, true);
            }
        }
        Ok(true)
    })
    .await
    .map_err(|e| format!("Error montando Web: {}", e))?
}

#[tauri::command]
pub async fn web_navigate(app: AppHandle, tab_id: usize, url: String) -> Result<bool, String> {
    let label = label_for_tab(tab_id)?;
    let parsed_url = parse_target_url(Some(url))?;
    if let Some(wv) = app.get_webview(label) {
        crate::core::webview_host::set_webview_memory_low(&wv, false);
        let _ = wv.eval("try{window.stop();}catch(_){}");
        wv.navigate(parsed_url)
            .map_err(|e| format!("Error navegando: {}", e))?;
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub fn web_set_bounds(
    app: AppHandle,
    tab_id: usize,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<bool, String> {
    let label = label_for_tab(tab_id)?;
    if app.get_webview(label).is_none() {
        return Ok(false);
    }
    if visible && width > 40.0 && height > 40.0 {
        apply_active_web_tab(&app, Some((tab_id, make_rect(x, y, width, height))));
    } else if ACTIVE_WEB_TAB.load(Ordering::SeqCst) == tab_id as isize {
        apply_active_web_tab(&app, None);
    }
    Ok(true)
}

#[tauri::command]
pub fn web_hide_all(app: AppHandle) -> Result<bool, String> {
    apply_active_web_tab(&app, None);
    Ok(true)
}

#[derive(Copy, Clone)]
enum WebNavAction {
    Back,
    Forward,
    Reload,
}

fn dispatch_web_nav(app: &AppHandle, tab_id: usize, op: WebNavAction) -> Result<bool, String> {
    let label = label_for_tab(tab_id)?;
    let Some(wv) = app.get_webview(label) else {
        return Ok(false);
    };
    let op_name = match op {
        WebNavAction::Back => "back",
        WebNavAction::Forward => "forward",
        WebNavAction::Reload => "reload",
    };
    crate::append_app_log("WEB", &format!("nav_{op_name} tab={tab_id}"));
    crate::core::webview_host::set_webview_memory_low(&wv, false);
    #[cfg(target_os = "windows")]
    {
        let wv_native = wv.clone();
        let js_fallback = match op {
            WebNavAction::Back => "window.history.back()",
            WebNavAction::Forward => "window.history.forward()",
            WebNavAction::Reload => "window.location.reload()",
        };
        let _ = wv.with_webview(move |pw| unsafe {
            let ok = pw
                .controller()
                .CoreWebView2()
                .and_then(|core| match op {
                    WebNavAction::Back => core.GoBack(),
                    WebNavAction::Forward => core.GoForward(),
                    WebNavAction::Reload => core.Reload(),
                })
                .is_ok();
            if !ok {
                crate::append_app_log("WEB", &format!("native_{op_name}_fallback tab={tab_id}"));
                let _ = wv_native.eval(js_fallback);
            }
        });
        return Ok(true);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let js = match op {
            WebNavAction::Back => "window.history.back()",
            WebNavAction::Forward => "window.history.forward()",
            WebNavAction::Reload => "window.location.reload()",
        };
        wv.eval(js)
            .map_err(|e| format!("Error en navegación Web: {}", e))?;
        Ok(true)
    }
}

#[tauri::command]
pub async fn web_back(app: AppHandle, tab_id: usize) -> Result<bool, String> {
    dispatch_web_nav(&app, tab_id, WebNavAction::Back)
}

#[tauri::command]
pub async fn web_forward(app: AppHandle, tab_id: usize) -> Result<bool, String> {
    dispatch_web_nav(&app, tab_id, WebNavAction::Forward)
}

#[tauri::command]
pub async fn web_reload(app: AppHandle, tab_id: usize) -> Result<bool, String> {
    dispatch_web_nav(&app, tab_id, WebNavAction::Reload)
}

#[tauri::command]
pub async fn web_close_tab(app: AppHandle, tab_id: usize) -> Result<bool, String> {
    let label = label_for_tab(tab_id)?;
    crate::append_app_log("WEB", &format!("close_tab tab={tab_id}"));
    if let Some(wv) = app.get_webview(label) {
        wv.close()
            .map_err(|e| format!("Error cerrando pestaña web: {}", e))?;
    }
    if ACTIVE_WEB_TAB.compare_exchange(
        tab_id as isize,
        -1,
        Ordering::SeqCst,
        Ordering::SeqCst,
    ).is_ok()
    {
        focus_main_webview(&app);
        crate::core::sys_metrics::schedule_trim_memory_delayed(1500);
    }
    Ok(true)
}

#[tauri::command]
pub async fn web_hibernate(app: AppHandle) -> Result<bool, String> {
    crate::append_app_log("WEB", "hibernate");
    for lbl in WEB_LABELS {
        if let Some(wv) = app.get_webview(lbl) {
            wv.close()
                .map_err(|e| format!("Error cerrando Web: {}", e))?;
        }
    }
    if ACTIVE_WEB_TAB.swap(-1, Ordering::SeqCst) >= 0 {
        focus_main_webview(&app);
    }
    crate::core::sys_metrics::schedule_trim_memory_delayed(1500);
    Ok(true)
}

#[tauri::command]
pub fn web_is_mounted(app: AppHandle, tab_id: usize) -> bool {
    label_for_tab(tab_id)
        .ok()
        .and_then(|lbl| app.get_webview(lbl))
        .is_some()
}
