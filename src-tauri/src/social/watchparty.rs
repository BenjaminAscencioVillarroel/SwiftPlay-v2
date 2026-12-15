use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::Message;
use url::Url;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct WpConnectConfig {
    pub relay_url: String,
    pub code: String,
    pub secret: String,
    pub username: String,
    pub name: String,
    pub avatar_url: String,
    pub friends: Vec<String>,
    pub allow_guest_control: bool,
    pub music: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct WpAuthResponse {
    pub ok: bool,
    pub username: String,
    pub code: String,
    pub token: String,
    pub friends: Vec<String>,
    pub error: String,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct WpStatusPayload {
    pub connected: bool,
    pub connecting: bool,
    pub code: String,
    pub error: String,
}

struct WpRuntime {
    tx: Option<mpsc::UnboundedSender<String>>,
    stop_flag: Option<Arc<AtomicBool>>,
    status: WpStatusPayload,
    config: WpConnectConfig,
    active_party_host: Option<String>,
}

static WP_RUNTIME: OnceLock<Mutex<WpRuntime>> = OnceLock::new();
static WP_TOKIO_RT: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
static WP_CONNECT_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn wp_tokio_rt() -> &'static tokio::runtime::Runtime {
    WP_TOKIO_RT.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("wp-relay-rt")
            .enable_all()
            .build()
            .expect("watchparty tokio runtime")
    })
}

fn wp_state() -> &'static Mutex<WpRuntime> {
    WP_RUNTIME.get_or_init(|| {
        Mutex::new(WpRuntime {
            tx: None,
            stop_flag: None,
            status: WpStatusPayload::default(),
            config: WpConnectConfig::default(),
            active_party_host: None,
        })
    })
}

pub fn normalize_relay_ws_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Ingresa la URL del servidor WatchParty.".to_string());
    }
    let with_scheme = if trimmed.starts_with("https://") {
        format!("wss://{}", &trimmed["https://".len()..])
    } else if trimmed.starts_with("http://") {
        format!("ws://{}", &trimmed["http://".len()..])
    } else if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("wss://{trimmed}")
    };

    let mut parsed = Url::parse(&with_scheme).map_err(|e| format!("URL inválida: {e}"))?;
    let scheme = parsed.scheme().to_ascii_lowercase();
    if scheme != "ws" && scheme != "wss" {
        let _ = parsed.set_scheme("wss");
    }
    let path = parsed.path().trim_end_matches('/');
    if path.is_empty() {
        parsed.set_path("/ws");
    } else {
        let new_path = path.to_string();
        parsed.set_path(&new_path);
    }
    parsed.set_query(None);
    parsed.set_fragment(None);
    Ok(parsed.to_string())
}

pub fn normalize_relay_http_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Ingresa la URL del servidor WatchParty.".to_string());
    }
    let with_scheme = if trimmed.starts_with("wss://") {
        format!("https://{}", &trimmed["wss://".len()..])
    } else if trimmed.starts_with("ws://") {
        format!("http://{}", &trimmed["ws://".len()..])
    } else if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };

    let mut parsed = Url::parse(&with_scheme).map_err(|e| format!("URL inválida: {e}"))?;
    let scheme = parsed.scheme().to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        let _ = parsed.set_scheme("https");
    }
    let without_ws = {
        let trimmed_path = parsed.path().trim_end_matches('/');
        trimmed_path
            .strip_suffix("/ws")
            .unwrap_or(trimmed_path)
            .trim_end_matches('/')
            .to_string()
    };
    parsed.set_path(&without_ws);
    parsed.set_query(None);
    parsed.set_fragment(None);
    Ok(parsed.to_string().trim_end_matches('/').to_string())
}

fn build_ws_connect_url(
    relay_url: &str,
    code: &str,
    secret: &str,
    username: Option<&str>,
) -> Result<String, String> {
    let base = normalize_relay_ws_url(relay_url)?;
    let mut parsed = Url::parse(&base).map_err(|e| format!("URL inválida: {e}"))?;
    if let Some(u) = username.map(str::trim).filter(|s| !s.is_empty()) {
        parsed
            .query_pairs_mut()
            .append_pair("user", u)
            .append_pair("token", secret.trim());
    } else {
        parsed
            .query_pairs_mut()
            .append_pair("code", &code.trim().to_ascii_uppercase())
            .append_pair("secret", secret.trim());
    }
    Ok(parsed.to_string())
}

