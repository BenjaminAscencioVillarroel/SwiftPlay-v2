use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{OnceLock, RwLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::Message;

use crate::media::hls_proxy::{shared_http, DEFAULT_UA};

const ALLOWED_COOKIE_DOMAINS: &[&str] = &[
    ".youtube.com",
    "youtube.com",
    "www.youtube.com",
    "music.youtube.com",
    ".youtu.be",
    "youtu.be",
];

const LOGIN_URL: &str = "https://accounts.google.com/ServiceLogin\
?service=youtube&uilel=3&passive=true\
&continue=https%3A%2F%2Fwww.youtube.com%2Fsignin\
%3Faction_handle_signin%3Dtrue%26app%3Ddesktop\
%26next%3Dhttps%253A%252F%252Fwww.youtube.com%252F";

static COOKIE_CACHE: OnceLock<RwLock<Option<String>>> = OnceLock::new();
static LOGIN_CANCEL: AtomicBool = AtomicBool::new(false);
static TEMP_COOKIE_SEQ: AtomicU64 = AtomicU64::new(1);

fn cookie_cache() -> &'static RwLock<Option<String>> {
    COOKIE_CACHE.get_or_init(|| RwLock::new(None))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct YtAccountProfile {
    pub authenticated: bool,
    pub name: String,
    pub handle: String,
    pub avatar_url: String,
    pub is_premium: bool,
}

impl Default for YtAccountProfile {
    fn default() -> Self {
        Self {
            authenticated: false,
            name: String::new(),
            handle: String::new(),
            avatar_url: String::new(),
            is_premium: false,
        }
    }
}

fn data_dir() -> Result<PathBuf, String> {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
        .ok_or_else(|| "No se encontró %LOCALAPPDATA%".to_string())?;
    Ok(base.join("SwiftPlay-v2"))
}

fn session_dpapi_path() -> Result<PathBuf, String> {
    Ok(data_dir()?.join("yt_session.dpapi"))
}

fn account_json_path() -> Result<PathBuf, String> {
    Ok(data_dir()?.join("yt_account.json"))
}

#[cfg(target_os = "windows")]
mod dpapi {
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};

    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(
            p_data_in: *const DataBlob,
            sz_data_descr: *const u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;

        fn CryptUnprotectData(
            p_data_in: *const DataBlob,
            ppsz_data_descr: *mut *mut u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    pub fn protect(plain: &[u8]) -> Result<Vec<u8>, String> {
        if plain.is_empty() {
            return Ok(Vec::new());
        }
        let mut buf = plain.to_vec();
        let in_blob = DataBlob {
            cb_data: buf.len() as u32,
            pb_data: buf.as_mut_ptr(),
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: null_mut(),
        };
        let descr: Vec<u16> = "SwiftPlayV2YouTubeSession\0".encode_utf16().collect();
        let ok = unsafe {
            CryptProtectData(
                &in_blob,
                descr.as_ptr(),
                null(),
                null_mut(),
                null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 || out_blob.pb_data.is_null() {
            return Err("CryptProtectData falló al cifrar la sesión".to_string());
        }
        let encrypted =
            unsafe { std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize) }
                .to_vec();
        unsafe {
            LocalFree(out_blob.pb_data as *mut c_void);
        }
        Ok(encrypted)
    }

    pub fn unprotect(cipher: &[u8]) -> Result<Vec<u8>, String> {
        if cipher.is_empty() {
            return Ok(Vec::new());
        }
        let mut buf = cipher.to_vec();
        let in_blob = DataBlob {
            cb_data: buf.len() as u32,
            pb_data: buf.as_mut_ptr(),
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &in_blob,
                null_mut(),
                null(),
                null_mut(),
                null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 || out_blob.pb_data.is_null() {
            return Err("CryptUnprotectData falló al descifrar la sesión".to_string());
        }
        let plain =
            unsafe { std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize) }
                .to_vec();
        unsafe {
            LocalFree(out_blob.pb_data as *mut c_void);
        }
        Ok(plain)
    }
}

#[cfg(not(target_os = "windows"))]
mod dpapi {
    pub fn protect(plain: &[u8]) -> Result<Vec<u8>, String> {
        Ok(plain.to_vec())
    }
    pub fn unprotect(cipher: &[u8]) -> Result<Vec<u8>, String> {
        Ok(cipher.to_vec())
    }
}

pub fn sha1_hex(input: &[u8]) -> String {
    let mut h0: u32 = 0x67452301;
    let mut h1: u32 = 0xEFCDAB89;
    let mut h2: u32 = 0x98BADCFE;
    let mut h3: u32 = 0x10325476;
    let mut h4: u32 = 0xC3D2E1F0;

    let bit_len = (input.len() as u64).wrapping_mul(8);
    let mut msg = input.to_vec();
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            let j = i * 4;
            w[i] = u32::from_be_bytes([chunk[j], chunk[j + 1], chunk[j + 2], chunk[j + 3]]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let (mut a, mut b, mut c, mut d, mut e) = (h0, h1, h2, h3, h4);
        for i in 0..80 {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A827999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDCu32),
                _ => (b ^ c ^ d, 0xCA62C1D6u32),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(w[i]);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }
        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }
    format!("{h0:08x}{h1:08x}{h2:08x}{h3:08x}{h4:08x}")
}

pub fn build_sapisid_hash(sapisid: &str, origin: &str) -> String {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let digest = sha1_hex(format!("{ts} {sapisid} {origin}").as_bytes());
    format!("SAPISIDHASH {ts}_{digest}")
}

fn is_allowed_domain(domain: &str) -> bool {
    let low = domain.trim().to_ascii_lowercase();
    ALLOWED_COOKIE_DOMAINS.iter().any(|&d| d == low)
}

pub fn filter_youtube_netscape_cookies(raw_text: &str) -> String {
    let mut lines = vec!["# Netscape HTTP Cookie File".to_string()];
    for raw_line in raw_text.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() >= 7 && is_allowed_domain(cols[0]) {
            lines.push(line.to_string());
        }
    }
    if lines.len() == 1 {
        return String::new();
    }
    lines.join("\n") + "\n"
}

pub fn netscape_to_cookie_map(netscape: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for line in netscape.lines() {
        let t = line.trim();
        if t.is_empty() || t.starts_with('#') {
            continue;
        }
        let cols: Vec<&str> = t.split('\t').collect();
        if cols.len() >= 7 && is_allowed_domain(cols[0]) {
            let name = cols[5].trim();
            let val = cols[6];
            if !name.is_empty() {
                map.insert(name.to_string(), val.to_string());
            }
        }
    }
    map
}

pub fn load_session_cookies() -> Option<String> {
    if let Ok(guard) = cookie_cache().read() {
        if let Some(cached) = guard.as_ref() {
            if !cached.is_empty() {
                return Some(cached.clone());
            }
        }
    }
    let path = session_dpapi_path().ok()?;
    let bytes = fs::read(&path).ok()?;
    let plain = dpapi::unprotect(&bytes).ok()?;
    let text = String::from_utf8(plain).ok()?;
    let filtered = filter_youtube_netscape_cookies(&text);
    if filtered.is_empty() {
        return None;
    }
    if let Ok(mut guard) = cookie_cache().write() {
        *guard = Some(filtered.clone());
    }
    Some(filtered)
}

pub fn save_session_cookies(netscape: &str) -> Result<(), String> {
    let filtered = filter_youtube_netscape_cookies(netscape);
    if filtered.is_empty() {
        return Err("No se capturaron cookies válidas de YouTube.".into());
    }
    let dir = data_dir()?;
    fs::create_dir_all(&dir).map_err(|e| format!("Error creando carpeta local: {e}"))?;
    let cipher = dpapi::protect(filtered.as_bytes())?;
    let dest = session_dpapi_path()?;
    let tmp = dest.with_extension("dpapi.tmp");
    fs::write(&tmp, &cipher).map_err(|e| format!("Error escribiendo sesión cifrada: {e}"))?;
    if dest.exists() {
        let _ = fs::remove_file(&dest);
    }
    fs::rename(&tmp, &dest).map_err(|e| format!("Error guardando sesión cifrada: {e}"))?;
    if let Ok(mut guard) = cookie_cache().write() {
        *guard = Some(filtered);
    }
    Ok(())
}

pub fn is_authenticated() -> bool {
    let Some(raw) = load_session_cookies() else {
        return false;
    };
    let map = netscape_to_cookie_map(&raw);
    let has_sapisid = map.contains_key("SAPISID") || map.contains_key("__Secure-3PAPISID");
    let has_sid = map.contains_key("SID") || map.contains_key("__Secure-3PSID");
    has_sapisid && has_sid
}

pub fn build_innertube_headers(origin: &str) -> Vec<(String, String)> {
    let mut headers = vec![
        ("user-agent".to_string(), DEFAULT_UA.to_string()),
        ("accept".to_string(), "*/*".to_string()),
        ("content-type".to_string(), "application/json".to_string()),
        ("origin".to_string(), origin.to_string()),
        ("x-origin".to_string(), origin.to_string()),
        ("referer".to_string(), format!("{origin}/")),
    ];
    let Some(raw) = load_session_cookies() else {
        return headers;
    };
    let mut cdict = netscape_to_cookie_map(&raw);
    if cdict.is_empty() {
        return headers;
    }
    if !cdict.contains_key("__Secure-3PAPISID") {
        if let Some(s) = cdict.get("SAPISID").cloned() {
            cdict.insert("__Secure-3PAPISID".to_string(), s);
        }
    }
    let cookie_str = cdict
        .iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("; ");
    headers.push(("cookie".to_string(), cookie_str));
    if let Some(sapisid) = cdict
        .get("__Secure-3PAPISID")
        .or_else(|| cdict.get("SAPISID"))
    {
        headers.push((
            "authorization".to_string(),
            build_sapisid_hash(sapisid, origin),
        ));
        headers.push(("x-goog-authuser".to_string(), "0".to_string()));
    }
    headers
}

pub struct TempCookieGuard {
    path: Option<PathBuf>,
}

impl TempCookieGuard {
    pub fn from_session() -> Option<Self> {
        let cookies = load_session_cookies()?;
        let seq = TEMP_COOKIE_SEQ.fetch_add(1, Ordering::Relaxed);
        let pid = std::process::id();
        let path = std::env::temp_dir().join(format!("sp2_ck_{pid}_{seq}.txt"));
        if fs::write(&path, cookies.as_bytes()).is_ok() {
            Some(Self { path: Some(path) })
        } else {
            None
        }
    }

    pub fn path(&self) -> Option<&Path> {
        self.path.as_deref()
    }
}

impl Drop for TempCookieGuard {
    fn drop(&mut self) {
        if let Some(p) = self.path.take() {
            if let Ok(meta) = fs::metadata(&p) {
                let len = (meta.len() as usize).min(262_144);
                let _ = fs::write(&p, vec![0u8; len]);
            }
            let _ = fs::remove_file(&p);
        }
    }
}

pub fn load_account_profile() -> YtAccountProfile {
    if !is_authenticated() {
        return YtAccountProfile::default();
    }
    if let Ok(p) = account_json_path() {
        if let Ok(raw) = fs::read_to_string(p) {
            if let Ok(mut prof) = serde_json::from_str::<YtAccountProfile>(&raw) {
                prof.authenticated = true;
                return prof;
            }
        }
    }
    YtAccountProfile {
        authenticated: true,
        name: "Cuenta Google".to_string(),
        handle: String::new(),
        avatar_url: String::new(),
        is_premium: false,
    }
}

fn save_account_profile(prof: &YtAccountProfile) -> Result<(), String> {
    let dir = data_dir()?;
    fs::create_dir_all(&dir).map_err(|e| format!("Error creando carpeta local: {e}"))?;
    let path = account_json_path()?;
    let json_text =
        serde_json::to_string_pretty(prof).map_err(|e| format!("Error JSON cuenta: {e}"))?;
    fs::write(&path, json_text).map_err(|e| format!("Error guardando perfil YT: {e}"))?;
    Ok(())
}

pub fn extract_text_val(v: &Value) -> String {
    if let Some(s) = v.as_str() {
        return s.to_string();
    }
    if let Some(s) = v.get("simpleText").and_then(|x| x.as_str()) {
        return s.to_string();
    }
    if let Some(s) = v.get("content").and_then(|x| x.as_str()) {
        return s.to_string();
    }
    if let Some(runs) = v.get("runs").and_then(|x| x.as_array()) {
        let mut out = String::new();
        for r in runs {
            if let Some(t) = r.get("text").and_then(|x| x.as_str()) {
                out.push_str(t);
            }
        }
        return out;
    }
    String::new()
}

pub async fn refresh_account_profile_from_network() -> YtAccountProfile {
    if !is_authenticated() {
        return YtAccountProfile::default();
    }
    let headers = build_innertube_headers("https://www.youtube.com");
    let mut req = shared_http().post("https://www.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false");
    for (k, v) in headers {
        req = req.header(&k, &v);
    }
    let payload = json!({
        "context": {
            "client": {
                "clientName": "WEB",
                "clientVersion": "2.20261201.01.00",
                "hl": "es",
                "gl": "CL"
            }
        }
    });
    if let Ok(resp) = req.json(&payload).send().await {
        if resp.status().is_success() {
            if let Ok(data) = resp.json::<Value>().await {
                let header = data
                    .pointer("/actions/0/openPopupAction/popup/multiPageMenuRenderer/header/activeAccountHeaderRenderer")
                    .cloned()
                    .unwrap_or(Value::Null);
                let name = extract_text_val(header.get("accountName").unwrap_or(&Value::Null))
                    .trim()
                    .to_string();
                let handle = extract_text_val(header.get("channelHandle").unwrap_or(&Value::Null))
                    .trim()
                    .to_string();
                let avatar_url = header
                    .pointer("/accountPhoto/thumbnails")
                    .and_then(|v| v.as_array())
                    .and_then(|arr| {
                        arr.iter()
                            .filter_map(|t| {
                                let url = t.get("url")?.as_str()?;
                                let w = t.get("width").and_then(|x| x.as_u64()).unwrap_or(0);
                                Some((w, url.to_string()))
                            })
                            .max_by_key(|(w, _)| *w)
                            .map(|(_, u)| u)
                    })
                    .unwrap_or_default();

                let raw_upper = data.to_string().to_ascii_uppercase();
                let is_premium = raw_upper.contains("YOUTUBE_PREMIUM")
                    || raw_upper.contains("VENTAJAS DE PREMIUM")
                    || raw_upper.contains("PREMIUM BENEFITS")
                    || raw_upper.contains("SUSCRIPCI")
                        && raw_upper.contains("PREMIUM");

                if !name.is_empty() || !avatar_url.is_empty() {
                    let prof = YtAccountProfile {
                        authenticated: true,
                        name: if name.is_empty() {
                            "Cuenta Google".to_string()
                        } else {
                            name
                        },
                        handle,
                        avatar_url,
                        is_premium,
                    };
                    let _ = save_account_profile(&prof);
                    return prof;
                }
            }
        }
    }
    load_account_profile()
}

fn find_chromium_browser() -> Option<PathBuf> {
    let pf = std::env::var("PROGRAMFILES").unwrap_or_else(|_| r"C:\Program Files".to_string());
    let pf86 =
        std::env::var("PROGRAMFILES(X86)").unwrap_or_else(|_| r"C:\Program Files (x86)".to_string());
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let candidates = [
        PathBuf::from(&pf).join(r"Google\Chrome\Application\chrome.exe"),
        PathBuf::from(&pf86).join(r"Google\Chrome\Application\chrome.exe"),
        PathBuf::from(&local).join(r"Google\Chrome\Application\chrome.exe"),
        PathBuf::from(&pf86).join(r"Microsoft\Edge\Application\msedge.exe"),
        PathBuf::from(&pf).join(r"Microsoft\Edge\Application\msedge.exe"),
    ];
    candidates.into_iter().find(|p| p.exists())
}

fn pick_free_port() -> Result<u16, String> {
    let listener =
        TcpListener::bind("127.0.0.1:0").map_err(|e| format!("No hay puerto libre: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Error obteniendo puerto: {e}"))?
        .port();
    Ok(port)
}

fn cookies_to_netscape(cookies: &[Value]) -> String {
    let mut lines = vec!["# Netscape HTTP Cookie File".to_string()];
    for c in cookies {
        let domain = c
            .get("domain")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        if !is_allowed_domain(&domain) {
            continue;
        }
        let name = c.get("name").and_then(|v| v.as_str()).unwrap_or("").trim();
        let value = c.get("value").and_then(|v| v.as_str()).unwrap_or("");
        if name.is_empty() || value.is_empty() {
            continue;
        }
        let flag = if domain.starts_with('.') { "TRUE" } else { "FALSE" };
        let path = c.get("path").and_then(|v| v.as_str()).unwrap_or("/");
        let secure = if c.get("secure").and_then(|v| v.as_bool()).unwrap_or(false) {
            "TRUE"
        } else {
            "FALSE"
        };
        let expires = c
            .get("expires")
            .and_then(|v| v.as_f64())
            .map(|x| if x > 0.0 { x as i64 } else { 0 })
            .unwrap_or(0);
        lines.push(format!(
            "{domain}\t{flag}\t{path}\t{secure}\t{expires}\t{name}\t{value}"
        ));
    }
    filter_youtube_netscape_cookies(&lines.join("\n"))
}

fn has_yt_auth_cookies(cookies: &[Value]) -> bool {
    let mut has_sapisid = false;
    let mut has_sid = false;
    for c in cookies {
        let domain = c
            .get("domain")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        if !is_allowed_domain(&domain) {
            continue;
        }
        match c.get("name").and_then(|v| v.as_str()).unwrap_or("") {
            "SAPISID" | "__Secure-3PAPISID" => has_sapisid = true,
            "SID" | "__Secure-3PSID" => has_sid = true,
            _ => {}
        }
    }
    has_sapisid && has_sid
}

async fn cdp_request(
    ws: &mut tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    id: u64,
    method: &str,
    params: Value,
) -> Result<Value, String> {
    let payload = json!({ "id": id, "method": method, "params": params });
    ws.send(Message::Text(payload.to_string().into()))
        .await
        .map_err(|e| format!("Error CDP send: {e}"))?;
    let deadline = tokio::time::sleep(Duration::from_secs(6));
    tokio::pin!(deadline);
    loop {
        tokio::select! {
            _ = &mut deadline => return Err("Timeout CDP".into()),
            msg = ws.next() => {
                let Some(Ok(Message::Text(txt))) = msg else { continue; };
                if let Ok(v) = serde_json::from_str::<Value>(&txt) {
                    if v.get("id").and_then(|x| x.as_u64()) == Some(id) {
                        return Ok(v.get("result").cloned().unwrap_or(Value::Null));
                    }
                }
            }
        }
    }
}

struct BrowserCleanupGuard {
    child: Option<Child>,
    port: u16,
    profile_dir: PathBuf,
}

impl Drop for BrowserCleanupGuard {
    fn drop(&mut self) {
        if let Some(mut c) = self.child.take() {
            if let Ok(None) = c.try_wait() {
                let _ = c.kill();
                let _ = c.wait();
            }
        }
        let _ = self.port;
        let _ = fs::remove_dir_all(&self.profile_dir);
    }
}

#[tauri::command]
pub async fn yt_get_account_status() -> Result<YtAccountProfile, String> {
    if !is_authenticated() {
        return Ok(YtAccountProfile::default());
    }
    Ok(refresh_account_profile_from_network().await)
}

#[tauri::command]
pub fn yt_logout() -> Result<(), String> {
    if let Ok(mut guard) = cookie_cache().write() {
        *guard = None;
    }
    if let Ok(p) = session_dpapi_path() {
        if let Ok(meta) = fs::metadata(&p) {
            let len = (meta.len() as usize).min(262_144);
            let _ = fs::write(&p, vec![0u8; len]);
        }
        let _ = fs::remove_file(p);
    }
    if let Ok(p) = account_json_path() {
        let _ = fs::remove_file(p);
    }
    Ok(())
}

#[tauri::command]
pub fn yt_cancel_login() -> Result<(), String> {
    LOGIN_CANCEL.store(true, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub async fn yt_login_browser() -> Result<YtAccountProfile, String> {
    LOGIN_CANCEL.store(false, Ordering::Relaxed);
    let browser_exe = find_chromium_browser()
        .ok_or_else(|| "No se encontró Google Chrome ni Microsoft Edge instalado.".to_string())?;
    let port = pick_free_port()?;
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let profile_dir = std::env::temp_dir().join(format!("sp2_yt_auth_{stamp}"));
    fs::create_dir_all(&profile_dir).map_err(|e| format!("Error creando perfil temporal: {e}"))?;

    let child = Command::new(&browser_exe)
        .args([
            &format!("--user-data-dir={}", profile_dir.display()),
            &format!("--remote-debugging-port={port}"),
            "--remote-allow-origins=*",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-sync",
            "--window-size=520,700",
            &format!("--app={LOGIN_URL}"),
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("No se pudo abrir {}: {e}", browser_exe.display()))?;

    let mut guard = BrowserCleanupGuard {
        child: Some(child),
        port,
        profile_dir: profile_dir.clone(),
    };

    let client = shared_http();
    let version_url = format!("http://127.0.0.1:{port}/json/version");
    let targets_url = format!("http://127.0.0.1:{port}/json");

    let cdp_deadline = Instant::now() + Duration::from_secs(16);
    let mut ready = false;
    while Instant::now() < cdp_deadline {
        if LOGIN_CANCEL.load(Ordering::Relaxed) {
            return Err("Inicio de sesión cancelado.".into());
        }
        if let Some(c) = guard.child.as_mut() {
            if let Ok(Some(_)) = c.try_wait() {
                return Err("Se cerró la ventana de inicio de sesión.".into());
            }
        }
        if let Ok(r) = client.get(&version_url).send().await {
            if r.status().is_success() {
                ready = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(320)).await;
    }
    if !ready {
        return Err("No se pudo conectar con la ventana de Google Sign-In.".into());
    }

    let login_deadline = Instant::now() + Duration::from_secs(300);
    let mut msg_id = 1u64;
    let mut captured_netscape: Option<String> = None;

    while Instant::now() < login_deadline {
        if LOGIN_CANCEL.load(Ordering::Relaxed) {
            return Err("Inicio de sesión cancelado.".into());
        }
        if let Some(c) = guard.child.as_mut() {
            if let Ok(Some(_)) = c.try_wait() {
                return Err("Se cerró la ventana antes de completar el inicio de sesión.".into());
            }
        }

        if let Ok(resp) = client.get(&targets_url).send().await {
            if let Ok(targets) = resp.json::<Vec<Value>>().await {
                let yt_ws = targets.iter().find_map(|t| {
                    if t.get("type").and_then(|v| v.as_str()) != Some("page") {
                        return None;
                    }
                    let u = t.get("url").and_then(|v| v.as_str()).unwrap_or("").to_ascii_lowercase();
                    if (u.starts_with("https://www.youtube.com")
                        || u.starts_with("https://music.youtube.com"))
                        && !u.contains("accounts.google.com")
                        && !u.contains("/signin")
                    {
                        t.get("webSocketDebuggerUrl")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string())
                    } else {
                        None
                    }
                });

                if let Some(ws_url) = yt_ws {
                    if let Ok((mut ws, _)) = connect_async(&ws_url).await {
                        msg_id += 1;
                        if let Ok(res) = cdp_request(&mut ws, msg_id, "Network.getAllCookies", json!({})).await {
                            let cookies = res
                                .get("cookies")
                                .and_then(|v| v.as_array())
                                .cloned()
                                .unwrap_or_default();
                            if has_yt_auth_cookies(&cookies) {
                                msg_id += 1;
                                let _ = cdp_request(
                                    &mut ws,
                                    msg_id,
                                    "Page.navigate",
                                    json!({ "url": "https://music.youtube.com/" }),
                                )
                                .await;
                                tokio::time::sleep(Duration::from_millis(1500)).await;
                                msg_id += 1;
                                let final_cookies = match cdp_request(&mut ws, msg_id, "Network.getAllCookies", json!({})).await {
                                    Ok(r2) => r2
                                        .get("cookies")
                                        .and_then(|v| v.as_array())
                                        .cloned()
                                        .unwrap_or(cookies),
                                    Err(_) => cookies,
                                };
                                let netscape = cookies_to_netscape(&final_cookies);
                                if !netscape.is_empty() {
                                    msg_id += 1;
                                    let _ = cdp_request(&mut ws, msg_id, "Browser.close", json!({})).await;
                                    captured_netscape = Some(netscape);
                                    break;
                                }
                            }
                        }
                    }
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(850)).await;
    }

    drop(guard);

    let netscape = captured_netscape
        .ok_or_else(|| "Tiempo de espera agotado para iniciar sesión en Google.".to_string())?;
    save_session_cookies(&netscape)?;
    Ok(refresh_account_profile_from_network().await)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sha1_rfc3174() {
        assert_eq!(sha1_hex(b"abc"), "a9993e364706816aba3e25717850c26c9cd0d89d");
    }

    #[test]
    fn test_cookie_domain_filter() {
        let raw = "\
# Netscape HTTP Cookie File\n\
.google.com\tTRUE\t/\tTRUE\t0\tSID\tBAD_LEAK\n\
.youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\tGOOD_SAPISID\n\
.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tGOOD_SID\n\
.accounts.google.com\tTRUE\t/\tTRUE\t0\tLSID\tBAD_LOGIN\n";
        let out = filter_youtube_netscape_cookies(raw);
        assert!(out.contains("GOOD_SAPISID"));
        assert!(out.contains("GOOD_SID"));
        assert!(!out.contains("BAD_LEAK"));
        assert!(!out.contains("BAD_LOGIN"));
    }
}
