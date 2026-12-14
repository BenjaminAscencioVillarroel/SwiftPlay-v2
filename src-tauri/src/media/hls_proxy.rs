use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{OnceLock, RwLock};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use url::Url;

pub const DEFAULT_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

static HTTP_CLIENT: OnceLock<Client> = OnceLock::new();
static PROXY_HTTP_CLIENT: OnceLock<Client> = OnceLock::new();
static STREAM_CLIENT: OnceLock<Client> = OnceLock::new();
static PROXY_PORT: OnceLock<u16> = OnceLock::new();
static PROXY_INIT_LOCK: tokio::sync::OnceCell<u16> = tokio::sync::OnceCell::const_new();
static PROXY_ACTIVE: AtomicBool = AtomicBool::new(false);
static MEDIA_SEQ: AtomicU64 = AtomicU64::new(1);
static MEDIA_REGISTRY: OnceLock<RwLock<HashMap<String, (u64, String, Vec<(String, String)>)>>> =
    OnceLock::new();
static HLS_MASTER_REGISTRY: OnceLock<RwLock<HashMap<String, (u64, String)>>> = OnceLock::new();

fn media_registry() -> &'static RwLock<HashMap<String, (u64, String, Vec<(String, String)>)>> {
    MEDIA_REGISTRY.get_or_init(|| RwLock::new(HashMap::new()))
}

fn hls_master_registry() -> &'static RwLock<HashMap<String, (u64, String)>> {
    HLS_MASTER_REGISTRY.get_or_init(|| RwLock::new(HashMap::new()))
}

pub fn shared_http() -> &'static Client {
    HTTP_CLIENT.get_or_init(|| {
        Client::builder()
            .timeout(Duration::from_secs(12))
            .connect_timeout(Duration::from_secs(6))
            .pool_max_idle_per_host(4)
            .user_agent(DEFAULT_UA)
            .build()
            .expect("http client")
    })
}

fn proxy_http() -> &'static Client {
    PROXY_HTTP_CLIENT.get_or_init(|| {
        Client::builder()
            .timeout(Duration::from_secs(12))
            .connect_timeout(Duration::from_secs(6))
            .pool_max_idle_per_host(6)
            .user_agent(DEFAULT_UA)
            .build()
            .expect("proxy http client")
    })
}

fn stream_http() -> &'static Client {
    STREAM_CLIENT.get_or_init(|| {
        Client::builder()
            .connect_timeout(Duration::from_secs(6))
            .read_timeout(Duration::from_secs(8))
            .pool_max_idle_per_host(12)
            .user_agent(DEFAULT_UA)
            .build()
            .expect("stream client")
    })
}

pub fn register_media_url(port: u16, raw_url: &str, headers: Vec<(String, String)>) -> String {
    let seq = MEDIA_SEQ.fetch_add(1, Ordering::Relaxed);
    let key = format!("m{seq}");
    if let Ok(mut reg) = media_registry().write() {
        if reg.len() >= 256 {
            if let Some(oldest) = reg.iter().min_by_key(|(_, (s, _, _))| *s).map(|(k, _)| k.clone()) {
                reg.remove(&oldest);
            }
        }
        reg.insert(key.clone(), (seq, raw_url.to_string(), headers));
    }
    format!("http://127.0.0.1:{port}/media?id={key}")
}