fn emit_status(app: &AppHandle, connected: bool, connecting: bool, code: String, error: String) {
    let payload = WpStatusPayload {
        connected,
        connecting,
        code,
        error,
    };
    let should_emit = if let Ok(mut rt) = wp_state().lock() {
        let same = rt.status.connected == payload.connected
            && rt.status.connecting == payload.connecting
            && rt.status.code == payload.code
            && rt.status.error == payload.error;
        rt.status = payload.clone();
        !same
    } else {
        true
    };
    if should_emit {
        let _ = app.emit("wp-status", &payload);
    }
}

fn send_json(msg: Value) -> bool {
    let txt = match serde_json::to_string(&msg) {
        Ok(s) => s,
        Err(_) => return false,
    };
    if let Ok(rt) = wp_state().lock() {
        if let Some(ref tx) = rt.tx {
            return tx.send(txt).is_ok();
        }
    }
    false
}

fn sanitize_code(raw: &str) -> String {
    raw.trim()
        .to_ascii_uppercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(24)
        .collect()
}

fn is_valid_wp_username(raw: &str) -> bool {
    let trimmed = raw.trim();
    let len = trimmed.len();
    (3..=20).contains(&len)
        && trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn wp_http_client() -> Result<reqwest::Client, String> {
    crate::ensure_rustls_provider();
    reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| format!("No se pudo inicializar cliente HTTP WatchParty: {e}"))
}

fn format_wp_http_error(status: reqwest::StatusCode, body: &str) -> String {
    if status.as_u16() == 404 {
        return "El servidor WatchParty aún no está actualizado con el sistema de cuentas (404). Despliega watchparty_relay/src/index.js en Cloudflare.".to_string();
    }
    if let Ok(v) = serde_json::from_str::<Value>(body) {
        if let Some(err) = v.get("error").and_then(|x| x.as_str()) {
            let clean = err.trim();
            if !clean.is_empty() {
                return clean.to_string();
            }
        }
    }
    format!("Error del servidor WatchParty ({})", status.as_u16())
}

fn stop_existing_worker() {
    if let Ok(mut rt) = wp_state().lock() {
        if let Some(flag) = rt.stop_flag.take() {
            flag.store(true, Ordering::SeqCst);
        }
        rt.tx = None;
    }
}

pub fn shutdown_watchparty() {
    stop_existing_worker();
}

#[tauri::command]
pub fn wp_get_status() -> WpStatusPayload {
    wp_state()
        .lock()
        .map(|rt| rt.status.clone())
        .unwrap_or_default()
}

