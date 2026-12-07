use crate::hls_proxy::{
    ensure_proxy_started, extract_attr, extract_attr_unquoted, make_proxy_m3u8_url,
    register_media_url, shared_http,
};
use crate::yt_auth::{build_innertube_headers, extract_text_val, is_authenticated};
use crate::yt_service::{
    find_ytdlp_exe, get_yt_visitor_data, is_visionos_gated, mark_visionos_gated, run_ytdlp_dump,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const YTM_ORIGIN: &str = "https://music.youtube.com";
const YTM_CLIENT_NAME_ID: &str = "67";
const YTM_CLIENT_VERSION: &str = "1.20250310.01.00";
const YTM_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtmTrack {
    pub video_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: String,
    pub duration_sec: u64,
    pub artwork: String,
    pub playlist_id: Option<String>,
    pub browse_id: Option<String>,
    pub kind: String,
    pub is_explicit: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtmShelf {
    pub title: String,
    pub subtitle: String,
    pub items: Vec<YtmTrack>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtmHomeResponse {
    pub shelves: Vec<YtmShelf>,
    pub tracks: Vec<YtmTrack>,
    pub authenticated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtmSearchResponse {
    pub query: String,
    pub shelves: Vec<YtmShelf>,
    pub tracks: Vec<YtmTrack>,
    pub collections: Vec<YtmTrack>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtmPlaylistResponse {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub artwork: String,
    pub tracks: Vec<YtmTrack>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtmAudioStream {
    pub video_id: String,
    pub stream_url: String,
    pub is_hls: bool,
    pub mime_type: String,
    pub bitrate: u64,
    pub title: String,
    pub artist: String,
    pub artwork: String,
    pub duration_sec: u64,
    pub resolver: String,
}

struct CachedHomeEntry {
    created: Instant,
    authenticated: bool,
    payload: YtmHomeResponse,
}

struct CachedAudioEntry {
    created: Instant,
    raw_audio_url: String,
    is_hls: bool,
    mime_type: String,
    bitrate: u64,
    headers: Vec<(String, String)>,
    title: String,
    artist: String,
    artwork: String,
    duration_sec: u64,
    resolver: String,
}

static YTM_HOME_CACHE: OnceLock<Mutex<Option<CachedHomeEntry>>> = OnceLock::new();
static YTM_LIBRARY_CACHE: OnceLock<Mutex<Option<CachedHomeEntry>>> = OnceLock::new();
static YTM_HISTORY_CACHE: OnceLock<Mutex<Option<CachedHomeEntry>>> = OnceLock::new();
static YTM_AUDIO_CACHE: OnceLock<Mutex<HashMap<String, CachedAudioEntry>>> = OnceLock::new();

fn home_cache() -> &'static Mutex<Option<CachedHomeEntry>> {
    YTM_HOME_CACHE.get_or_init(|| Mutex::new(None))
}

fn library_cache() -> &'static Mutex<Option<CachedHomeEntry>> {
    YTM_LIBRARY_CACHE.get_or_init(|| Mutex::new(None))
}

fn history_cache() -> &'static Mutex<Option<CachedHomeEntry>> {
    YTM_HISTORY_CACHE.get_or_init(|| Mutex::new(None))
}

fn audio_cache() -> &'static Mutex<HashMap<String, CachedAudioEntry>> {
    YTM_AUDIO_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn ytm_context(visitor_data: Option<&str>) -> Value {
    let mut client = json!({
        "hl": "es",
        "gl": "CL",
        "clientName": "WEB_REMIX",
        "clientVersion": YTM_CLIENT_VERSION,
        "platform": "DESKTOP",
        "userAgent": YTM_USER_AGENT
    });
    if let Some(vd) = visitor_data {
        if !vd.is_empty() {
            client["visitorData"] = Value::String(vd.to_string());
        }
    }
    json!({
        "client": client,
        "user": { "lockedSafetyMode": false }
    })
}

async fn post_ytm_innertube(endpoint: &str, body: Value) -> Result<Value, String> {
    let url = format!("{}/youtubei/v1/{}?prettyPrint=false", YTM_ORIGIN, endpoint);
    let mut headers = build_innertube_headers(YTM_ORIGIN);
    let visitor_data = get_yt_visitor_data(false).await;
    let mut payload = body;
    if payload.get("context").is_none() {
        payload["context"] = ytm_context(visitor_data.as_deref());
    }

    let mut req = shared_http()
        .post(&url)
        .timeout(Duration::from_secs(12))
        .header("Content-Type", "application/json")
        .header("User-Agent", YTM_USER_AGENT)
        .header("Origin", YTM_ORIGIN)
        .header("Referer", format!("{}/", YTM_ORIGIN))
        .header("X-YouTube-Client-Name", YTM_CLIENT_NAME_ID)
        .header("X-YouTube-Client-Version", YTM_CLIENT_VERSION);

    for (k, v) in headers.drain(..) {
        if !k.eq_ignore_ascii_case("Origin")
            && !k.eq_ignore_ascii_case("Referer")
            && !k.eq_ignore_ascii_case("User-Agent")
            && !k.eq_ignore_ascii_case("X-YouTube-Client-Name")
            && !k.eq_ignore_ascii_case("X-YouTube-Client-Version")
        {
            req = req.header(&k, &v);
        }
    }
    if let Some(vd) = &visitor_data {
        if !vd.is_empty() {
            req = req.header("X-Goog-Visitor-Id", vd.as_str());
        }
    }

    let resp = req
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("YT Music network error ({}): {}", endpoint, e))?;

    if !resp.status().is_success() {
        return Err(format!("YT Music HTTP {} on {}", resp.status(), endpoint));
    }

    resp.json::<Value>()
        .await
        .map_err(|e| format!("YT Music JSON parse error ({}): {}", endpoint, e))
}

fn pick_best_thumb(val: &Value, video_id_fallback: Option<&str>) -> String {
    let mut best = String::new();
    let mut best_w = 0u64;
    let arr = val
        .get("thumbnails")
        .and_then(|v| v.as_array())
        .or_else(|| val.as_array());
    if let Some(items) = arr {
        for item in items {
            if let Some(url) = item.get("url").and_then(|u| u.as_str()) {
                let w = item.get("width").and_then(|n| n.as_u64()).unwrap_or(0);
                if w >= best_w || best.is_empty() {
                    best = if url.starts_with("//") {
                        format!("https:{}", url)
                    } else {
                        url.to_string()
                    };
                    best_w = w;
                }
            }
        }
    }
    if best.is_empty() {
        if let Some(vid) = video_id_fallback {
            if !vid.is_empty() {
                return format!("https://i.ytimg.com/vi/{}/hqdefault.jpg", vid);
            }
        }
    }
    best
}

fn parse_duration_seconds(text: &str) -> u64 {
    let parts: Vec<&str> = text.trim().split(':').collect();
    match parts.len() {
        2 => {
            let m = parts[0].trim().parse::<u64>().unwrap_or(0);
            let s = parts[1].trim().parse::<u64>().unwrap_or(0);
            m * 60 + s
        }
        3 => {
            let h = parts[0].trim().parse::<u64>().unwrap_or(0);
            let m = parts[1].trim().parse::<u64>().unwrap_or(0);
            let s = parts[2].trim().parse::<u64>().unwrap_or(0);
            h * 3600 + m * 60 + s
        }
        _ => 0,
    }
}

fn looks_like_duration(s: &str) -> bool {
    let t = s.trim();
    if t.is_empty() || !t.contains(':') {
        return false;
    }
    t.chars().all(|c| c.is_ascii_digit() || c == ':')
}

fn extract_runs_parts(runs_val: &Value) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(arr) = runs_val.get("runs").and_then(|r| r.as_array()) {
        for r in arr {
            if let Some(t) = r.get("text").and_then(|x| x.as_str()) {
                let clean = t.trim();
                if !clean.is_empty() && clean != "•" && clean != "·" && clean != "-" && clean != "," {
                    out.push(clean.to_string());
                }
            }
        }
    }
    out
}

fn is_noise_meta(part: &str) -> bool {
    let low = part.to_lowercase();
    looks_like_duration(part)
        || low.contains("reproducci")
        || low.contains("view")
        || low.contains("oyentes")
        || low.contains("listener")
        || low == "canción"
        || low == "song"
        || low == "video"
        || low == "álbum"
        || low == "album"
        || low == "sencillo"
        || low == "single"
        || low == "ep"
        || low == "playlist"
        || low == "lista"
}

fn split_artist_album_duration(parts: &[String]) -> (String, String, String) {
    let mut duration = String::new();
    let mut clean: Vec<String> = Vec::new();
    for p in parts {
        if looks_like_duration(p) && duration.is_empty() {
            duration = p.trim().to_string();
        } else if !is_noise_meta(p) {
            clean.push(p.clone());
        }
    }
    let artist = clean.first().cloned().unwrap_or_default();
    let album = if clean.len() >= 2 {
        clean[1].clone()
    } else {
        String::new()
    };
    (artist, album, duration)
}

fn has_explicit_badge(item: &Value) -> bool {
    if let Some(badges) = item.get("badges").and_then(|b| b.as_array()) {
        for b in badges {
            if let Some(icon_type) = b
                .pointer("/musicInlineBadgeRenderer/icon/iconType")
                .and_then(|v| v.as_str())
            {
                if icon_type.contains("EXPLICIT") {
                    return true;
                }
            }
        }
    }
    false
}

fn extract_nav_ids(nav: &Value) -> (Option<String>, Option<String>, Option<String>) {
    let video_id = nav
        .pointer("/watchEndpoint/videoId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let playlist_id = nav
        .pointer("/watchEndpoint/playlistId")
        .or_else(|| nav.pointer("/watchPlaylistEndpoint/playlistId"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let browse_id = nav
        .pointer("/browseEndpoint/browseId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    (video_id, playlist_id, browse_id)
}

fn parse_two_row_item(r: &Value) -> Option<YtmTrack> {
    let title = extract_text_val(r.get("title")?);
    if title.is_empty() {
        return None;
    }

    let (mut video_id, mut playlist_id, mut browse_id) =
        extract_nav_ids(r.get("navigationEndpoint").unwrap_or(&Value::Null));

    if video_id.is_none() && playlist_id.is_none() {
        let overlay_nav = r
            .pointer("/thumbnailOverlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint")
            .unwrap_or(&Value::Null);
        let (ov_vid, ov_pl, ov_br) = extract_nav_ids(overlay_nav);
        if ov_vid.is_some() {
            video_id = ov_vid;
        }
        if ov_pl.is_some() {
            playlist_id = ov_pl;
        }
        if browse_id.is_none() {
            browse_id = ov_br;
        }
    }

    let vid_str = video_id.unwrap_or_default();
    let is_collection = vid_str.is_empty() && (playlist_id.is_some() || browse_id.is_some());
    if vid_str.is_empty() && !is_collection {
        return None;
    }
    if let Some(ref bid) = browse_id {
        if bid.starts_with("UC") && playlist_id.is_none() && vid_str.is_empty() {
            return None;
        }
    }

    let parts = r
        .get("subtitle")
        .map(extract_runs_parts)
        .unwrap_or_default();
    let (mut artist, album, duration) = split_artist_album_duration(&parts);
    if artist.is_empty() {
        artist = extract_text_val(r.get("subtitle").unwrap_or(&Value::Null));
    }

    let artwork = r
        .pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail")
        .map(|v| pick_best_thumb(v, if vid_str.is_empty() { None } else { Some(&vid_str) }))
        .unwrap_or_default();

    Some(YtmTrack {
        video_id: vid_str,
        title,
        artist: if artist.is_empty() {
            "YouTube Music".to_string()
        } else {
            artist
        },
        album,
        duration_sec: parse_duration_seconds(&duration),
        duration,
        artwork,
        playlist_id,
        browse_id,
        kind: if is_collection {
            "playlist".to_string()
        } else {
            "song".to_string()
        },
        is_explicit: has_explicit_badge(r),
    })
}

fn parse_responsive_list_item(r: &Value) -> Option<YtmTrack> {
    let flex = r.get("flexColumns").and_then(|c| c.as_array())?;
    let first_col = flex
        .first()
        .and_then(|c| c.get("musicResponsiveListItemFlexColumnRenderer"))?;
    let title = extract_text_val(first_col.get("text")?);
    if title.is_empty() {
        return None;
    }

    let mut video_id = r
        .pointer("/playlistItemData/videoId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let overlay_nav = r
        .pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint")
        .unwrap_or(&Value::Null);
    let (ov_vid, ov_pl, ov_br) = extract_nav_ids(overlay_nav);
    if video_id.is_none() {
        video_id = ov_vid;
    }
    let mut playlist_id = ov_pl;
    let mut browse_id = ov_br;

    if let Some(title_nav) = first_col
        .pointer("/text/runs/0/navigationEndpoint")
        .or_else(|| r.get("navigationEndpoint"))
    {
        let (tv, tp, tb) = extract_nav_ids(title_nav);
        if video_id.is_none() {
            video_id = tv;
        }
        if playlist_id.is_none() {
            playlist_id = tp;
        }
        if browse_id.is_none() {
            browse_id = tb;
        }
    }

    let vid_str = video_id.unwrap_or_default();
    let is_collection = vid_str.is_empty() && (playlist_id.is_some() || browse_id.is_some());
    if vid_str.is_empty() && !is_collection {
        return None;
    }
    if let Some(ref bid) = browse_id {
        if bid.starts_with("UC") && playlist_id.is_none() && vid_str.is_empty() {
            return None;
        }
    }

    let mut meta_parts: Vec<String> = Vec::new();
    for col in flex.iter().skip(1) {
        if let Some(t) = col
            .get("musicResponsiveListItemFlexColumnRenderer")
            .and_then(|x| x.get("text"))
        {
            meta_parts.extend(extract_runs_parts(t));
        }
    }
    if let Some(fixed) = r.get("fixedColumns").and_then(|c| c.as_array()) {
        for col in fixed {
            if let Some(t) = col
                .get("musicResponsiveListItemFixedColumnRenderer")
                .and_then(|x| x.get("text"))
            {
                meta_parts.extend(extract_runs_parts(t));
            }
        }
    }

    let (artist, album, duration) = split_artist_album_duration(&meta_parts);
    let artwork = r
        .pointer("/thumbnail/musicThumbnailRenderer/thumbnail")
        .map(|v| pick_best_thumb(v, if vid_str.is_empty() { None } else { Some(&vid_str) }))
        .unwrap_or_else(|| {
            if !vid_str.is_empty() {
                format!("https://i.ytimg.com/vi/{}/hqdefault.jpg", vid_str)
            } else {
                String::new()
            }
        });

    Some(YtmTrack {
        video_id: vid_str,
        title,
        artist: if artist.is_empty() {
            "YouTube Music".to_string()
        } else {
            artist
        },
        album,
        duration_sec: parse_duration_seconds(&duration),
        duration,
        artwork,
        playlist_id,
        browse_id,
        kind: if is_collection {
            "playlist".to_string()
        } else {
            "song".to_string()
        },
        is_explicit: has_explicit_badge(r),
    })
}

fn parse_playlist_panel_video(r: &Value) -> Option<YtmTrack> {
    let target = r
        .get("playlistPanelVideoWrapperRenderer")
        .and_then(|w| w.pointer("/primaryRenderer/playlistPanelVideoRenderer"))
        .or_else(|| r.get("playlistPanelVideoRenderer"))
        .unwrap_or(r);

    let video_id = target
        .get("videoId")
        .and_then(|v| v.as_str())
        .or_else(|| target.pointer("/navigationEndpoint/watchEndpoint/videoId").and_then(|v| v.as_str()))?
        .to_string();
    if video_id.is_empty() {
        return None;
    }

    let title = extract_text_val(target.get("title")?);
    if title.is_empty() {
        return None;
    }

    let parts = target
        .get("longBylineText")
        .or_else(|| target.get("shortBylineText"))
        .map(extract_runs_parts)
        .unwrap_or_default();
    let (mut artist, album, mut duration) = split_artist_album_duration(&parts);
    if artist.is_empty() {
        artist = extract_text_val(
            target
                .get("shortBylineText")
                .or_else(|| target.get("longBylineText"))
                .unwrap_or(&Value::Null),
        );
    }
    if duration.is_empty() {
        if let Some(len) = target.get("lengthText") {
            let d = extract_text_val(len);
            if looks_like_duration(&d) {
                duration = d;
            }
        }
    }

    let artwork = target
        .get("thumbnail")
        .map(|v| pick_best_thumb(v, Some(&video_id)))
        .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{}/hqdefault.jpg", video_id));

    let playlist_id = target
        .pointer("/navigationEndpoint/watchEndpoint/playlistId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    Some(YtmTrack {
        video_id,
        title,
        artist: if artist.is_empty() {
            "YouTube Music".to_string()
        } else {
            artist
        },
        album,
        duration_sec: parse_duration_seconds(&duration),
        duration,
        artwork,
        playlist_id,
        browse_id: None,
        kind: "song".to_string(),
        is_explicit: has_explicit_badge(target),
    })
}

fn parse_shelf_content_item(item: &Value) -> Option<YtmTrack> {
    if let Some(two) = item.get("musicTwoRowItemRenderer") {
        return parse_two_row_item(two);
    }
    if let Some(resp) = item.get("musicResponsiveListItemRenderer") {
        return parse_responsive_list_item(resp);
    }
    None
}

fn collect_shelves_recursive(val: &Value, shelves: &mut Vec<YtmShelf>) {
    match val {
        Value::Object(map) => {
            if let Some(cs) = map.get("musicCarouselShelfRenderer") {
                let title = cs
                    .pointer("/header/musicCarouselShelfBasicHeaderRenderer/title")
                    .map(extract_text_val)
                    .unwrap_or_default();
                let subtitle = cs
                    .pointer("/header/musicCarouselShelfBasicHeaderRenderer/strapline")
                    .map(extract_text_val)
                    .unwrap_or_default();
                let mut items = Vec::new();
                if let Some(arr) = cs.get("contents").and_then(|c| c.as_array()) {
                    for it in arr {
                        if let Some(tr) = parse_shelf_content_item(it) {
                            items.push(tr);
                        }
                    }
                }
                if !items.is_empty() {
                    shelves.push(YtmShelf {
                        title: if title.is_empty() {
                            "Selección musical".to_string()
                        } else {
                            title
                        },
                        subtitle,
                        items,
                    });
                }
                return;
            }
            if let Some(ms) = map.get("musicShelfRenderer") {
                let title = ms.get("title").map(extract_text_val).unwrap_or_default();
                let mut items = Vec::new();
                if let Some(arr) = ms.get("contents").and_then(|c| c.as_array()) {
                    for it in arr {
                        if let Some(tr) = parse_shelf_content_item(it) {
                            items.push(tr);
                        }
                    }
                }
                if !items.is_empty() {
                    shelves.push(YtmShelf {
                        title: if title.is_empty() {
                            "Canciones".to_string()
                        } else {
                            title
                        },
                        subtitle: String::new(),
                        items,
                    });
                }
                return;
            }
            if let Some(pl) = map.get("musicPlaylistShelfRenderer") {
                let mut items = Vec::new();
                if let Some(arr) = pl.get("contents").and_then(|c| c.as_array()) {
                    for it in arr {
                        if let Some(tr) = parse_shelf_content_item(it) {
                            items.push(tr);
                        }
                    }
                }
                if !items.is_empty() {
                    shelves.push(YtmShelf {
                        title: "Lista".to_string(),
                        subtitle: String::new(),
                        items,
                    });
                }
                return;
            }
            if let Some(gs) = map.get("gridRenderer") {
                let mut items = Vec::new();
                if let Some(arr) = gs.get("items").and_then(|c| c.as_array()) {
                    for it in arr {
                        if let Some(tr) = parse_shelf_content_item(it) {
                            items.push(tr);
                        }
                    }
                }
                if !items.is_empty() {
                    shelves.push(YtmShelf {
                        title: "Biblioteca".to_string(),
                        subtitle: String::new(),
                        items,
                    });
                }
                return;
            }
            for (_, v) in map {
                collect_shelves_recursive(v, shelves);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_shelves_recursive(v, shelves);
            }
        }
        _ => {}
    }
}

fn find_first_continuation(val: &Value) -> Option<String> {
    match val {
        Value::Object(map) => {
            if let Some(tok) = val
                .pointer("/nextContinuationData/continuation")
                .and_then(|v| v.as_str())
            {
                if !tok.is_empty() {
                    return Some(tok.to_string());
                }
            }
            for (_, v) in map {
                if let Some(found) = find_first_continuation(v) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(arr) => {
            for v in arr {
                if let Some(found) = find_first_continuation(v) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn flatten_playable_tracks(shelves: &[YtmShelf]) -> Vec<YtmTrack> {
    let mut out = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for s in shelves {
        for item in &s.items {
            if !item.video_id.is_empty() && seen.insert(item.video_id.clone()) {
                out.push(item.clone());
            }
        }
    }
    out
}

async fn fetch_browse_shelves(browse_id: &str, with_continuation: bool) -> Result<Vec<YtmShelf>, String> {
    let resp = post_ytm_innertube(
        "browse",
        json!({
            "browseId": browse_id
        }),
    )
    .await?;

    let mut shelves = Vec::new();
    collect_shelves_recursive(&resp, &mut shelves);

    if with_continuation && shelves.len() < 4 {
        if let Some(cont) = find_first_continuation(&resp) {
            if let Ok(cont_resp) = post_ytm_innertube(
                "browse",
                json!({ "continuation": cont }),
            )
            .await
            {
                collect_shelves_recursive(&cont_resp, &mut shelves);
            }
        }
    }

    Ok(shelves)
}

#[tauri::command]
pub async fn ytm_get_home(force: Option<bool>) -> Result<YtmHomeResponse, String> {
    let auth = is_authenticated();
    if force != Some(true) {
        let guard = home_cache().lock().unwrap();
        if let Some(c) = guard.as_ref() {
            if c.authenticated == auth
                && c.created.elapsed() < Duration::from_secs(300)
                && !c.payload.shelves.is_empty()
            {
                return Ok(c.payload.clone());
            }
        }
    }

    let mut shelves = fetch_browse_shelves("FEmusic_home", true).await.unwrap_or_default();

    // If InnerTube guest home returned sparse/empty shelves, fill with live YT Music chart/mood searches
    if shelves.is_empty() {
        for (label, query) in [
            ("Tendencias musicales", "Top hits 2025"),
            ("Electrónica y synth", "Daft Punk synthwave"),
            ("Lo-fi & Focus", "Lofi chill beats"),
        ] {
            if let Ok(sr) = ytm_search(query.to_string(), Some("songs".to_string())).await {
                if !sr.tracks.is_empty() {
                    shelves.push(YtmShelf {
                        title: label.to_string(),
                        subtitle: "YouTube Music".to_string(),
                        items: sr.tracks.into_iter().take(12).collect(),
                    });
                }
            }
        }
    }

    let tracks = flatten_playable_tracks(&shelves);
    let payload = YtmHomeResponse {
        shelves,
        tracks,
        authenticated: auth,
    };

    if !payload.shelves.is_empty() {
        let mut guard = home_cache().lock().unwrap();
        *guard = Some(CachedHomeEntry {
            created: Instant::now(),
            authenticated: auth,
            payload: payload.clone(),
        });
    }

    Ok(payload)
}

#[tauri::command]
pub async fn ytm_search(query: String, filter: Option<String>) -> Result<YtmSearchResponse, String> {
    let clean_query = query.trim().to_string();
    if clean_query.is_empty() {
        return Ok(YtmSearchResponse {
            query: clean_query,
            shelves: Vec::new(),
            tracks: Vec::new(),
            collections: Vec::new(),
        });
    }

    let filter_key = filter.as_deref().unwrap_or("all").trim().to_lowercase();
    let mut body = json!({ "query": clean_query });
    let params = match filter_key.as_str() {
        "songs" => Some("EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D"),
        "videos" => Some("EgWKAQIQAWoKEAkQBRAKEAMQBA%3D%3D"),
        "albums" => Some("EgWKAQIYAWoKEAkQBRAKEAMQBA%3D%3D"),
        "playlists" => Some("EgWKAQIoAWoKEAkQBRAKEAMQBA%3D%3D"),
        _ => None,
    };
    if let Some(p) = params {
        body["params"] = Value::String(p.to_string());
    }

    let resp = post_ytm_innertube("search", body).await?;
    let mut shelves = Vec::new();
    collect_shelves_recursive(&resp, &mut shelves);

    let mut tracks = Vec::new();
    let mut collections = Vec::new();
    let mut seen_tracks = HashSet::new();
    let mut seen_collections = HashSet::new();

    for s in &shelves {
        for item in &s.items {
            if !item.video_id.is_empty() {
                if seen_tracks.insert(item.video_id.clone()) {
                    tracks.push(item.clone());
                }
            } else {
                let key = item
                    .browse_id
                    .as_deref()
                    .or(item.playlist_id.as_deref())
                    .unwrap_or("")
                    .to_string();
                if !key.is_empty() && seen_collections.insert(key) {
                    collections.push(item.clone());
                }
            }
        }
    }

    Ok(YtmSearchResponse {
        query: clean_query,
        shelves,
        tracks,
        collections,
    })
}

#[tauri::command]
pub async fn ytm_get_library(force: Option<bool>) -> Result<YtmHomeResponse, String> {
    let auth = is_authenticated();
    if !auth {
        return Ok(YtmHomeResponse {
            shelves: Vec::new(),
            tracks: Vec::new(),
            authenticated: false,
        });
    }

    if force != Some(true) {
        let guard = library_cache().lock().unwrap();
        if let Some(c) = guard.as_ref() {
            if c.authenticated && c.created.elapsed() < Duration::from_secs(180) {
                return Ok(c.payload.clone());
            }
        }
    }

    let mut shelves = fetch_browse_shelves("FEmusic_liked_videos", false)
        .await
        .unwrap_or_default();
    if let Some(first) = shelves.first_mut() {
        if first.title == "Lista" || first.title == "Canciones" {
            first.title = "Me gusta en YouTube Music".to_string();
        }
    }
    if let Ok(playlists) = fetch_browse_shelves("FEmusic_liked_playlists", false).await {
        for mut s in playlists {
            if s.title == "Biblioteca" || s.title == "Lista" {
                s.title = "Tus playlists y álbumes".to_string();
            }
            shelves.push(s);
        }
    }

    let tracks = flatten_playable_tracks(&shelves);
    let payload = YtmHomeResponse {
        shelves,
        tracks,
        authenticated: true,
    };

    let mut guard = library_cache().lock().unwrap();
    *guard = Some(CachedHomeEntry {
        created: Instant::now(),
        authenticated: true,
        payload: payload.clone(),
    });

    Ok(payload)
}

#[tauri::command]
pub async fn ytm_get_history(force: Option<bool>) -> Result<YtmHomeResponse, String> {
    let auth = is_authenticated();
    if !auth {
        return Ok(YtmHomeResponse {
            shelves: Vec::new(),
            tracks: Vec::new(),
            authenticated: false,
        });
    }

    if force != Some(true) {
        let guard = history_cache().lock().unwrap();
        if let Some(c) = guard.as_ref() {
            if c.authenticated && c.created.elapsed() < Duration::from_secs(120) {
                return Ok(c.payload.clone());
            }
        }
    }

    let shelves = fetch_browse_shelves("FEmusic_history", false)
        .await
        .unwrap_or_default();
    let tracks = flatten_playable_tracks(&shelves);
    let payload = YtmHomeResponse {
        shelves,
        tracks,
        authenticated: true,
    };

    let mut guard = history_cache().lock().unwrap();
    *guard = Some(CachedHomeEntry {
        created: Instant::now(),
        authenticated: true,
        payload: payload.clone(),
    });

    Ok(payload)
}

fn collect_panel_tracks(val: &Value, out: &mut Vec<YtmTrack>, seen: &mut HashSet<String>) {
    match val {
        Value::Object(map) => {
            if map.contains_key("playlistPanelVideoRenderer")
                || map.contains_key("playlistPanelVideoWrapperRenderer")
            {
                if let Some(tr) = parse_playlist_panel_video(val) {
                    if seen.insert(tr.video_id.clone()) {
                        out.push(tr);
                    }
                }
                return;
            }
            for (_, v) in map {
                collect_panel_tracks(v, out, seen);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_panel_tracks(v, out, seen);
            }
        }
        _ => {}
    }
}

#[tauri::command]
pub async fn ytm_get_radio(
    video_id: String,
    playlist_id: Option<String>,
) -> Result<Vec<YtmTrack>, String> {
    let vid = video_id.trim();
    if vid.is_empty() {
        return Ok(Vec::new());
    }
    let pl = playlist_id
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("RDAMVM{}", vid));

    let resp = post_ytm_innertube(
        "next",
        json!({
            "videoId": vid,
            "playlistId": pl,
            "enablePersistentPlaylistPanel": true,
            "isAudioOnly": true
        }),
    )
    .await?;

    let mut tracks = Vec::new();
    let mut seen = HashSet::new();
    collect_panel_tracks(&resp, &mut tracks, &mut seen);
    Ok(tracks)
}

#[tauri::command]
pub async fn ytm_get_playlist(
    browse_id: Option<String>,
    playlist_id: Option<String>,
) -> Result<YtmPlaylistResponse, String> {
    let raw_pl = playlist_id.as_deref().map(str::trim).unwrap_or("");
    let raw_br = browse_id.as_deref().map(str::trim).unwrap_or("");

    let target_browse_id = if !raw_br.is_empty() {
        raw_br.to_string()
    } else if !raw_pl.is_empty() {
        if raw_pl.starts_with("VL") || raw_pl.starts_with("MPREb_") || raw_pl.starts_with("OLAK") {
            raw_pl.to_string()
        } else {
            format!("VL{}", raw_pl)
        }
    } else {
        return Err("Falta browse_id o playlist_id para cargar la colección".to_string());
    };

    let resp = post_ytm_innertube(
        "browse",
        json!({
            "browseId": target_browse_id
        }),
    )
    .await?;

    let header = resp
        .pointer("/header/musicResponsiveHeaderRenderer")
        .or_else(|| resp.pointer("/header/musicDetailHeaderRenderer"))
        .or_else(|| {
            resp.pointer("/contents/twoColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents/0/musicResponsiveHeaderRenderer")
        });

    let title = header
        .and_then(|h| h.get("title"))
        .map(extract_text_val)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Colección de música".to_string());

    let subtitle = header
        .and_then(|h| h.get("subtitle"))
        .map(extract_text_val)
        .unwrap_or_default();

    let mut artwork = header
        .and_then(|h| h.pointer("/thumbnail/musicThumbnailRenderer/thumbnail"))
        .or_else(|| header.and_then(|h| h.pointer("/thumbnail/croppedSquareThumbnailRenderer/thumbnail")))
        .map(|v| pick_best_thumb(v, None))
        .unwrap_or_default();

    let mut shelves = Vec::new();
    collect_shelves_recursive(&resp, &mut shelves);
    let mut tracks = flatten_playable_tracks(&shelves);

    if tracks.is_empty() && !raw_pl.is_empty() {
        if let Ok(next_resp) = post_ytm_innertube(
            "next",
            json!({
                "playlistId": raw_pl,
                "enablePersistentPlaylistPanel": true,
                "isAudioOnly": true
            }),
        )
        .await
        {
            let mut seen = HashSet::new();
            collect_panel_tracks(&next_resp, &mut tracks, &mut seen);
        }
    }

    if artwork.is_empty() {
        if let Some(first) = tracks.first() {
            artwork = first.artwork.clone();
        }
    }

    Ok(YtmPlaylistResponse {
        id: target_browse_id,
        title,
        subtitle,
        artwork,
        tracks,
    })
}

async fn resolve_visionos_hls_audio(video_id: &str) -> Result<CachedAudioEntry, String> {
    if is_visionos_gated() {
        return Err("VISIONOS en pausa por bot-check".to_string());
    }
    const VISIONOS_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
    let mut visitor = get_yt_visitor_data(false).await;
    let url = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
    let mut json_ok: Option<Value> = None;
    let mut last_err = String::new();

    for attempt in 0..2 {
        let mut client_obj = json!({
            "clientName": "VISIONOS",
            "clientVersion": "1.02",
            "deviceMake": "Apple",
            "deviceModel": "RealityDevice17,1",
            "userAgent": VISIONOS_UA,
            "osName": "visionOS",
            "osVersion": "26.5.23O471",
            "hl": "en"
        });
        if let Some(vd) = visitor.as_deref() {
            if !vd.is_empty() {
                client_obj["visitorData"] = Value::String(vd.to_string());
            }
        }

        let body = json!({
            "context": {
                "client": client_obj
            },
            "videoId": video_id,
            "contentCheckOk": true,
            "racyCheckOk": true
        });

        let mut req = shared_http()
            .post(url)
            .timeout(Duration::from_secs(7))
            .header("Content-Type", "application/json")
            .header("User-Agent", VISIONOS_UA)
            .header("X-YouTube-Client-Name", "101")
            .header("X-YouTube-Client-Version", "1.02");

        if let Some(vd) = visitor.as_deref() {
            if !vd.is_empty() {
                req = req.header("X-Goog-Visitor-Id", vd);
            }
        }

        let resp = req
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("VISIONOS player error: {}", e))?;
        if !resp.status().is_success() {
            last_err = format!("VISIONOS player HTTP {}", resp.status());
            if attempt == 0 {
                continue;
            }
            return Err(last_err);
        }

        let parsed: Value = resp
            .json()
            .await
            .map_err(|e| format!("VISIONOS JSON error: {}", e))?;

        let status = parsed
            .pointer("/playabilityStatus/status")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if status == "OK" {
            json_ok = Some(parsed);
            break;
        }
        let reason = parsed
            .pointer("/playabilityStatus/reason")
            .and_then(|v| v.as_str())
            .unwrap_or("No disponible en VISIONOS");
        last_err = format!("VISIONOS {}: {}", status, reason);
        if status == "LOGIN_REQUIRED" {
            mark_visionos_gated();
            return Err(last_err);
        }
        if attempt == 0 {
            if let Some(fresh_vd) = get_yt_visitor_data(true).await {
                visitor = Some(fresh_vd);
                continue;
            }
        }
        break;
    }

    let json = json_ok.ok_or_else(|| {
        if last_err.is_empty() {
            "No disponible en VISIONOS".to_string()
        } else {
            last_err
        }
    })?;

    let hls_manifest_url = json
        .pointer("/streamingData/hlsManifestUrl")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Sin hlsManifestUrl en VISIONOS".to_string())?;

    let m3u8_resp = shared_http()
        .get(hls_manifest_url)
        .timeout(Duration::from_secs(6))
        .header("User-Agent", VISIONOS_UA)
        .send()
        .await
        .map_err(|e| format!("Master HLS fetch error: {}", e))?;
    if !m3u8_resp.status().is_success() {
        return Err(format!("Master HLS HTTP {}", m3u8_resp.status()));
    }
    let master_text = m3u8_resp
        .text()
        .await
        .map_err(|e| format!("Master HLS text error: {}", e))?;

    let mut best_audio_uri = String::new();
    let mut best_score: i32 = -1;

    for line in master_text.lines() {
        let t = line.trim();
        if !t.starts_with("#EXT-X-MEDIA:") || !t.contains("TYPE=AUDIO") {
            continue;
        }
        let Some(uri) = extract_attr(t, "URI") else {
            continue;
        };
        let mut score: i32 = 0;
        let is_default = extract_attr_unquoted(t, "DEFAULT")
            .map(|v| v.eq_ignore_ascii_case("YES"))
            .unwrap_or(false);
        let is_auto = extract_attr_unquoted(t, "AUTOSELECT")
            .map(|v| v.eq_ignore_ascii_case("YES"))
            .unwrap_or(false);
        if is_default {
            score += 1000;
        }
        if is_auto {
            score += 200;
        }
        if let Some(gid) = extract_attr(t, "GROUP-ID") {
            if gid == "234" {
                score += 150;
            } else if gid == "233" {
                score += 80;
            }
        }
        if uri.contains("itag=234") || uri.contains("/itag/234/") {
            score += 150;
        }
        let lower = t.to_lowercase();
        if lower.contains("original") {
            score += 2500;
        }
        if !lower.contains("dub") && !lower.contains("doblad") && !lower.contains("descriptive") {
            score += 300;
        } else {
            score -= 1500;
        }
        if score > best_score {
            best_score = score;
            best_audio_uri = uri;
        }
    }

    if best_audio_uri.is_empty() {
        return Err("Master HLS no contiene pista TYPE=AUDIO".to_string());
    }

    let vd = json.pointer("/videoDetails").unwrap_or(&Value::Null);
    let title = vd
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let artist = vd
        .get("author")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let duration_sec = vd
        .get("lengthSeconds")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);
    let artwork = vd
        .get("thumbnail")
        .map(|v| pick_best_thumb(v, Some(video_id)))
        .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{}/hqdefault.jpg", video_id));

    Ok(CachedAudioEntry {
        created: Instant::now(),
        raw_audio_url: best_audio_uri,
        is_hls: true,
        mime_type: "application/vnd.apple.mpegurl".to_string(),
        bitrate: if best_score >= 150 { 128 } else { 64 },
        headers: vec![(
            "Referer".to_string(),
            "https://www.youtube.com/".to_string(),
        )],
        title,
        artist,
        artwork,
        duration_sec,
        resolver: "visionos-hls-audio".to_string(),
    })
}

async fn resolve_ytdlp_audio(video_id: &str) -> Result<CachedAudioEntry, String> {
    let vid = video_id.to_string();
    let use_cookies = is_authenticated();
    let info = tokio::task::spawn_blocking(move || {
        let ytdlp = find_ytdlp_exe().ok_or_else(|| "yt-dlp no disponible".to_string())?;
        let url = format!("https://music.youtube.com/watch?v={}", vid);
        run_ytdlp_dump(&ytdlp, &url, use_cookies, true)
    })
    .await
    .map_err(|e| format!("yt-dlp join error: {}", e))??;

    let formats = info
        .get("formats")
        .and_then(|f| f.as_array())
        .ok_or_else(|| "Sin formatos de audio en yt-dlp".to_string())?;

    let mut best_url = String::new();
    let mut best_score: i64 = -1;
    let mut best_mime = String::from("audio/mp4");
    let mut best_abr: u64 = 128;
    let mut best_headers: Vec<(String, String)> = Vec::new();
    let mut best_is_hls = false;

    for f in formats {
        let vcodec = f.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none");
        let acodec = f.get("acodec").and_then(|v| v.as_str()).unwrap_or("none");
        let protocol = f.get("protocol").and_then(|v| v.as_str()).unwrap_or("");
        if vcodec != "none" || acodec == "none" || protocol.contains("m3u8") {
            continue;
        }
        let Some(url) = f.get("url").and_then(|v| v.as_str()) else {
            continue;
        };
        let abr = f.get("abr").and_then(|v| v.as_f64()).unwrap_or(0.0) as i64;
        let ext = f.get("ext").and_then(|v| v.as_str()).unwrap_or("");
        let mut score = abr + (crate::yt_service::original_audio_score(f) as i64);
        if ext == "m4a" || acodec.contains("mp4a") {
            score += 500;
        } else if ext == "webm" || acodec.contains("opus") {
            score += 350;
        }
        if score > best_score {
            best_score = score;
            best_url = url.to_string();
            best_abr = abr.max(64) as u64;
            best_mime = if ext == "webm" {
                "audio/webm".to_string()
            } else {
                "audio/mp4".to_string()
            };
            best_headers.clear();
            if let Some(hdrs) = f.get("http_headers").and_then(|h| h.as_object()) {
                for (k, v) in hdrs {
                    if let Some(vs) = v.as_str() {
                        best_headers.push((k.clone(), vs.to_string()));
                    }
                }
            }
        }
    }

    if best_url.is_empty() {
        let mut hls_score: i64 = -1;
        for f in formats {
            let vcodec = f.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none");
            let acodec = f.get("acodec").and_then(|v| v.as_str()).unwrap_or("none");
            let protocol = f.get("protocol").and_then(|v| v.as_str()).unwrap_or("");
            let fid = f.get("format_id").and_then(|v| v.as_str()).unwrap_or("");
            let Some(url) = f.get("url").and_then(|v| v.as_str()) else {
                continue;
            };
            if vcodec != "none" || !(protocol.contains("m3u8") || url.contains(".m3u8")) {
                continue;
            }
            if acodec == "none" && !fid.starts_with("234") && !fid.starts_with("233") {
                continue;
            }
            let abr = f.get("abr").or_else(|| f.get("tbr")).and_then(|v| v.as_f64()).unwrap_or(0.0) as i64;
            let mut score = abr;
            if fid.starts_with("234") {
                score += 500;
            } else if fid.starts_with("233") {
                score += 200;
            }
            if !fid.contains("drc") {
                score += 50;
            }
            if score > hls_score {
                hls_score = score;
                best_url = url.to_string();
                best_is_hls = true;
                best_mime = "application/vnd.apple.mpegurl".to_string();
                best_abr = if fid.starts_with("234") || abr >= 100 { 128 } else { 64 };
                best_headers = vec![("Referer".to_string(), "https://www.youtube.com/".to_string())];
            }
        }
    }

    if best_url.is_empty() {
        return Err("No se encontró flujo de audio compatible".to_string());
    }

    let title = info
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let artist = info
        .get("artist")
        .or_else(|| info.get("uploader"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let duration_sec = info.get("duration").and_then(|v| v.as_u64()).unwrap_or(0);
    let artwork = info
        .get("thumbnail")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{}/hqdefault.jpg", video_id));

    Ok(CachedAudioEntry {
        created: Instant::now(),
        raw_audio_url: best_url,
        is_hls: best_is_hls,
        mime_type: best_mime,
        bitrate: best_abr,
        headers: best_headers,
        title,
        artist,
        artwork,
        duration_sec,
        resolver: if best_is_hls { "ytdlp-hls-audio" } else { "ytdlp-audio" }.to_string(),
    })
}

fn materialize_audio_entry(video_id: &str, entry: &CachedAudioEntry, port: u16) -> YtmAudioStream {
    let stream_url = if entry.is_hls {
        make_proxy_m3u8_url(port, &entry.raw_audio_url, "https://www.youtube.com/")
    } else {
        register_media_url(port, &entry.raw_audio_url, entry.headers.clone())
    };
    YtmAudioStream {
        video_id: video_id.to_string(),
        stream_url,
        is_hls: entry.is_hls,
        mime_type: entry.mime_type.clone(),
        bitrate: entry.bitrate,
        title: entry.title.clone(),
        artist: entry.artist.clone(),
        artwork: entry.artwork.clone(),
        duration_sec: entry.duration_sec,
        resolver: entry.resolver.clone(),
    }
}

#[tauri::command]
pub async fn ytm_resolve_audio(video_id: String) -> Result<YtmAudioStream, String> {
    let vid = video_id.trim().to_string();
    if vid.is_empty() {
        return Err("video_id vacío".to_string());
    }
    let port = ensure_proxy_started().await?;

    {
        let guard = audio_cache().lock().unwrap();
        if let Some(cached) = guard.get(&vid) {
            if cached.created.elapsed() < Duration::from_secs(1500) {
                return Ok(materialize_audio_entry(&vid, cached, port));
            }
        }
    }

    let entry = match resolve_visionos_hls_audio(&vid).await {
        Ok(e) => e,
        Err(vision_err) => {
            eprintln!("[YTM] VISIONOS fallback ({}): {}", vid, vision_err);
            resolve_ytdlp_audio(&vid).await?
        }
    };

    let out = materialize_audio_entry(&vid, &entry, port);
    {
        let mut guard = audio_cache().lock().unwrap();
        if guard.len() > 48 {
            guard.clear();
        }
        guard.insert(vid, entry);
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_ytm_home_search_radio_and_audio_resolve() {
        let home = ytm_get_home(Some(true)).await.expect("ytm_get_home failed");
        assert!(!home.shelves.is_empty(), "home shelves should not be empty");
        assert!(!home.tracks.is_empty(), "home tracks should not be empty");

        let sr = ytm_search("Daft Punk Get Lucky".to_string(), Some("songs".to_string()))
            .await
            .expect("ytm_search failed");
        assert!(!sr.tracks.is_empty(), "search tracks should not be empty");
        let first_id = sr.tracks[0].video_id.clone();

        let radio = ytm_get_radio(first_id.clone(), None)
            .await
            .expect("ytm_get_radio failed");
        assert!(!radio.is_empty(), "radio queue should not be empty");

        let stream = ytm_resolve_audio(first_id.clone())
            .await
            .expect("ytm_resolve_audio failed");
        assert!(!stream.stream_url.is_empty(), "stream_url should not be empty");
        println!(
            "[TEST YTM] home_shelves={} search={} radio={} resolved={} ({} kbps)",
            home.shelves.len(),
            sr.tracks.len(),
            radio.len(),
            stream.resolver,
            stream.bitrate
        );
    }
}