pub fn register_virtual_master(
    port: u16,
    video_m3u8_url: &str,
    audio_m3u8_url: &str,
    height: u32,
    fps: u32,
    bandwidth: u64,
    vcodec: &str,
) -> String {
    let seq = MEDIA_SEQ.fetch_add(1, Ordering::Relaxed);
    let key = format!("ym{seq}");
    let h = height.max(144);
    let w = (h * 16) / 9;
    let frame_rate = fps.max(30);
    let bw = bandwidth.max(500_000);
    let codecs_attr = if vcodec.starts_with("avc1") {
        format!(",CODECS=\"{vcodec},mp4a.40.2\"")
    } else {
        String::new()
    };
    let manifest = format!(
        "#EXTM3U\n\
#EXT-X-VERSION:4\n\
#EXT-X-INDEPENDENT-SEGMENTS\n\
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"aud\",NAME=\"Audio\",DEFAULT=YES,AUTOSELECT=YES,URI=\"{audio_m3u8_url}\"\n\
#EXT-X-STREAM-INF:BANDWIDTH={bw},RESOLUTION={w}x{h},FRAME-RATE={frame_rate}{codecs_attr},AUDIO=\"aud\"\n\
{video_m3u8_url}\n"
    );
    if let Ok(mut reg) = hls_master_registry().write() {
        if reg.len() >= 128 {
            if let Some(oldest) = reg.iter().min_by_key(|(_, (s, _))| *s).map(|(k, _)| k.clone()) {
                reg.remove(&oldest);
            }
        }
        reg.insert(key.clone(), (seq, manifest));
    }
    format!("http://127.0.0.1:{port}/ytmaster?id={key}")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LiveChannelItem {
    pub id: String,
    pub platform: String,
    pub login: String,
    pub title: String,
    pub author: String,
    pub game: String,
    #[serde(default)]
    pub game_slug: String,
    pub viewers: u64,
    pub is_live: bool,
    pub thumb_url: String,
    pub avatar_url: String,
    pub channel_url: String,
    #[serde(default)]
    pub followers: u64,
    #[serde(default)]
    pub bio: String,
    pub chatroom_id: Option<u64>,
    pub playback_url: Option<String>,
    #[serde(default)]
    pub started_at_unix: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KickCategoryItem {
    pub id: u64,
    pub slug: String,
    pub name: String,
    pub viewers: u64,
    #[serde(default)]
    pub livestream_count: u64,
    pub banner_url: String,
    #[serde(default)]
    pub parent_name: String,
    #[serde(default)]
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResponse {
    pub streams: Vec<LiveChannelItem>,
    pub channels: Vec<LiveChannelItem>,
    #[serde(default)]
    pub categories: Vec<KickCategoryItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StreamVariant {
    pub label: String,
    pub name: String,
    pub resolution: String,
    pub height: u32,
    pub bandwidth: u64,
    pub is_audio_only: bool,
    pub proxy_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResolvedLiveStream {
    pub platform: String,
    pub login: String,
    pub title: String,
    pub author: String,
    pub game: String,
    #[serde(default)]
    pub game_slug: String,
    pub viewers: u64,
    pub thumb_url: String,
    pub avatar_url: String,
    pub chatroom_id: Option<u64>,
    pub proxy_url: String,
    pub selected_label: String,
    pub is_audio_only: bool,
    #[serde(default)]
    pub started_at_unix: Option<u64>,
    pub variants: Vec<StreamVariant>,
}

pub fn parse_utc_timestamp_unix(raw: &str) -> Option<u64> {
    let s = raw.trim();
    if s.len() < 19 {
        return None;
    }
    let year: i64 = s.get(0..4)?.parse().ok()?;
    let month: i64 = s.get(5..7)?.parse().ok()?;
    let day: i64 = s.get(8..10)?.parse().ok()?;
    let hour: i64 = s.get(11..13)?.parse().ok()?;
    let min: i64 = s.get(14..16)?.parse().ok()?;
    let sec: i64 = s.get(17..19)?.parse().ok()?;
    if !(1..=12).contains(&month)
        || !(1..=31).contains(&day)
        || !(0..=23).contains(&hour)
        || !(0..=59).contains(&min)
        || !(0..=60).contains(&sec)
    {
        return None;
    }
    // Howard Hinnant's civil-to-days algorithm (days since 1970-01-01 UTC)
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = month + if month > 2 { -3 } else { 9 };
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    let mut unix = days * 86400 + hour * 3600 + min * 60 + sec;

    let tail = &s[19..];
    if let Some(off_pos) = tail.find(['+', '-']) {
        let sign: i64 = if &tail[off_pos..off_pos + 1] == "+" { 1 } else { -1 };
        let rest = &tail[off_pos + 1..];
        let oh: i64 = rest.get(0..2).and_then(|v| v.parse().ok()).unwrap_or(0);
        let om: i64 = if rest.as_bytes().get(2) == Some(&b':') {
            rest.get(3..5).and_then(|v| v.parse().ok()).unwrap_or(0)
        } else {
            rest.get(2..4).and_then(|v| v.parse().ok()).unwrap_or(0)
        };
        unix -= sign * (oh * 3600 + om * 60);
    }

    if unix > 0 {
        Some(unix as u64)
    } else {
        None
    }
}

#[derive(Debug, Clone)]
pub struct RawVariant {
    pub label: String,
    pub name: String,
    pub resolution: String,
    pub height: u32,
    pub bandwidth: u64,
    pub is_audio_only: bool,
    pub url: String,
}

pub async fn ensure_proxy_started() -> Result<u16, String> {
    PROXY_ACTIVE.store(true, Ordering::Relaxed);
    if let Some(p) = PROXY_PORT.get() {
        return Ok(*p);
    }
    let port = *PROXY_INIT_LOCK
        .get_or_try_init(|| async {
            #[cfg(test)]
            let port = {
                let std_listener = std::net::TcpListener::bind("127.0.0.1:0")
                    .map_err(|e| format!("No se pudo abrir proxy local HLS: {e}"))?;
                std_listener
                    .set_nonblocking(true)
                    .map_err(|e| format!("No se pudo configurar proxy HLS: {e}"))?;
                let port = std_listener
                    .local_addr()
                    .map_err(|e| format!("Error local_addr HLS: {e}"))?
                    .port();
                let _ = PROXY_PORT.set(port);
                std::thread::Builder::new()
                    .name("hls-proxy-test".to_string())
                    .spawn(move || {
                        let rt = tokio::runtime::Builder::new_multi_thread()
                            .worker_threads(2)
                            .enable_all()
                            .build()
                            .expect("hls proxy test runtime");
                        rt.block_on(async move {
                            let listener = TcpListener::from_std(std_listener)
                                .expect("tokio TcpListener from std");
                            loop {
                                let Ok((stream, _)) = listener.accept().await else {
                                    continue;
                                };
                                tokio::spawn(handle_conn(stream, port));
                            }
                        });
                    })
                    .map_err(|e| format!("No se pudo lanzar hilo proxy HLS: {e}"))?;
                port
            };
            #[cfg(not(test))]
            let port = {
                let std_listener = std::net::TcpListener::bind("127.0.0.1:0")
                    .map_err(|e| format!("No se pudo abrir proxy local HLS: {e}"))?;
                std_listener
                    .set_nonblocking(true)
                    .map_err(|e| format!("No se pudo configurar proxy HLS: {e}"))?;
                let port = std_listener
                    .local_addr()
                    .map_err(|e| format!("Error local_addr HLS: {e}"))?
                    .port();
                let _ = PROXY_PORT.set(port);
                std::thread::Builder::new()
                    .name("hls-proxy".to_string())
                    .spawn(move || {
                        let rt = tokio::runtime::Builder::new_multi_thread()
                            .worker_threads(4)
                            .enable_all()
                            .build()
                            .expect("hls proxy runtime");
                        rt.block_on(async move {
                            let listener = TcpListener::from_std(std_listener)
                                .expect("tokio TcpListener from std");
                            loop {
                                let Ok((stream, _)) = listener.accept().await else {
                                    continue;
                                };
                                tokio::spawn(handle_conn(stream, port));
                            }
                        });
                    })
                    .map_err(|e| format!("No se pudo lanzar hilo proxy HLS: {e}"))?;
                port
            };
            Ok::<u16, String>(port)
        })
        .await?;
    Ok(port)
}

#[tauri::command]
pub fn hls_proxy_stop() -> Result<(), String> {
    PROXY_ACTIVE.store(false, Ordering::Relaxed);
    Ok(())
}

pub fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for &b in input.as_bytes() {
        let safe = matches!(b, b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~');
        if safe {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

pub fn make_proxy_m3u8_url(port: u16, raw_url: &str, referer: &str) -> String {
    format!(
        "http://127.0.0.1:{}/m3u8?u={}&r={}",
        port,
        percent_encode(raw_url),
        percent_encode(referer)
    )
}

pub fn make_proxy_seg_url(port: u16, raw_url: &str, referer: &str) -> String {
    format!(
        "http://127.0.0.1:{}/seg?u={}&r={}",
        port,
        percent_encode(raw_url),
        percent_encode(referer)
    )
}

pub fn parse_hls_master(m3u8_text: &str, base_url: &str) -> Vec<RawVariant> {
    let mut variants: Vec<RawVariant> = Vec::new();
    let mut pending_name = String::new();
    let mut pending_res = String::new();
    let mut pending_height: u32 = 0;
    let mut pending_bw: u64 = 0;
    let mut pending_video = String::new();
    let base = Url::parse(base_url).ok();

    for raw_line in m3u8_text.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(attrs) = line.strip_prefix("#EXT-X-MEDIA:") {
            let name = extract_attr(attrs, "NAME").unwrap_or_default();
            let group = extract_attr(attrs, "GROUP-ID").unwrap_or_default();
            if !name.is_empty() {
                pending_name = name;
            } else if !group.is_empty() {
                pending_name = group;
            }
            continue;
        }
        if let Some(attrs) = line.strip_prefix("#EXT-X-STREAM-INF:") {
            pending_bw = extract_attr_unquoted(attrs, "BANDWIDTH")
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(0);
            pending_res = extract_attr_unquoted(attrs, "RESOLUTION").unwrap_or_default();
            pending_height = pending_res
                .split('x')
                .nth(1)
                .and_then(|s| s.parse::<u32>().ok())
                .unwrap_or(0);
            pending_video = extract_attr(attrs, "VIDEO").unwrap_or_default();
            continue;
        }
        if line.starts_with('#') {
            continue;
        }

        let resolved = match (&base, Url::parse(line)) {
            (_, Ok(abs)) => abs.to_string(),
            (Some(b), Err(_)) => b.join(line).map(|u| u.to_string()).unwrap_or_else(|_| line.to_string()),
            _ => line.to_string(),
        };

        let is_audio = pending_video.eq_ignore_ascii_case("audio_only")
            || pending_name.to_lowercase().contains("audio")
            || (pending_height == 0 && pending_res.is_empty() && !pending_video.is_empty());

        let label = if is_audio {
            "Solo audio".to_string()
        } else if !pending_name.is_empty() {
            if pending_name.eq_ignore_ascii_case("chunked") && pending_height > 0 {
                format!("{}p (Fuente)", pending_height)
            } else {
                pending_name.clone()
            }
        } else if pending_height > 0 {
            format!("{}p", pending_height)
        } else {
            "Auto".to_string()
        };

        variants.push(RawVariant {
            label,
            name: pending_name.clone(),
            resolution: pending_res.clone(),
            height: pending_height,
            bandwidth: pending_bw,
            is_audio_only: is_audio,
            url: resolved,
        });

        pending_name.clear();
        pending_res.clear();
        pending_height = 0;
        pending_bw = 0;
        pending_video.clear();
    }

    variants
}

pub fn pick_variant(variants: &[RawVariant], audio_only: bool, quality: &str) -> Option<RawVariant> {
    if variants.is_empty() {
        return None;
    }
    if audio_only {
        if let Some(a) = variants.iter().find(|v| v.is_audio_only) {
            return Some(a.clone());
        }
        // Fallback: lowest bitrate stream so bandwidth stays minimal
        return variants
            .iter()
            .min_by_key(|v| (v.height, v.bandwidth))
            .cloned();
    }

    let mut video_vars: Vec<&RawVariant> = variants.iter().filter(|v| !v.is_audio_only).collect();
    if video_vars.is_empty() {
        return variants.first().cloned();
    }
    video_vars.sort_by(|a, b| (b.height, b.bandwidth).cmp(&(a.height, a.bandwidth)));

    let q_low = quality.trim().to_lowercase();
    if q_low.is_empty() || q_low == "best" || q_low == "source" || q_low == "chunked" {
        return video_vars.first().copied().cloned();
    }
    if let Some(exact) = video_vars.iter().find(|v| v.label.to_lowercase() == q_low) {
        return Some((*exact).clone());
    }
    let digits: String = q_low.chars().take_while(|c| c.is_ascii_digit()).collect();
    if let Ok(target_h) = digits.parse::<u32>() {
        if let Some(found) = video_vars.iter().find(|v| v.height > 0 && v.height <= target_h) {
            return Some((*found).clone());
        }
        return video_vars.last().copied().cloned();
    }
    video_vars.first().copied().cloned()
}

pub(crate) fn extract_attr(attrs: &str, key: &str) -> Option<String> {
    let needle = format!("{key}=\"");
    let start = attrs.find(&needle)? + needle.len();
    let rest = &attrs[start..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

pub(crate) fn extract_attr_unquoted(attrs: &str, key: &str) -> Option<String> {
    let needle = format!("{key}=");
    let pos = attrs.find(&needle)?;
    let rest = &attrs[pos + needle.len()..];
    if let Some(stripped) = rest.strip_prefix('"') {
        let end = stripped.find('"')?;
        return Some(stripped[..end].to_string());
    }
    let end = rest.find(',').unwrap_or(rest.len());
    Some(rest[..end].trim().to_string())
}

async fn handle_conn(mut stream: TcpStream, port: u16) {
    let mut buf = Vec::with_capacity(4096);
    let mut tmp = [0u8; 2048];
    loop {
        match stream.read(&mut tmp).await {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                buf.extend_from_slice(&tmp[..n]);
                if buf.windows(4).any(|w| w == b"\r\n\r\n") || buf.len() > 16384 {
                    break;
                }
            }
        }
    }
    let req_str = String::from_utf8_lossy(&buf);
    let first_line = req_str.lines().next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let raw_target = parts.next().unwrap_or("/");

    if method == "OPTIONS" {
        let _ = write_response(&mut stream, 204, "text/plain", b"").await;
        return;
    }
    if method != "GET" && method != "HEAD" {
        let _ = write_response(&mut stream, 405, "text/plain", b"Method Not Allowed").await;
        return;
    }

    let mut req_headers: HashMap<String, String> = HashMap::new();
    for line in req_str.lines().skip(1) {
        if let Some((k, v)) = line.split_once(':') {
            req_headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }

    let parsed = match Url::parse(&format!("http://127.0.0.1:{}{}", port, raw_target)) {
        Ok(u) => u,
        Err(_) => {
            let _ = write_response(&mut stream, 400, "text/plain", b"Bad URL").await;
            return;
        }
    };

    let path = parsed.path();
    if path == "/ytmaster" {
        PROXY_ACTIVE.store(true, Ordering::Relaxed);
        let mut master_id = String::new();
        for (k, v) in parsed.query_pairs() {
            if k == "id" {
                master_id = v.into_owned();
                break;
            }
        }
        let body_opt = hls_master_registry()
            .read()
            .ok()
            .and_then(|reg| reg.get(&master_id).map(|(_, m)| m.clone()));
        let Some(manifest) = body_opt else {
            let _ = write_response(&mut stream, 404, "text/plain", b"Master playlist expired").await;
            return;
        };
        let _ = write_response(
            &mut stream,
            200,
            "application/vnd.apple.mpegurl; charset=utf-8",
            manifest.as_bytes(),
        )
        .await;
        return;
    }

    if path == "/media" {
        const CDN_CHUNK: u64 = 1_048_576; // 1 MB bounded upstream slice (required by YouTube IOS CDN)
        let mut media_id = String::new();
        for (k, v) in parsed.query_pairs() {
            if k == "id" {
                media_id = v.into_owned();
                break;
            }
        }
        let entry = media_registry()
            .read()
            .ok()
            .and_then(|reg| reg.get(&media_id).map(|(_, u, h)| (u.clone(), h.clone())));
        let Some((up_url, up_headers)) = entry else {
            let _ = write_response(&mut stream, 404, "text/plain", b"Media expired").await;
            return;
        };

        let parse_client_range = |hdr: Option<&String>| -> (bool, u64, Option<u64>) {
            if let Some(r) = hdr {
                let low = r.trim().to_ascii_lowercase();
                if let Some(rest) = low.strip_prefix("bytes=") {
                    if let Some((a_s, b_s)) = rest.split_once('-') {
                        if let Ok(s) = a_s.trim().parse::<u64>() {
                            let e = b_s.trim().parse::<u64>().ok();
                            return (true, s, e);
                        }
                    }
                }
            }
            (false, 0, None)
        };
        let (has_range, req_start, req_end_opt) = parse_client_range(req_headers.get("range"));

        let send_upstream = |url: &str, hdrs: &[(String, String)], rng: Option<String>| {
            let mut rq = stream_http().get(url);
            for (hk, hv) in hdrs {
                let low = hk.to_ascii_lowercase();
                if low == "host" || low == "content-length" || low == "accept-encoding" {
                    continue;
                }
                rq = rq.header(hk, hv);
            }
            if let Some(rval) = rng {
                rq = rq.header("Range", rval);
            }
            rq.send()
        };

        if up_url.contains("c=IOS") || up_url.contains("googlevideo.com/videoplayback") {
            if method == "HEAD" {
                let Ok(probe) = send_upstream(&up_url, &up_headers, Some("bytes=0-0".to_string())).await else {
                    let _ = write_response(&mut stream, 502, "text/plain", b"Upstream probe error").await;
                    return;
                };
                let ctype = probe
                    .headers()
                    .get("content-type")
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("video/mp4")
                    .to_string();
                let total = probe
                    .headers()
                    .get("content-range")
                    .and_then(|v| v.to_str().ok())
                    .and_then(|s| s.rsplit('/').next())
                    .and_then(|n| n.trim().parse::<u64>().ok());
                let clen = total.map(|t| format!("Content-Length: {t}\r\n")).unwrap_or_default();
                let head = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: {ctype}\r\n{clen}Accept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
                );
                let _ = stream.write_all(head.as_bytes()).await;
                let _ = stream.flush().await;
                return;
            }

            let first_end = req_end_opt
                .map(|e| e.min(req_start.saturating_add(CDN_CHUNK - 1)))
                .unwrap_or_else(|| req_start.saturating_add(CDN_CHUNK - 1));
            let mut first_resp = match send_upstream(
                &up_url,
                &up_headers,
                Some(format!("bytes={req_start}-{first_end}")),
            )
            .await
            {
                Ok(r) => r,
                Err(e) => {
                    let _ = write_response(&mut stream, 502, "text/plain", format!("{e}").as_bytes()).await;
                    return;
                }
            };
            let up_status = first_resp.status().as_u16();
            if up_status != 200 && up_status != 206 {
                let _ = write_response(&mut stream, up_status, "text/plain", b"Upstream error").await;
                return;
            }
            let ctype = first_resp
                .headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("video/mp4")
                .to_string();
            let cr_header = first_resp
                .headers()
                .get("content-range")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            let total_opt = cr_header
                .rsplit('/')
                .next()
                .and_then(|n| n.trim().parse::<u64>().ok());
            let first_got_end = cr_header
                .strip_prefix("bytes ")
                .and_then(|s| s.split('/').next())
                .and_then(|s| s.split_once('-'))
                .and_then(|(_, e)| e.trim().parse::<u64>().ok());

            let Some(total) = total_opt else {
                let clen = first_resp
                    .headers()
                    .get("content-length")
                    .and_then(|v| v.to_str().ok())
                    .map(|s| format!("Content-Length: {s}\r\n"))
                    .unwrap_or_default();
                let cr = if cr_header.is_empty() {
                    String::new()
                } else {
                    format!("Content-Range: {cr_header}\r\n")
                };
                let head = format!(
                    "HTTP/1.1 {up_status} OK\r\nContent-Type: {ctype}\r\n{clen}{cr}Accept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
                );
                if stream.write_all(head.as_bytes()).await.is_err() {
                    return;
                }
                while let Ok(Some(chunk)) = first_resp.chunk().await {
                    if stream.write_all(&chunk).await.is_err() {
                        return;
                    }
                }
                let _ = stream.flush().await;
                return;
            };

            let target_end = req_end_opt.map(|e| e.min(total.saturating_sub(1))).unwrap_or_else(|| total.saturating_sub(1));
            if req_start >= total || target_end < req_start {
                let _ = write_response(&mut stream, 416, "text/plain", b"Range Not Satisfiable").await;
                return;
            }
            let out_len = target_end - req_start + 1;
            let (out_status, out_reason, cr_line) = if has_range {
                (206u16, "Partial Content", format!("Content-Range: bytes {req_start}-{target_end}/{total}\r\n"))
            } else {
                (200u16, "OK", String::new())
            };
            let head = format!(
                "HTTP/1.1 {out_status} {out_reason}\r\nContent-Type: {ctype}\r\nContent-Length: {out_len}\r\n{cr_line}Accept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
            );
            if stream.write_all(head.as_bytes()).await.is_err() {
                return;
            }
            let mut next_pos = first_got_end.unwrap_or(first_end).saturating_add(1);
            while let Ok(Some(chunk)) = first_resp.chunk().await {
                if stream.write_all(&chunk).await.is_err() {
                    return;
                }
            }
            while next_pos <= target_end {
                let slice_end = next_pos.saturating_add(CDN_CHUNK - 1).min(target_end);
                let Ok(mut r_next) = send_upstream(&up_url, &up_headers, Some(format!("bytes={next_pos}-{slice_end}"))).await else {
                    break;
                };
                if !r_next.status().is_success() {
                    break;
                }
                let mut sent_any = false;
                while let Ok(Some(chunk)) = r_next.chunk().await {
                    sent_any = true;
                    next_pos = next_pos.saturating_add(chunk.len() as u64);
                    if stream.write_all(&chunk).await.is_err() {
                        return;
                    }
                }
                if !sent_any {
                    break;
                }
                if next_pos <= slice_end {
                    next_pos = slice_end.saturating_add(1);
                }
            }
            let _ = stream.flush().await;
            return;
        }

        let mut req = if method == "HEAD" {
            stream_http().head(&up_url)
        } else {
            stream_http().get(&up_url)
        };
        for (hk, hv) in up_headers {
            let low = hk.to_ascii_lowercase();
            if low == "host" || low == "content-length" || low == "accept-encoding" {
                continue;
            }
            req = req.header(&hk, &hv);
        }
        if let Some(range) = req_headers.get("range") {
            req = req.header("Range", range);
        }
        let mut resp = match req.send().await {
            Ok(r) => r,
            Err(e) => {
                let _ = write_response(&mut stream, 502, "text/plain", format!("{e}").as_bytes()).await;
                return;
            }
        };
        let status = resp.status().as_u16();
        let reason = match status {
            200 => "OK",
            206 => "Partial Content",
            403 => "Forbidden",
            404 => "Not Found",
            416 => "Range Not Satisfiable",
            _ => "OK",
        };
        let ctype = resp
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("video/mp4");
        let clen = resp
            .headers()
            .get("content-length")
            .and_then(|v| v.to_str().ok())
            .map(|s| format!("Content-Length: {s}\r\n"))
            .unwrap_or_default();
        let crange = resp
            .headers()
            .get("content-range")
            .and_then(|v| v.to_str().ok())
            .map(|s| format!("Content-Range: {s}\r\n"))
            .unwrap_or_default();
        let head = format!(
            "HTTP/1.1 {status} {reason}\r\nContent-Type: {ctype}\r\n{clen}{crange}Accept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
        );
        if stream.write_all(head.as_bytes()).await.is_err() {
            return;
        }
        if method != "HEAD" {
            while let Ok(Some(chunk)) = resp.chunk().await {
                if stream.write_all(&chunk).await.is_err() {
                    return;
                }
            }
        }
        let _ = stream.flush().await;
        return;
    }

    let mut target_url = String::new();
    let mut referer = String::new();
    for (k, v) in parsed.query_pairs() {
        if k == "u" {
            target_url = v.into_owned();
        } else if k == "r" {
            referer = v.into_owned();
        }
    }

    if !(target_url.starts_with("https://") || target_url.starts_with("http://")) {
        let _ = write_response(&mut stream, 400, "text/plain", b"Invalid target scheme").await;
        return;
    }

    if path == "/m3u8" {
        PROXY_ACTIVE.store(true, Ordering::Relaxed);
    }

    let mut req = if path == "/seg" {
        stream_http().get(&target_url)
    } else {
        proxy_http().get(&target_url)
    };
    if !referer.is_empty() {
        if let Ok(u) = Url::parse(&referer) {
            let origin = format!("{}://{}", u.scheme(), u.host_str().unwrap_or(""));
            req = req.header("Referer", &referer).header("Origin", origin);
        } else {
            req = req.header("Referer", &referer);
        }
    }
    if let Some(range) = req_headers.get("range") {
        req = req.header("Range", range);
    }

    let mut resp = match req.send().await {
        Ok(r) => r,
        Err(e) => {
            let msg = format!("Upstream error: {e}");
            let _ = write_response(&mut stream, 502, "text/plain", msg.as_bytes()).await;
            return;
        }
    };

    let status = resp.status().as_u16();
    let ctype = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();

    if path == "/m3u8" {
        let body_text = match resp.text().await {
            Ok(t) => t,
            Err(e) => {
                let _ = write_response(&mut stream, 502, "text/plain", format!("{e}").as_bytes()).await;
                return;
            }
        };
        let rewritten = rewrite_m3u8(&body_text, &target_url, &referer, port);
        let _ = write_response(
            &mut stream,
            status,
            "application/vnd.apple.mpegurl; charset=utf-8",
            rewritten.as_bytes(),
        )
        .await;
        return;
    }

    let clen = resp
        .headers()
        .get("content-length")
        .and_then(|v| v.to_str().ok())
        .map(|s| format!("Content-Length: {s}\r\n"))
        .unwrap_or_default();
    let crange = resp
        .headers()
        .get("content-range")
        .and_then(|v| v.to_str().ok())
        .map(|s| format!("Content-Range: {s}\r\n"))
        .unwrap_or_default();
    let reason = match status {
        200 => "OK",
        206 => "Partial Content",
        403 => "Forbidden",
        404 => "Not Found",
        416 => "Range Not Satisfiable",
        _ => "OK",
    };
    let head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {ctype}\r\n{clen}{crange}Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(head.as_bytes()).await.is_err() {
        return;
    }
    let mut eof_buf = [0u8; 1];
    loop {
        tokio::select! {
            biased;
            rd = stream.read(&mut eof_buf) => {
                if matches!(rd, Ok(0) | Err(_)) {
                    return;
                }
            }
            next = resp.chunk() => {
                match next {
                    Ok(Some(chunk)) => {
                        if stream.write_all(&chunk).await.is_err() {
                            return;
                        }
                    }
                    _ => break,
                }
            }
        }
    }
    let _ = stream.flush().await;
}

fn rewrite_m3u8(body: &str, base_url: &str, referer: &str, port: u16) -> String {
    let base = Url::parse(base_url).ok();
    let mut out = String::with_capacity(body.len() + 1024);

    let to_abs = |raw: &str| -> String {
        if let Ok(u) = Url::parse(raw) {
            return u.to_string();
        }
        if let Some(b) = &base {
            if let Ok(j) = b.join(raw) {
                return j.to_string();
            }
        }
        raw.to_string()
    };

    let wrap_url = |abs: &str| -> String {
        let path_only = abs.split('?').next().unwrap_or(abs).to_ascii_lowercase();
        if path_only.ends_with(".m3u8") || path_only.ends_with(".m3u") {
            make_proxy_m3u8_url(port, abs, referer)
        } else {
            make_proxy_seg_url(port, abs, referer)
        }
    };

    for raw_line in body.lines() {
        let line = raw_line.trim_end_matches('\r');
        if line.is_empty() {
            out.push('\n');
            continue;
        }
        if line.starts_with('#') {
            if line.contains("URI=\"") {
                if let Some(rewritten_tag) = rewrite_tag_uri(line, &to_abs, &wrap_url) {
                    out.push_str(&rewritten_tag);
                    out.push('\n');
                    continue;
                }
            }
            out.push_str(line);
            out.push('\n');
            continue;
        }
        let abs = to_abs(line.trim());
        out.push_str(&wrap_url(&abs));
        out.push('\n');
    }
    out
}

fn rewrite_tag_uri(
    line: &str,
    to_abs: &dyn Fn(&str) -> String,
    wrap_url: &dyn Fn(&str) -> String,
) -> Option<String> {
    let marker = "URI=\"";
    let start = line.find(marker)? + marker.len();
    let rest = &line[start..];
    let end = rest.find('"')?;
    let raw_uri = &rest[..end];
    let abs = to_abs(raw_uri);
    let prox = wrap_url(&abs);
    let mut out = String::with_capacity(line.len() + prox.len());
    out.push_str(&line[..start]);
    out.push_str(&prox);
    out.push_str(&rest[end..]);
    Some(out)
}

async fn write_response(
    stream: &mut TcpStream,
    status: u16,
    content_type: &str,
    body: &[u8],
) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        204 => "No Content",
        206 => "Partial Content",
        400 => "Bad Request",
        404 => "Not Found",
        405 => "Method Not Allowed",
        410 => "Gone",
        _ => "Bad Gateway",
    };
    let head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes()).await?;
    if !body.is_empty() {
        stream.write_all(body).await?;
    }
    stream.flush().await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_and_rewrite_hls() {
        let master = "\
#EXTM3U
#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID=\"chunked\",NAME=\"1080p60 (source)\"
#EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=1920x1080,VIDEO=\"chunked\"
https://cdn.example.com/1080p.m3u8
#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID=\"720p60\",NAME=\"720p60\"
#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720,VIDEO=\"720p60\"
https://cdn.example.com/720p.m3u8
#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID=\"audio_only\",NAME=\"audio_only\"
#EXT-X-STREAM-INF:BANDWIDTH=128000,VIDEO=\"audio_only\"
https://cdn.example.com/audio.m3u8
";
        let vars = parse_hls_master(master, "https://cdn.example.com/master.m3u8");
        assert_eq!(vars.len(), 3);
        let audio = pick_variant(&vars, true, "best").unwrap();
        assert!(audio.is_audio_only);
        assert_eq!(audio.url, "https://cdn.example.com/audio.m3u8");
        let p720 = pick_variant(&vars, false, "720").unwrap();
        assert_eq!(p720.height, 720);

        let media_pl = "#EXTM3U\n#EXT-X-MAP:URI=\"init.mp4\"\n#EXTINF:2.0,\nseg01.ts\n#EXTINF:5.9,\nhttps://rr1.googlevideo.com/videoplayback/id/abc/playlist/index.m3u8/govp/slices%3D0-100/file/seg.ts\n";
        let rew = rewrite_m3u8(media_pl, "https://cdn.example.com/live/sub.m3u8", "https://www.twitch.tv/", 45123);
        assert!(rew.contains("http://127.0.0.1:45123/seg?u="));
        assert!(!rew.contains("http://127.0.0.1:45123/m3u8?u="));
        assert!(rew.contains("init.mp4"));
        assert!(rew.contains("seg01.ts"));
    }

    #[tokio::test]
    async fn test_twitch_and_kick_live_resolve() {
        let tw = crate::platforms::twitch::twitch_get_streams("ES".into(), Some(48))
            .await
            .expect("twitch_get_streams should succeed");
        assert!(tw.len() >= 25, "expected paginated Twitch ES streams, got {}", tw.len());
        let tw_res = crate::platforms::twitch::twitch_resolve_stream(tw[0].login.clone(), Some("720".into()), Some(false))
            .await
            .expect("twitch_resolve_stream should succeed");
        assert!(tw_res.proxy_url.starts_with("http://127.0.0.1:"));
        assert!(!tw_res.variants.is_empty());

        let m3u8_resp = shared_http().get(&tw_res.proxy_url).send().await.expect("proxy fetch");
        assert!(m3u8_resp.status().is_success());
        let txt = m3u8_resp.text().await.unwrap();
        assert!(txt.contains("#EXTM3U"));

        let kk = crate::platforms::kick::kick_get_streams("ES".into(), Some(6))
            .await
            .expect("kick_get_streams should succeed");
        assert!(!kk.is_empty(), "expected live Kick ES streams");
        let kk_res = crate::platforms::kick::kick_resolve_stream(kk[0].login.clone(), Some("best".into()), Some(false))
            .await
            .expect("kick_resolve_stream should succeed");
        assert!(kk_res.proxy_url.starts_with("http://127.0.0.1:"));
        assert!(tw_res.variants.iter().all(|v| !v.is_audio_only));
        assert!(kk_res.variants.iter().all(|v| !v.is_audio_only));

        // Verify Kick channel messages endpoint returns real chat messages
        let ch_json = crate::platforms::kick::fetch_kick_json(&format!("https://kick.com/api/v2/channels/{}", kk[0].login))
            .await
            .expect("kick channel json");
        let ch_id = ch_json["id"].as_u64().expect("kick channel id");
        let msgs_json = crate::platforms::kick::fetch_kick_json(&format!("https://kick.com/api/v2/channels/{ch_id}/messages"))
            .await
            .expect("kick messages json");
        let msg_count = msgs_json.pointer("/data/messages").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0);
        assert!(msg_count > 0, "expected real Kick chat messages");

        let srch_aa = crate::platforms::kick::kick_search_channels("aa".into())
            .await
            .expect("kick_search_channels aa");
        assert!(!srch_aa.streams.is_empty(), "expected live streams for 'aa'");
        assert!(srch_aa.channels.len() > 1, "expected multiple channels for 'aa'");

        let srch = crate::platforms::kick::kick_search_channels("rakyzlol".into())
            .await
            .expect("kick_search_channels should succeed");
        let rakyz = srch.channels.iter().find(|c| c.login == "rakyzlol").expect("rakyzlol found");
        assert!(rakyz.followers > 0, "expected followers on Kick search");

        let tw_srch = crate::platforms::twitch::twitch_search_channels("ibai".into())
            .await
            .expect("twitch_search_channels");
        assert!(!tw_srch.channels.is_empty());

        println!("VERIFIED TWITCH={} (total={} streams) KICK={} (aa streams={} chs={}, {} chat msgs, rakyz={} followers)", tw[0].login, tw.len(), kk[0].login, srch_aa.streams.len(), srch_aa.channels.len(), msg_count, rakyz.followers);
    }
}