#[tauri::command]
pub fn wp_connect(
    app: AppHandle,
    relay_url: String,
    code: String,
    secret: String,
    name: String,
    avatar_url: Option<String>,
    friends: Vec<String>,
    allow_guest_control: bool,
    music: Option<Value>,
    username: Option<String>,
) -> Result<bool, String> {
    let clean_username = username
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(20).collect::<String>())
        .unwrap_or_default();
    if !clean_username.is_empty() && !is_valid_wp_username(&clean_username) {
        return Err("Usuario WatchParty inválido.".to_string());
    }
    let clean_code = if clean_username.is_empty() {
        sanitize_code(&code)
    } else {
        sanitize_code(&clean_username)
    };
    if clean_code.len() < 3 {
        return Err("Código o usuario WatchParty inválido.".to_string());
    }
    let clean_secret = secret.trim().to_string();
    if clean_secret.len() < 16 {
        return Err("Credencial local inválida.".to_string());
    }
    let ws_url_check = build_ws_connect_url(
        &relay_url,
        &clean_code,
        &clean_secret,
        (!clean_username.is_empty()).then_some(clean_username.as_str()),
    )?;
    let _ = ws_url_check;

    let clean_friends: Vec<String> = friends
        .into_iter()
        .map(|f| sanitize_code(&f))
        .filter(|f| f.len() >= 3 && f != &clean_code)
        .collect();

    let cfg = WpConnectConfig {
        relay_url: relay_url.trim().to_string(),
        code: clean_code.clone(),
        secret: clean_secret,
        username: clean_username,
        name: name.trim().chars().take(64).collect(),
        avatar_url: avatar_url.unwrap_or_default().trim().chars().take(512).collect(),
        friends: clean_friends,
        allow_guest_control,
        music,
    };

    let my_gen = WP_CONNECT_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let app_bg = app.clone();
    std::thread::spawn(move || {
        stop_existing_worker();
        if WP_CONNECT_GEN.load(Ordering::SeqCst) != my_gen {
            return;
        }
        crate::ensure_rustls_provider();
        let stop_flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut rt) = wp_state().lock() {
            rt.stop_flag = Some(stop_flag.clone());
            rt.config = cfg;
        }
        wp_tokio_rt().spawn(async move {
            crate::append_app_log("WATCHPARTY", &format!("connect start code={clean_code}"));
            emit_status(&app_bg, false, true, clean_code.clone(), String::new());
            let mut backoff_secs: u64 = 2;
            while !stop_flag.load(Ordering::SeqCst) && WP_CONNECT_GEN.load(Ordering::SeqCst) == my_gen {
                let cur_cfg = {
                    wp_state()
                        .lock()
                        .map(|rt| rt.config.clone())
                        .unwrap_or_default()
                };
                let ws_url = match build_ws_connect_url(
                    &cur_cfg.relay_url,
                    &cur_cfg.code,
                    &cur_cfg.secret,
                    (!cur_cfg.username.is_empty()).then_some(cur_cfg.username.as_str()),
                ) {
                    Ok(u) => u,
                    Err(e) => {
                        crate::append_app_log("WATCHPARTY", &format!("url err={e}"));
                        emit_status(&app_bg, false, false, cur_cfg.code, e);
                        break;
                    }
                };

                emit_status(&app_bg, false, true, cur_cfg.code.clone(), String::new());

                match tokio::time::timeout(Duration::from_secs(12), tokio_tungstenite::connect_async(&ws_url)).await {
                    Ok(Ok((ws_stream, resp))) => {
                        crate::append_app_log("WATCHPARTY", &format!("connected status={}", resp.status()));
                        backoff_secs = 2;
                        let (mut write, mut read) = ws_stream.split();
                        let (tx, mut rx) = mpsc::unbounded_channel::<String>();

                        if let Ok(mut rt) = wp_state().lock() {
                            if stop_flag.load(Ordering::SeqCst)
                                || WP_CONNECT_GEN.load(Ordering::SeqCst) != my_gen
                            {
                                break;
                            }
                            rt.tx = Some(tx.clone());
                        }

                        let hello_cfg = wp_state()
                            .lock()
                            .map(|rt| rt.config.clone())
                            .unwrap_or(cur_cfg.clone());
                        let hello = json!({
                            "type": "hello",
                            "name": if hello_cfg.name.is_empty() { hello_cfg.code.clone() } else { hello_cfg.name.clone() },
                            "avatar_url": hello_cfg.avatar_url,
                            "friends": hello_cfg.friends,
                            "status": "active",
                            "share_enabled": true,
                            "allow_guest_control": hello_cfg.allow_guest_control,
                            "music": hello_cfg.music,
                        });
                        if let Ok(txt) = serde_json::to_string(&hello) {
                            let _ = tx.send(txt);
                        }

                        let rejoin_host = wp_state()
                            .lock()
                            .ok()
                            .and_then(|rt| rt.active_party_host.clone())
                            .filter(|h| !h.is_empty() && h != &hello_cfg.code);
                        if let Some(host_code) = rejoin_host {
                            crate::append_app_log("WATCHPARTY", &format!("auto_rejoin host={host_code}"));
                            if let Ok(txt) = serde_json::to_string(&json!({
                                "type": "join_party",
                                "host_code": host_code,
                                "deck": "music",
                            })) {
                                let _ = tx.send(txt);
                            }
                        }

                        emit_status(&app_bg, true, false, hello_cfg.code.clone(), String::new());

                        let stop_write = stop_flag.clone();
                        let write_task = tokio::spawn(async move {
                            let mut ping_iv = tokio::time::interval(Duration::from_secs(18));
                            ping_iv.tick().await;
                            loop {
                                if stop_write.load(Ordering::SeqCst) {
                                    break;
                                }
                                tokio::select! {
                                    maybe_msg = rx.recv() => {
                                        match maybe_msg {
                                            Some(txt) => {
                                                if write.send(Message::Text(txt.into())).await.is_err() {
                                                    break;
                                                }
                                            }
                                            None => break,
                                        }
                                    }
                                    _ = ping_iv.tick() => {
                                        let ping = r#"{"type":"ping"}"#.to_string();
                                        if write.send(Message::Text(ping.into())).await.is_err() {
                                            break;
                                        }
                                    }
                                }
                            }
                            let _ = write.close().await;
                        });

                        while !stop_flag.load(Ordering::SeqCst) {
                            match tokio::time::timeout(Duration::from_secs(75), read.next()).await {
                                Ok(Some(Ok(Message::Text(txt)))) => {
                                    handle_incoming_msg(&app_bg, txt.as_str());
                                }
                                Ok(Some(Ok(Message::Binary(bin)))) => {
                                    if let Ok(txt) = std::str::from_utf8(&bin) {
                                        handle_incoming_msg(&app_bg, txt);
                                    }
                                }
                                Ok(Some(Ok(Message::Close(_)))) | Ok(None) => {
                                    crate::append_app_log("WATCHPARTY", "ws closed");
                                    break;
                                }
                                Ok(Some(Ok(_))) => {}
                                Ok(Some(Err(e))) => {
                                    crate::append_app_log("WATCHPARTY", &format!("ws read err={e}"));
                                    break;
                                }
                                Err(_) => {
                                    crate::append_app_log("WATCHPARTY", "ws read timeout");
                                    break;
                                }
                            }
                        }

                        write_task.abort();
                        if WP_CONNECT_GEN.load(Ordering::SeqCst) == my_gen {
                            if let Ok(mut rt) = wp_state().lock() {
                                rt.tx = None;
                            }
                        }
                        if stop_flag.load(Ordering::SeqCst)
                            || WP_CONNECT_GEN.load(Ordering::SeqCst) != my_gen
                        {
                            break;
                        }
                        emit_status(
                            &app_bg,
                            false,
                            true,
                            hello_cfg.code,
                            "Reconectando con WatchParty...".to_string(),
                        );
                    }
                    Ok(Err(e)) => {
                        let is_auth_err = matches!(
                            e,
                            tokio_tungstenite::tungstenite::Error::Http(ref resp)
                                if resp.status().as_u16() == 401
                        ) || e.to_string().contains("401");
                        if is_auth_err {
                            crate::append_app_log("WATCHPARTY", &format!("auth expired/invalid err={e}"));
                            if stop_flag.load(Ordering::SeqCst) {
                                break;
                            }
                            let _ = app_bg.emit("wp-auth-expired", json!({ "username": cur_cfg.username, "code": cur_cfg.code }));
                            emit_status(
                                &app_bg,
                                false,
                                false,
                                cur_cfg.code,
                                "Sesión WatchParty inválida o expirada. Inicia sesión de nuevo.".to_string(),
                            );
                            break;
                        }
                        crate::append_app_log("WATCHPARTY", &format!("connect err={e}"));
                        if stop_flag.load(Ordering::SeqCst) {
                            break;
                        }
                        emit_status(
                            &app_bg,
                            false,
                            false,
                            cur_cfg.code,
                            format!("Sin conexión con WatchParty ({e})"),
                        );
                    }
                    Err(_) => {
                        crate::append_app_log("WATCHPARTY", "connect timeout");
                        if stop_flag.load(Ordering::SeqCst) {
                            break;
                        }
                        emit_status(
                            &app_bg,
                            false,
                            false,
                            cur_cfg.code,
                            "Tiempo de espera agotado al conectar con WatchParty.".to_string(),
                        );
                    }
                }

                if stop_flag.load(Ordering::SeqCst) {
                    break;
                }
                tokio::time::sleep(Duration::from_secs(backoff_secs)).await;
                backoff_secs = (backoff_secs * 2).min(12);
            }
        });
    });

    Ok(true)
}

fn handle_incoming_msg(app: &AppHandle, raw: &str) {
    let Ok(v) = serde_json::from_str::<Value>(raw) else {
        return;
    };
    let msg_type = v.get("type").and_then(|x| x.as_str()).unwrap_or("");
    match msg_type {
        "welcome" => {
            let code = wp_state()
                .lock()
                .map(|rt| rt.config.code.clone())
                .unwrap_or_default();
            emit_status(app, true, false, code, String::new());
        }
        "pong" => {}
        "friends_snapshot" => {
            let friends = v.get("friends").cloned().unwrap_or_else(|| json!([]));
            let _ = app.emit("wp-friends", json!({ "friends": friends }));
        }
        "friend_state" | "friend_update" => {
            if let Some(friend) = v.get("friend") {
                let _ = app.emit("wp-friend-update", json!({ "friend": friend }));
            }
        }
        "lookup_result" => {
            let _ = app.emit("wp-lookup-result", v);
        }
        "friend_requests" => {
            let _ = app.emit("wp-friend-requests", v);
        }
        "friend_request_result" => {
            let _ = app.emit("wp-friend-request-result", v);
        }
        "party_state" => {
            let _ = app.emit("wp-party-state", v);
        }
        "party_members" => {
            let host = v.get("host_code").and_then(|x| x.as_str()).unwrap_or("");
            let count = v
                .get("members")
                .and_then(|x| x.as_array())
                .map(|a| a.len())
                .unwrap_or(0);
            crate::append_app_log("WATCHPARTY", &format!("party_members host={host} count={count}"));
            let _ = app.emit("wp-party-members", v);
        }
        "party_notice" => {
            let msg = v.get("message").and_then(|x| x.as_str()).unwrap_or("");
            if !msg.is_empty() {
                let _ = app.emit("wp-notice", json!({ "message": msg }));
            }
        }
        _ => {}
    }
}

#[tauri::command]
pub fn wp_disconnect(app: AppHandle) -> Result<bool, String> {
    let my_gen = WP_CONNECT_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let app_bg = app.clone();
    if let Ok(mut rt) = wp_state().lock() {
        rt.active_party_host = None;
    }
    std::thread::spawn(move || {
        crate::append_app_log("WATCHPARTY", "disconnect");
        stop_existing_worker();
        if WP_CONNECT_GEN.load(Ordering::SeqCst) != my_gen {
            return;
        }
        let code = wp_state()
            .lock()
            .map(|rt| rt.config.code.clone())
            .unwrap_or_default();
        wp_tokio_rt().spawn(async move {
            if WP_CONNECT_GEN.load(Ordering::SeqCst) == my_gen {
                emit_status(&app_bg, false, false, code, String::new());
            }
        });
    });
    Ok(true)
}

#[tauri::command]
pub async fn wp_update_presence(
    name: Option<String>,
    allow_guest_control: Option<bool>,
    music: Option<Value>,
) -> Result<bool, String> {
    let mut payload = serde_json::Map::new();
    payload.insert("type".to_string(), json!("presence"));
    payload.insert("status".to_string(), json!("active"));
    payload.insert("share_enabled".to_string(), json!(true));
    if let Ok(mut rt) = wp_state().lock() {
        if let Some(ref n) = name {
            let clean: String = n.trim().chars().take(64).collect();
            if !clean.is_empty() {
                rt.config.name = clean.clone();
                payload.insert("name".to_string(), json!(clean));
            }
        }
        if let Some(allow) = allow_guest_control {
            rt.config.allow_guest_control = allow;
            payload.insert("allow_guest_control".to_string(), json!(allow));
        }
        if let Some(ref m) = music {
            rt.config.music = Some(m.clone());
            payload.insert("music".to_string(), m.clone());
        } else {
            rt.config.music = None;
            payload.insert("music".to_string(), Value::Null);
        }
    }
    Ok(send_json(Value::Object(payload)))
}

#[tauri::command]
pub async fn wp_set_friends(friends: Vec<String>) -> Result<bool, String> {
    let clean: Vec<String> = {
        let mut rt = wp_state().lock().map_err(|_| "Lock error".to_string())?;
        let own = rt.config.code.clone();
        let list: Vec<String> = friends
            .into_iter()
            .map(|f| sanitize_code(&f))
            .filter(|f| f.len() >= 3 && f != &own)
            .collect();
        rt.config.friends = list.clone();
        list
    };
    Ok(send_json(json!({
        "type": "set_friends",
        "friends": clean,
    })))
}

#[tauri::command]
pub async fn wp_lookup_code(code: String) -> Result<bool, String> {
    let clean = sanitize_code(&code);
    if clean.len() < 3 {
        return Ok(false);
    }
    Ok(send_json(json!({
        "type": "lookup",
        "code": clean,
    })))
}

#[tauri::command]
pub async fn wp_join_music_party(host_code: String) -> Result<bool, String> {
    let clean = sanitize_code(&host_code);
    if clean.len() < 3 {
        return Err("Código o usuario de sala inválido.".to_string());
    }
    if let Ok(mut rt) = wp_state().lock() {
        rt.active_party_host = Some(clean.clone());
    }
    crate::append_app_log("WATCHPARTY", &format!("join_party host={clean}"));
    Ok(send_json(json!({
        "type": "join_party",
        "host_code": clean,
        "deck": "music",
    })))
}

#[tauri::command]
pub async fn wp_leave_music_party() -> Result<bool, String> {
    if let Ok(mut rt) = wp_state().lock() {
        rt.active_party_host = None;
    }
    crate::append_app_log("WATCHPARTY", "leave_party");
    Ok(send_json(json!({
        "type": "leave_party",
        "deck": "music",
    })))
}

#[tauri::command]
pub async fn wp_send_friend_request(to: String) -> Result<bool, String> {
    let clean = sanitize_code(&to);
    if clean.len() < 3 {
        return Err("Usuario inválido.".to_string());
    }
    crate::append_app_log("WATCHPARTY", &format!("send_friend_request to={clean}"));
    Ok(send_json(json!({
        "type": "send_friend_request",
        "to": clean,
    })))
}

#[tauri::command]
pub async fn wp_respond_friend_request(from: String, accept: bool) -> Result<bool, String> {
    let clean = sanitize_code(&from);
    if clean.len() < 3 {
        return Err("Usuario inválido.".to_string());
    }
    crate::append_app_log("WATCHPARTY", &format!("respond_friend_request from={clean} accept={accept}"));
    Ok(send_json(json!({
        "type": "respond_friend_request",
        "from": clean,
        "accept": accept,
    })))
}

#[tauri::command]
pub async fn wp_cancel_friend_request(to: String) -> Result<bool, String> {
    let clean = sanitize_code(&to);
    if clean.len() < 3 {
        return Err("Usuario inválido.".to_string());
    }
    crate::append_app_log("WATCHPARTY", &format!("cancel_friend_request to={clean}"));
    Ok(send_json(json!({
        "type": "cancel_friend_request",
        "to": clean,
    })))
}

#[tauri::command]
pub async fn wp_remove_friend(code: String) -> Result<bool, String> {
    let clean = sanitize_code(&code);
    if clean.len() < 3 {
        return Err("Usuario inválido.".to_string());
    }
    crate::append_app_log("WATCHPARTY", &format!("remove_friend code={clean}"));
    Ok(send_json(json!({
        "type": "remove_friend",
        "code": clean,
    })))
}

#[tauri::command]
pub async fn wp_party_sync(
    host_code: String,
    action: String,
    music: Value,
) -> Result<bool, String> {
    let clean_host = sanitize_code(&host_code);
    if clean_host.len() < 3 {
        return Ok(false);
    }
    if let Ok(mut rt) = wp_state().lock() {
        if rt.config.code == clean_host {
            rt.config.music = Some(music.clone());
        }
    }
    Ok(send_json(json!({
        "type": "party_sync",
        "host_code": clean_host,
        "deck": "music",
        "action": action,
        "state": music,
    })))
}

#[tauri::command]
pub async fn wp_register(
    relay_url: String,
    username: String,
    password: String,
) -> Result<WpAuthResponse, String> {
    let clean_user = username.trim().to_string();
    if !is_valid_wp_username(&clean_user) {
        return Err("Usa entre 3 y 20 caracteres (letras, números, _ o -).".to_string());
    }
    if password.len() < 6 || password.len() > 72 {
        return Err("La contraseña debe tener entre 6 y 72 caracteres.".to_string());
    }
    let base = normalize_relay_http_url(&relay_url)?;
    let endpoint = format!("{base}/api/register");
    let client = wp_http_client()?;
    let resp = client
        .post(&endpoint)
        .json(&json!({ "username": clean_user, "password": password }))
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar con el servidor WatchParty: {e}"))?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format_wp_http_error(status, &body));
    }
    let parsed: WpAuthResponse = serde_json::from_str(&body)
        .map_err(|_| "Respuesta inválida del servidor WatchParty.".to_string())?;
    if !parsed.ok || parsed.token.is_empty() {
        return Err(if !parsed.error.is_empty() {
            parsed.error
        } else {
            "No se pudo completar el registro.".to_string()
        });
    }
    crate::append_app_log("WATCHPARTY", &format!("register ok user={}", parsed.username));
    Ok(parsed)
}

#[tauri::command]
pub async fn wp_login(
    relay_url: String,
    username: String,
    password: String,
) -> Result<WpAuthResponse, String> {
    let clean_user = username.trim().to_string();
    if !is_valid_wp_username(&clean_user) || password.is_empty() {
        return Err("Usuario o contraseña inválidos.".to_string());
    }
    let base = normalize_relay_http_url(&relay_url)?;
    let endpoint = format!("{base}/api/login");
    let client = wp_http_client()?;
    let resp = client
        .post(&endpoint)
        .json(&json!({ "username": clean_user, "password": password }))
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar con el servidor WatchParty: {e}"))?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format_wp_http_error(status, &body));
    }
    let parsed: WpAuthResponse = serde_json::from_str(&body)
        .map_err(|_| "Respuesta inválida del servidor WatchParty.".to_string())?;
    if !parsed.ok || parsed.token.is_empty() {
        return Err(if !parsed.error.is_empty() {
            parsed.error
        } else {
            "Usuario o contraseña incorrectos.".to_string()
        });
    }
    crate::append_app_log("WATCHPARTY", &format!("login ok user={}", parsed.username));
    Ok(parsed)
}

#[tauri::command]
pub async fn wp_logout(
    relay_url: String,
    username: String,
    token: String,
) -> Result<bool, String> {
    if let Ok(mut rt) = wp_state().lock() {
        rt.active_party_host = None;
    }
    stop_existing_worker();
    let clean_user = username.trim().to_string();
    let clean_token = token.trim().to_string();
    if clean_user.is_empty() || clean_token.is_empty() || relay_url.trim().is_empty() {
        return Ok(true);
    }
    if let Ok(base) = normalize_relay_http_url(&relay_url) {
        if let Ok(client) = wp_http_client() {
            let _ = client
                .post(format!("{base}/api/logout"))
                .json(&json!({ "username": clean_user, "token": clean_token }))
                .send()
                .await;
        }
    }
    crate::append_app_log("WATCHPARTY", &format!("logout user={clean_user}"));
    Ok(true)
}

#[tauri::command]
pub async fn wp_check_username(
    relay_url: String,
    username: String,
) -> Result<Value, String> {
    let clean_user = username.trim().to_string();
    if !is_valid_wp_username(&clean_user) {
        return Ok(json!({
            "ok": true,
            "valid": false,
            "available": false,
            "error": "Usa entre 3 y 20 caracteres (letras, números, _ o -)."
        }));
    }
    let base = normalize_relay_http_url(&relay_url)?;
    let mut parsed_url = Url::parse(&format!("{base}/api/check-username"))
        .map_err(|e| format!("URL inválida: {e}"))?;
    parsed_url.query_pairs_mut().append_pair("u", &clean_user);
    let client = wp_http_client()?;
    let resp = client
        .get(parsed_url.as_str())
        .send()
        .await
        .map_err(|e| format!("No se pudo verificar el usuario: {e}"))?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format_wp_http_error(status, &body));
    }
    serde_json::from_str::<Value>(&body)
        .map_err(|_| "Respuesta inválida del servidor WatchParty.".to_string())
}

#[tauri::command]
pub async fn wp_relay_health(relay_url: String) -> Result<Value, String> {
    let base = normalize_relay_http_url(&relay_url)?;
    let client = wp_http_client()?;
    let resp = client
        .get(format!("{base}/health"))
        .send()
        .await
        .map_err(|e| format!("Sin respuesta del servidor WatchParty: {e}"))?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format_wp_http_error(status, &body));
    }
    serde_json::from_str::<Value>(&body)
        .map_err(|_| "Respuesta inválida del servidor WatchParty.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_wp_ws_url_and_rustls_provider() {
        crate::ensure_rustls_provider();
        assert!(rustls::crypto::CryptoProvider::get_default().is_some());
        let ws = normalize_relay_ws_url("https://example.workers.dev/").expect("valid url");
        assert_eq!(ws, "wss://example.workers.dev/ws");
    }

    #[test]
    fn test_wp_http_url_normalization() {
        assert_eq!(
            normalize_relay_http_url("https://swiftplay-watchparty.nubitas.workers.dev/").unwrap(),
            "https://swiftplay-watchparty.nubitas.workers.dev"
        );
        assert_eq!(
            normalize_relay_http_url("wss://swiftplay-watchparty.nubitas.workers.dev/ws").unwrap(),
            "https://swiftplay-watchparty.nubitas.workers.dev"
        );
        assert_eq!(
            normalize_relay_http_url("swiftplay-watchparty.nubitas.workers.dev/ws/").unwrap(),
            "https://swiftplay-watchparty.nubitas.workers.dev"
        );
        assert_eq!(
            normalize_relay_http_url("ws://127.0.0.1:8787/ws").unwrap(),
            "http://127.0.0.1:8787"
        );
    }

    #[test]
    fn test_wp_ws_url_account_and_legacy() {
        let legacy = build_ws_connect_url(
            "https://swiftplay-watchparty.nubitas.workers.dev",
            "nuba-1234",
            "secret_1234567890abcdef",
            None,
        )
        .expect("legacy ws url");
        assert_eq!(
            legacy,
            "wss://swiftplay-watchparty.nubitas.workers.dev/ws?code=NUBA-1234&secret=secret_1234567890abcdef"
        );

        let account = build_ws_connect_url(
            "https://swiftplay-watchparty.nubitas.workers.dev/",
            "NUBA",
            "token_abcdef1234567890",
            Some("NuBa"),
        )
        .expect("account ws url");
        assert_eq!(
            account,
            "wss://swiftplay-watchparty.nubitas.workers.dev/ws?user=NuBa&token=token_abcdef1234567890"
        );
    }

    #[test]
    #[ignore]
    fn debug_probe_wp_connect() {
        crate::ensure_rustls_provider();
        let url = build_ws_connect_url(
            "https://swiftplay-watchparty.nubitas.workers.dev/",
            "TEST-RS01",
            "test_rs_secret_1234567890",
            None,
        )
        .expect("url");
        println!("[WP_PROBE] connecting to {url}");
        let res = wp_tokio_rt().block_on(async {
            tokio::time::timeout(Duration::from_secs(10), tokio_tungstenite::connect_async(&url)).await
        });
        match res {
            Ok(Ok((mut ws, resp))) => {
                println!("[WP_PROBE] OK status={}", resp.status());
                let _ = wp_tokio_rt().block_on(ws.close(None));
            }
            Ok(Err(e)) => println!("[WP_PROBE] CONNECT_ERR={e}"),
            Err(_) => println!("[WP_PROBE] TIMEOUT"),
        }
    }
}
