use crate::media::hls_proxy::{
    ensure_proxy_started, extract_attr, extract_attr_unquoted, make_proxy_m3u8_url,
    register_media_url, shared_http,
};
use crate::youtube::auth::{build_innertube_headers, extract_text_val, is_authenticated};
use crate::youtube::video::{
    find_ytdlp_exe, get_yt_visitor_data, is_visionos_gated, note_visionos_login_required,
    note_visionos_ok, run_ytdlp_dump,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tokio::sync::Notify;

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
    #[serde(default)]
    pub artist_id: Option<String>,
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
    #[serde(default)]
    pub artists: Vec<YtmTrack>,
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
pub struct YtmArtistResponse {
    pub id: String,
    pub name: String,
    pub subtitle: String,
    pub description: String,
    pub avatar: String,
    pub banner: String,
    pub tracks: Vec<YtmTrack>,
    pub albums: Vec<YtmTrack>,
    pub singles: Vec<YtmTrack>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtmLyricLine {
    pub start_ms: u64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtmLyricsResponse {
    pub video_id: String,
    pub synced: bool,
    pub lines: Vec<YtmLyricLine>,
    pub plain: String,
    pub source: String,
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
static YTM_AUDIO_INFLIGHT: OnceLock<Mutex<HashMap<String, Arc<Notify>>>> = OnceLock::new();
static YTM_ARTIST_CACHE: OnceLock<Mutex<HashMap<String, (Instant, YtmArtistResponse)>>> = OnceLock::new();
static YTM_LYRICS_CACHE: OnceLock<Mutex<HashMap<String, (Instant, YtmLyricsResponse)>>> = OnceLock::new();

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

fn audio_inflight() -> &'static Mutex<HashMap<String, Arc<Notify>>> {
    YTM_AUDIO_INFLIGHT.get_or_init(|| Mutex::new(HashMap::new()))
}

struct YtmInflightGuard {
    key: String,
    notify: Arc<Notify>,
}

impl Drop for YtmInflightGuard {
    fn drop(&mut self) {
        if !self.key.is_empty() {
            if let Ok(mut map) = audio_inflight().lock() {
                map.remove(&self.key);
            }
        }
        self.notify.notify_waiters();
    }
}

fn artist_cache() -> &'static Mutex<HashMap<String, (Instant, YtmArtistResponse)>> {
    YTM_ARTIST_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn lyrics_cache() -> &'static Mutex<HashMap<String, (Instant, YtmLyricsResponse)>> {
    YTM_LYRICS_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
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

fn is_artist_browse_endpoint(browse_id: &str, nav: Option<&Value>) -> bool {
    if let Some(n) = nav {
        if let Some(pt) = n
            .pointer("/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
            .and_then(|v| v.as_str())
        {
            if pt == "MUSIC_PAGE_TYPE_ARTIST" || pt == "MUSIC_PAGE_TYPE_USER_CHANNEL" {
                return true;
            }
            if pt.starts_with("MUSIC_PAGE_TYPE_ALBUM") || pt.starts_with("MUSIC_PAGE_TYPE_PLAYLIST") {
                return false;
            }
        }
    }
    browse_id.starts_with("UC") || browse_id.starts_with("MPLA")
}

fn extract_artist_id_from_runs(runs_val: &Value) -> Option<String> {
    let arr = runs_val.get("runs").and_then(|r| r.as_array())?;
    for r in arr {
        if let Some(nav) = r.get("navigationEndpoint") {
            if let Some(bid) = nav.pointer("/browseEndpoint/browseId").and_then(|v| v.as_str()) {
                if !bid.is_empty() && is_artist_browse_endpoint(bid, Some(nav)) {
                    return Some(bid.to_string());
                }
            }
        }
    }
    None
}

fn extract_artist_id_from_menu(item: &Value) -> Option<String> {
    let items = item.pointer("/menu/menuRenderer/items").and_then(|v| v.as_array())?;
    for it in items {
        if let Some(mnav) = it.get("menuNavigationItemRenderer") {
            let icon = mnav.pointer("/icon/iconType").and_then(|v| v.as_str()).unwrap_or("");
            let nav = mnav.get("navigationEndpoint");
            if let Some(bid) = nav
                .and_then(|n| n.pointer("/browseEndpoint/browseId"))
                .and_then(|v| v.as_str())
            {
                if !bid.is_empty() && (icon == "ARTIST" || is_artist_browse_endpoint(bid, nav)) {
                    return Some(bid.to_string());
                }
            }
        }
    }
    None
}

fn parse_two_row_item(r: &Value) -> Option<YtmTrack> {
    let title = extract_text_val(r.get("title")?);
    if title.is_empty() {
        return None;
    }

    let main_nav = r.get("navigationEndpoint").unwrap_or(&Value::Null);
    let (mut video_id, mut playlist_id, mut browse_id) = extract_nav_ids(main_nav);

    let is_artist_card = video_id.is_none()
        && playlist_id.is_none()
        && browse_id
            .as_deref()
            .map(|b| is_artist_browse_endpoint(b, Some(main_nav)))
            .unwrap_or(false);

    if !is_artist_card && video_id.is_none() && playlist_id.is_none() {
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
    let is_collection = !is_artist_card && vid_str.is_empty() && (playlist_id.is_some() || browse_id.is_some());
    if vid_str.is_empty() && !is_collection && !is_artist_card {
        return None;
    }

    let artwork = r
        .pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail")
        .map(|v| pick_best_thumb(v, if vid_str.is_empty() { None } else { Some(&vid_str) }))
        .unwrap_or_default();

    if is_artist_card {
        let sub = extract_text_val(r.get("subtitle").unwrap_or(&Value::Null));
        return Some(YtmTrack {
            video_id: String::new(),
            title,
            artist: if sub.is_empty() { "Artista".to_string() } else { sub },
            album: String::new(),
            duration_sec: 0,
            duration: String::new(),
            artwork,
            playlist_id: None,
            artist_id: browse_id.clone(),
            browse_id,
            kind: "artist".to_string(),
            is_explicit: false,
        });
    }

    let parts = r
        .get("subtitle")
        .map(extract_runs_parts)
        .unwrap_or_default();
    let (mut artist, album, duration) = split_artist_album_duration(&parts);
    if artist.is_empty() {
        artist = extract_text_val(r.get("subtitle").unwrap_or(&Value::Null));
    }
    let artist_id = r
        .get("subtitle")
        .and_then(extract_artist_id_from_runs)
        .or_else(|| extract_artist_id_from_menu(r));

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
        artist_id,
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
    let top_nav = r.get("navigationEndpoint");
    let top_is_artist = video_id.is_none()
        && top_nav
            .and_then(|n| {
                let (_, pl, br) = extract_nav_ids(n);
                if pl.is_none() {
                    br.as_deref().map(|b| is_artist_browse_endpoint(b, Some(n)))
                } else {
                    Some(false)
                }
            })
            .unwrap_or(false);

    let mut playlist_id = None;
    let mut browse_id;

    if top_is_artist {
        browse_id = top_nav.and_then(|n| extract_nav_ids(n).2);
    } else {
        let overlay_nav = r
            .pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint")
            .unwrap_or(&Value::Null);
        let (ov_vid, ov_pl, ov_br) = extract_nav_ids(overlay_nav);
        if video_id.is_none() {
            video_id = ov_vid;
        }
        playlist_id = ov_pl;
        browse_id = ov_br;

        if let Some(title_nav) = first_col
            .pointer("/text/runs/0/navigationEndpoint")
            .or(top_nav)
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
    }

    let vid_str = video_id.unwrap_or_default();
    let is_artist = vid_str.is_empty()
        && playlist_id.is_none()
        && (top_is_artist
            || browse_id
                .as_deref()
                .map(|b| is_artist_browse_endpoint(b, top_nav))
                .unwrap_or(false));
    let is_collection = !is_artist && vid_str.is_empty() && (playlist_id.is_some() || browse_id.is_some());
    if vid_str.is_empty() && !is_collection && !is_artist {
        return None;
    }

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

    let mut meta_parts: Vec<String> = Vec::new();
    let mut found_artist_id: Option<String> = None;
    for col in flex.iter().skip(1) {
        if let Some(t) = col
            .get("musicResponsiveListItemFlexColumnRenderer")
            .and_then(|x| x.get("text"))
        {
            if found_artist_id.is_none() {
                found_artist_id = extract_artist_id_from_runs(t);
            }
            meta_parts.extend(extract_runs_parts(t));
        }
    }
    if found_artist_id.is_none() {
        found_artist_id = extract_artist_id_from_menu(r);
    }

    if is_artist {
        let sub = meta_parts
            .into_iter()
            .filter(|p| !p.eq_ignore_ascii_case("artista") && !p.eq_ignore_ascii_case("artist"))
            .collect::<Vec<_>>()
            .join(" · ");
        return Some(YtmTrack {
            video_id: String::new(),
            title,
            artist: if sub.is_empty() { "Artista".to_string() } else { sub },
            album: String::new(),
            duration_sec: 0,
            duration: String::new(),
            artwork,
            playlist_id: None,
            artist_id: browse_id.clone(),
            browse_id,
            kind: "artist".to_string(),
            is_explicit: false,
        });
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
        artist_id: found_artist_id,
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

    let artist_id = target
        .get("longBylineText")
        .and_then(extract_artist_id_from_runs)
        .or_else(|| target.get("shortBylineText").and_then(extract_artist_id_from_runs))
        .or_else(|| extract_artist_id_from_menu(target));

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
        artist_id,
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

fn parse_card_shelf_items(cs: &Value) -> Vec<YtmTrack> {
    let mut out = Vec::new();
    let title = cs.get("title").map(extract_text_val).unwrap_or_default();
    if !title.is_empty() {
        let title_nav = cs.pointer("/title/runs/0/navigationEndpoint");
        let tap_nav = cs.get("onTap");
        let primary_nav = title_nav.or(tap_nav);
        let (mut vid, mut pl, mut br) = primary_nav.map(extract_nav_ids).unwrap_or((None, None, None));

        if vid.is_none() && pl.is_none() && br.is_none() {
            if let Some(tap) = tap_nav {
                let (tv, tp, tb) = extract_nav_ids(tap);
                vid = tv;
                pl = tp;
                br = tb;
            }
        }
        let is_artist = vid.is_none()
            && pl.is_none()
            && br
                .as_deref()
                .map(|b| is_artist_browse_endpoint(b, tap_nav.or(title_nav)))
                .unwrap_or(false);

        if !is_artist && vid.is_none() && pl.is_none() {
            if let Some(btns) = cs.get("buttons").and_then(|b| b.as_array()) {
                for b in btns {
                    if let Some(bnav) = b.pointer("/buttonRenderer/navigationEndpoint") {
                        let (bv, bp, _) = extract_nav_ids(bnav);
                        if bv.is_some() || bp.is_some() {
                            vid = bv;
                            pl = bp;
                            break;
                        }
                    }
                }
            }
        }

        let vid_str = vid.unwrap_or_default();
        let artwork = cs
            .pointer("/thumbnail/musicThumbnailRenderer/thumbnail")
            .map(|v| pick_best_thumb(v, if vid_str.is_empty() { None } else { Some(&vid_str) }))
            .unwrap_or_default();
        let sub_val = cs.get("subtitle").unwrap_or(&Value::Null);
        let parts = extract_runs_parts(sub_val);

        if is_artist {
            let sub = parts
                .into_iter()
                .filter(|p| !p.eq_ignore_ascii_case("artista") && !p.eq_ignore_ascii_case("artist"))
                .collect::<Vec<_>>()
                .join(" · ");
            out.push(YtmTrack {
                video_id: String::new(),
                title,
                artist: if sub.is_empty() { "Artista".to_string() } else { sub },
                album: String::new(),
                duration_sec: 0,
                duration: String::new(),
                artwork,
                playlist_id: None,
                artist_id: br.clone(),
                browse_id: br,
                kind: "artist".to_string(),
                is_explicit: false,
            });
        } else if !vid_str.is_empty() || pl.is_some() || br.is_some() {
            let (mut artist, album, duration) = split_artist_album_duration(&parts);
            if artist.is_empty() {
                artist = extract_text_val(sub_val);
            }
            let artist_id = extract_artist_id_from_runs(sub_val).or_else(|| extract_artist_id_from_menu(cs));
            let is_coll = vid_str.is_empty() && (pl.is_some() || br.is_some());
            out.push(YtmTrack {
                video_id: vid_str,
                title,
                artist: if artist.is_empty() { "YouTube Music".to_string() } else { artist },
                album,
                duration_sec: parse_duration_seconds(&duration),
                duration,
                artwork,
                playlist_id: pl,
                browse_id: br,
                artist_id,
                kind: if is_coll { "playlist".to_string() } else { "song".to_string() },
                is_explicit: has_explicit_badge(cs),
            });
        }
    }

    if let Some(arr) = cs.get("contents").and_then(|c| c.as_array()) {
        for it in arr {
            if let Some(tr) = parse_shelf_content_item(it) {
                out.push(tr);
            }
        }
    }
    out
}

fn collect_shelves_recursive(val: &Value, shelves: &mut Vec<YtmShelf>) {
    match val {
        Value::Object(map) => {
            if let Some(sl) = map.get("sectionListRenderer") {
                if let Some(arr) = sl.get("contents").and_then(|c| c.as_array()) {
                    let mut loose_items: Vec<YtmTrack> = Vec::new();
                    for entry in arr {
                        if let Some(isr) = entry.get("itemSectionRenderer") {
                            if let Some(ic) = isr.get("contents").and_then(|c| c.as_array()) {
                                for it in ic {
                                    if let Some(tr) = parse_shelf_content_item(it) {
                                        loose_items.push(tr);
                                    } else {
                                        collect_shelves_recursive(it, shelves);
                                    }
                                }
                            }
                        } else {
                            if !loose_items.is_empty() {
                                shelves.push(YtmShelf {
                                    title: "Resultados".to_string(),
                                    subtitle: String::new(),
                                    items: std::mem::take(&mut loose_items),
                                });
                            }
                            collect_shelves_recursive(entry, shelves);
                        }
                    }
                    if !loose_items.is_empty() {
                        shelves.push(YtmShelf {
                            title: "Resultados".to_string(),
                            subtitle: String::new(),
                            items: loose_items,
                        });
                    }
                    return;
                }
            }
            if let Some(card_cs) = map.get("musicCardShelfRenderer") {
                let items = parse_card_shelf_items(card_cs);
                if !items.is_empty() {
                    shelves.push(YtmShelf {
                        title: "Resultado principal".to_string(),
                        subtitle: String::new(),
                        items,
                    });
                }
                return;
            }
            if let Some(isr) = map.get("itemSectionRenderer") {
                let mut items = Vec::new();
                if let Some(arr) = isr.get("contents").and_then(|c| c.as_array()) {
                    for it in arr {
                        if let Some(tr) = parse_shelf_content_item(it) {
                            items.push(tr);
                        } else {
                            collect_shelves_recursive(it, shelves);
                        }
                    }
                }
                if !items.is_empty() {
                    shelves.push(YtmShelf {
                        title: "Resultados".to_string(),
                        subtitle: String::new(),
                        items,
                    });
                }
                return;
            }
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
            artists: Vec::new(),
        });
    }

    let filter_key = filter.as_deref().unwrap_or("all").trim().to_lowercase();
    let params = match filter_key.as_str() {
        "songs" => Some("EgWKAQIIAWoKEAkQBRAKEAMQBA=="),
        "videos" => Some("EgWKAQIQAWoKEAkQBRAKEAMQBA=="),
        "albums" => Some("EgWKAQIYAWoKEAkQBRAKEAMQBA=="),
        "playlists" => Some("EgWKAQIoAWoKEAkQBRAKEAMQBA=="),
        "artists" => Some("EgWKAQIgAWoKEAkQBRAKEAMQBA=="),
        _ => None,
    };

    let mut shelves = Vec::new();
    if params.is_none() {
        let all_fut = post_ytm_innertube("search", json!({ "query": clean_query }));
        let songs_fut = post_ytm_innertube(
            "search",
            json!({
                "query": clean_query,
                "params": "EgWKAQIIAWoKEAkQBRAKEAMQBA=="
            }),
        );
        let (all_res, songs_res) = tokio::join!(all_fut, songs_fut);
        match (all_res, songs_res) {
            (Ok(r_all), Ok(r_songs)) => {
                collect_shelves_recursive(&r_all, &mut shelves);
                collect_shelves_recursive(&r_songs, &mut shelves);
            }
            (Ok(r_all), Err(_)) => {
                collect_shelves_recursive(&r_all, &mut shelves);
            }
            (Err(_), Ok(r_songs)) => {
                collect_shelves_recursive(&r_songs, &mut shelves);
            }
            (Err(e), Err(_)) => return Err(e),
        }
    } else {
        let mut body = json!({ "query": clean_query });
        if let Some(p) = params {
            body["params"] = Value::String(p.to_string());
        }
        let resp = post_ytm_innertube("search", body).await?;
        collect_shelves_recursive(&resp, &mut shelves);
    }

    let mut tracks = Vec::new();
    let mut collections = Vec::new();
    let mut artists = Vec::new();
    let mut seen_tracks = HashSet::new();
    let mut seen_collections = HashSet::new();
    let mut seen_artists = HashSet::new();

    for s in &shelves {
        for item in &s.items {
            if !item.video_id.is_empty() {
                if seen_tracks.insert(item.video_id.clone()) {
                    tracks.push(item.clone());
                }
            } else if item.kind == "artist" {
                let key = item.browse_id.as_deref().unwrap_or("").to_string();
                if !key.is_empty() && seen_artists.insert(key) {
                    artists.push(item.clone());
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
        artists,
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
    let mut last_login_reason: Option<String> = None;

    for attempt in 0..3 {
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

        let mut req = ytm_resolve_http()
            .post(url)
            .timeout(Duration::from_secs(4))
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
            return Err(format!("VISIONOS player HTTP {}", resp.status()));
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
            note_visionos_ok();
            json_ok = Some(parsed);
            break;
        }
        let reason = parsed
            .pointer("/playabilityStatus/reason")
            .and_then(|v| v.as_str())
            .unwrap_or("No disponible en VISIONOS");
        last_err = format!("VISIONOS {}: {}", status, reason);
        if status == "LOGIN_REQUIRED" {
            last_login_reason = Some(reason.to_string());
        }
        if attempt < 2 {
            if let Some(fresh_vd) = get_yt_visitor_data(true).await {
                visitor = Some(fresh_vd);
                continue;
            }
        }
        break;
    }

    if json_ok.is_none() {
        if let Some(reason) = last_login_reason.as_deref() {
            note_visionos_login_required(reason);
        }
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

    let m3u8_resp = ytm_resolve_http()
        .get(hls_manifest_url)
        .timeout(Duration::from_secs(4))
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

    let (best_audio_uri, best_score) = pick_best_hls_audio_uri(&master_text)
        .ok_or_else(|| "Master HLS no contiene pista TYPE=AUDIO".to_string())?;

    Ok(build_hls_audio_entry(
        video_id,
        &json,
        best_audio_uri,
        best_score,
        "visionos-hls-audio",
    ))
}

fn pick_best_hls_audio_uri(master_text: &str) -> Option<(String, i32)> {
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
        None
    } else {
        Some((best_audio_uri, best_score))
    }
}

fn extract_player_video_meta(json: &Value, video_id: &str) -> (String, String, u64, String) {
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
    (title, artist, duration_sec, artwork)
}

fn build_hls_audio_entry(
    video_id: &str,
    json: &Value,
    best_audio_uri: String,
    best_score: i32,
    resolver: &str,
) -> CachedAudioEntry {
    let (title, artist, duration_sec, artwork) = extract_player_video_meta(json, video_id);

    CachedAudioEntry {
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
        resolver: resolver.to_string(),
    }
}

fn pick_direct_adaptive_audio(
    video_id: &str,
    json: &Value,
    ua: &str,
    resolver: &str,
) -> Option<CachedAudioEntry> {
    let fmts = json.pointer("/streamingData/adaptiveFormats")?.as_array()?;
    let mut best_url = String::new();
    let mut best_mime = String::from("audio/mp4");
    let mut best_abr: u64 = 128;
    let mut best_score: i64 = -1;

    for f in fmts {
        if f.get("signatureCipher").is_some() || f.get("cipher").is_some() {
            continue;
        }
        let mime_raw = f.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
        if !mime_raw.starts_with("audio/") {
            continue;
        }
        let Some(url) = f.get("url").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) else {
            continue;
        };
        let kbps = f
            .get("averageBitrate")
            .or_else(|| f.get("bitrate"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0)
            / 1000;
        let mut score = (kbps as i64) + (crate::youtube::video::original_audio_score(f) as i64);
        if mime_raw.starts_with("audio/mp4") {
            score += 500;
        } else if mime_raw.starts_with("audio/webm") {
            score += 350;
        }
        if score > best_score {
            best_score = score;
            best_url = url.to_string();
            best_abr = kbps.max(64);
            best_mime = mime_raw
                .split(';')
                .next()
                .unwrap_or("audio/mp4")
                .trim()
                .to_string();
        }
    }

    if best_url.is_empty() {
        return None;
    }

    let (title, artist, duration_sec, artwork) = extract_player_video_meta(json, video_id);
    Some(CachedAudioEntry {
        created: Instant::now(),
        raw_audio_url: best_url,
        is_hls: false,
        mime_type: best_mime,
        bitrate: best_abr,
        headers: vec![
            ("Referer".to_string(), "https://www.youtube.com/".to_string()),
            ("User-Agent".to_string(), ua.to_string()),
        ],
        title,
        artist,
        artwork,
        duration_sec,
        resolver: resolver.to_string(),
    })
}

async fn resolve_authenticated_safari_hls_audio(video_id: &str) -> Result<CachedAudioEntry, String> {
    const SAFARI_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15";
    const WEB_CLIENT_VERSION: &str = "2.20250310.01.00";

    let body = json!({
        "context": {
            "client": {
                "clientName": "WEB",
                "clientVersion": WEB_CLIENT_VERSION,
                "hl": "en",
                "userAgent": SAFARI_UA,
            }
        },
        "videoId": video_id,
        "contentCheckOk": true,
        "racyCheckOk": true,
    });

    let mut req = shared_http()
        .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
        .timeout(Duration::from_secs(4));
    for (k, v) in build_innertube_headers("https://www.youtube.com") {
        if k.eq_ignore_ascii_case("user-agent") {
            continue;
        }
        req = req.header(&k, &v);
    }
    req = req
        .header("User-Agent", SAFARI_UA)
        .header("X-YouTube-Client-Name", "1")
        .header("X-YouTube-Client-Version", WEB_CLIENT_VERSION);

    let resp = req
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Safari HLS player error: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("Safari HLS player HTTP {}", resp.status()));
    }
    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Safari HLS JSON error: {}", e))?;
    let status = json
        .pointer("/playabilityStatus/status")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if status != "OK" {
        let reason = json
            .pointer("/playabilityStatus/reason")
            .and_then(|v| v.as_str())
            .unwrap_or("No disponible en Safari HLS");
        return Err(format!("Safari HLS {}: {}", status, reason));
    }

    let Some(hls_manifest_url) = json
        .pointer("/streamingData/hlsManifestUrl")
        .and_then(|v| v.as_str())
    else {
        if let Some(direct) =
            pick_direct_adaptive_audio(video_id, &json, SAFARI_UA, "safari-direct-audio")
        {
            return Ok(direct);
        }
        return Err("Sin hlsManifestUrl en Safari HLS".to_string());
    };

    let m3u8_resp = ytm_resolve_http()
        .get(hls_manifest_url)
        .timeout(Duration::from_secs(4))
        .header("User-Agent", SAFARI_UA)
        .send()
        .await
        .map_err(|e| format!("Safari Master HLS fetch error: {}", e))?;
    if !m3u8_resp.status().is_success() {
        return Err(format!("Safari Master HLS HTTP {}", m3u8_resp.status()));
    }
    let master_text = m3u8_resp
        .text()
        .await
        .map_err(|e| format!("Safari Master HLS text error: {}", e))?;

    let (best_audio_uri, best_score) = pick_best_hls_audio_uri(&master_text)
        .ok_or_else(|| "Safari Master HLS no contiene pista TYPE=AUDIO".to_string())?;

    Ok(build_hls_audio_entry(
        video_id,
        &json,
        best_audio_uri,
        best_score,
        "safari-hls-audio",
    ))
}

async fn resolve_ytdlp_audio(video_id: &str) -> Result<CachedAudioEntry, String> {
    let vid = video_id.to_string();
    let use_cookies = is_authenticated();
    let info = tokio::task::spawn_blocking(move || {
        let ytdlp = find_ytdlp_exe().ok_or_else(|| "yt-dlp no disponible".to_string())?;
        let url = format!("https://www.youtube.com/watch?v={}", vid);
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
        let mut score = abr + (crate::youtube::video::original_audio_score(f) as i64);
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
        let mut mux_best_h: u64 = u64::MAX;
        for f in formats {
            let acodec = f.get("acodec").and_then(|v| v.as_str()).unwrap_or("none");
            let protocol = f.get("protocol").and_then(|v| v.as_str()).unwrap_or("");
            if acodec == "none" || protocol.contains("m3u8") {
                continue;
            }
            let Some(url) = f.get("url").and_then(|v| v.as_str()) else {
                continue;
            };
            if url.is_empty() {
                continue;
            }
            let h = f.get("height").and_then(|v| v.as_u64()).unwrap_or(360);
            if h <= mux_best_h {
                mux_best_h = h;
                best_url = url.to_string();
                best_is_hls = false;
                let ext = f.get("ext").and_then(|v| v.as_str()).unwrap_or("");
                best_mime = if ext == "webm" {
                    "audio/webm".to_string()
                } else {
                    "audio/mp4".to_string()
                };
                best_abr = f
                    .get("abr")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(96.0)
                    .max(64.0) as u64;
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

static YTM_AUDIO_RT: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
static YTM_RESOLVE_HTTP: OnceLock<reqwest::Client> = OnceLock::new();

fn ytm_audio_rt() -> &'static tokio::runtime::Runtime {
    YTM_AUDIO_RT.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("ytm-audio-rt")
            .enable_all()
            .build()
            .expect("ytm audio runtime")
    })
}

fn ytm_resolve_http() -> &'static reqwest::Client {
    YTM_RESOLVE_HTTP.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(Duration::from_secs(6))
            .connect_timeout(Duration::from_secs(4))
            .pool_max_idle_per_host(6)
            .build()
            .expect("ytm resolve http client")
    })
}

#[tauri::command]
pub fn ytm_resolve_audio_bg(
    app: tauri::AppHandle,
    req_id: u64,
    video_id: String,
    force_refresh: Option<bool>,
) {
    use tauri::Emitter;
    ytm_audio_rt().spawn(async move {
        let res = ytm_resolve_audio(video_id, force_refresh).await;
        match res {
            Ok(stream) => {
                let _ = app.emit(
                    "ytm-audio-resolved",
                    json!({ "req_id": req_id, "ok": true, "stream": stream }),
                );
            }
            Err(err) => {
                let _ = app.emit(
                    "ytm-audio-resolved",
                    json!({ "req_id": req_id, "ok": false, "error": err }),
                );
            }
        }
    });
}

#[tauri::command]
pub async fn ytm_resolve_audio(
    video_id: String,
    force_refresh: Option<bool>,
) -> Result<YtmAudioStream, String> {
    let vid = video_id.trim().to_string();
    if vid.is_empty() {
        return Err("video_id vacío".to_string());
    }
    let port = ensure_proxy_started().await?;
    let bypass_cache = force_refresh.unwrap_or(false);

    if !bypass_cache {
        let guard = audio_cache().lock().unwrap();
        if let Some(cached) = guard.get(&vid) {
            if cached.created.elapsed() < Duration::from_secs(1500) {
                return Ok(materialize_audio_entry(&vid, cached, port));
            }
        }
    }

    let mut waited_once = false;
    let _inflight_guard = if !bypass_cache {
        Some(loop {
            let existing = {
                let mut map = audio_inflight().lock().unwrap();
                if let Some(n) = map.get(&vid) {
                    Some(n.clone())
                } else {
                    let n = Arc::new(Notify::new());
                    map.insert(vid.clone(), n.clone());
                    break YtmInflightGuard {
                        key: vid.clone(),
                        notify: n,
                    };
                }
            };
            if let Some(n) = existing {
                let _ = tokio::time::timeout(Duration::from_secs(14), n.notified()).await;
                {
                    let guard = audio_cache().lock().unwrap();
                    if let Some(cached) = guard.get(&vid) {
                        if cached.created.elapsed() < Duration::from_secs(1500) {
                            return Ok(materialize_audio_entry(&vid, cached, port));
                        }
                    }
                }
                if waited_once {
                    break YtmInflightGuard {
                        key: String::new(),
                        notify: Arc::new(Notify::new()),
                    };
                }
                waited_once = true;
            }
        })
    } else {
        None
    };

    let vid_resolve = vid.clone();
    let entry = tokio::time::timeout(Duration::from_secs(24), async move {
        match resolve_visionos_hls_audio(&vid_resolve).await {
            Ok(e) => Ok(e),
            Err(vision_err) => {
                crate::append_app_log("YTM", &format!("VISIONOS_ERR vid={vid_resolve} err={vision_err}"));
                if is_authenticated() {
                    match resolve_authenticated_safari_hls_audio(&vid_resolve).await {
                        Ok(e) => return Ok(e),
                        Err(safari_err) => {
                            crate::append_app_log("YTM", &format!("SAFARI_ERR vid={vid_resolve} err={safari_err}"));
                        }
                    }
                }
                match tokio::time::timeout(Duration::from_secs(19), resolve_ytdlp_audio(&vid_resolve)).await {
                    Ok(res) => {
                        if let Err(ref e) = res {
                            crate::append_app_log("YTM", &format!("YTDLP_ERR vid={vid_resolve} err={e}"));
                        }
                        res
                    }
                    Err(_) => {
                        crate::append_app_log("YTM", &format!("YTDLP_TIMEOUT vid={vid_resolve}"));
                        Err("Tiempo de espera agotado al preparar YouTube Music.".to_string())
                    }
                }
            }
        }
    })
    .await
    .map_err(|_| {
        crate::append_app_log("YTM", &format!("OUTER_TIMEOUT_24S vid={vid}"));
        "Tiempo de espera agotado al preparar YouTube Music.".to_string()
    })??;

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

fn clean_primary_artist_name(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    for suffix in [" - Topic", " - topic", " VEVO", " Vevo"] {
        if let Some(stripped) = s.strip_suffix(suffix) {
            s = stripped.trim().to_string();
        }
    }
    for sep in [" · ", " • ", ",", " & ", " x ", " X "] {
        if let Some((head, _)) = s.split_once(sep) {
            let h = head.trim();
            if !h.is_empty() {
                s = h.to_string();
            }
        }
    }
    let low = s.to_lowercase();
    for marker in [" feat.", " feat ", " ft.", " ft ", " featuring "] {
        if let Some(idx) = low.find(marker) {
            let h = s[..idx].trim();
            if !h.is_empty() {
                s = h.to_string();
                break;
            }
        }
    }
    s.trim().to_string()
}

fn clean_track_title_for_lyrics(raw: &str) -> (String, bool) {
    let orig_low = raw.to_lowercase();
    let is_tempo_altered = orig_low.contains("slowed")
        || orig_low.contains("nightcore")
        || orig_low.contains("sped up")
        || orig_low.contains("speed up");

    let mut out = String::with_capacity(raw.len());
    let mut depth_paren = 0i32;
    let mut depth_brack = 0i32;
    let mut seg = String::new();

    for ch in raw.chars() {
        if ch == '(' && depth_brack == 0 {
            if depth_paren == 0 {
                seg.clear();
            } else {
                seg.push(ch);
            }
            depth_paren += 1;
        } else if ch == ')' && depth_paren > 0 && depth_brack == 0 {
            depth_paren -= 1;
            if depth_paren == 0 {
                let sl = seg.to_lowercase();
                let drop_tag = sl.contains("official")
                    || sl.contains("video")
                    || sl.contains("audio")
                    || sl.contains("lyric")
                    || sl.contains("letra")
                    || sl.contains("visualizer")
                    || sl.contains("hd")
                    || sl.contains("4k")
                    || sl.contains("remaster")
                    || sl.contains("feat")
                    || sl.contains("ft.")
                    || sl.contains("slowed")
                    || sl.contains("reverb")
                    || sl.contains("sped up")
                    || sl.contains("nightcore");
                if !drop_tag {
                    out.push('(');
                    out.push_str(&seg);
                    out.push(')');
                }
                seg.clear();
            } else {
                seg.push(ch);
            }
        } else if ch == '[' && depth_paren == 0 {
            if depth_brack == 0 {
                seg.clear();
            } else {
                seg.push(ch);
            }
            depth_brack += 1;
        } else if ch == ']' && depth_brack > 0 && depth_paren == 0 {
            depth_brack -= 1;
            if depth_brack == 0 {
                seg.clear();
            } else {
                seg.push(ch);
            }
        } else if depth_paren > 0 || depth_brack > 0 {
            seg.push(ch);
        } else {
            out.push(ch);
        }
    }

    let mut cleaned = out.split_whitespace().collect::<Vec<_>>().join(" ");
    let cl_low = cleaned.to_lowercase();
    for marker in [" feat.", " ft.", " featuring "] {
        if let Some(idx) = cl_low.find(marker) {
            let h = cleaned[..idx].trim();
            if !h.is_empty() {
                cleaned = h.to_string();
                break;
            }
        }
    }
    if cleaned.is_empty() {
        cleaned = raw.trim().to_string();
    }
    (cleaned, is_tempo_altered)
}

fn find_first_more_songs_browse_id(val: &Value) -> Option<String> {
    match val {
        Value::Object(map) => {
            if let Some(ms) = map.get("musicShelfRenderer") {
                if let Some(bid) = ms
                    .pointer("/bottomEndpoint/browseEndpoint/browseId")
                    .or_else(|| ms.pointer("/title/runs/0/navigationEndpoint/browseEndpoint/browseId"))
                    .and_then(|v| v.as_str())
                {
                    if !bid.is_empty() {
                        return Some(bid.to_string());
                    }
                }
            }
            for (_, v) in map {
                if let Some(found) = find_first_more_songs_browse_id(v) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(arr) => {
            for v in arr {
                if let Some(found) = find_first_more_songs_browse_id(v) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn find_description_shelf_text(val: &Value) -> (String, String) {
    match val {
        Value::Object(map) => {
            if let Some(ds) = map.get("musicDescriptionShelfRenderer") {
                let desc = ds.get("description").map(extract_text_val).unwrap_or_default();
                let footer = ds.get("footer").map(extract_text_val).unwrap_or_default();
                if !desc.trim().is_empty() {
                    return (desc, footer);
                }
            }
            for (_, v) in map {
                let (d, f) = find_description_shelf_text(v);
                if !d.is_empty() {
                    return (d, f);
                }
            }
            (String::new(), String::new())
        }
        Value::Array(arr) => {
            for v in arr {
                let (d, f) = find_description_shelf_text(v);
                if !d.is_empty() {
                    return (d, f);
                }
            }
            (String::new(), String::new())
        }
        _ => (String::new(), String::new()),
    }
}

fn find_timed_lyrics(val: &Value) -> (Vec<YtmLyricLine>, String) {
    match val {
        Value::Object(map) => {
            if let Some(tl) = map.get("timedLyricsRenderer") {
                let mut lines = Vec::new();
                if let Some(arr) = tl.get("timedLyricsData").and_then(|v| v.as_array()) {
                    for item in arr {
                        let txt = item
                            .get("lyricLine")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .trim()
                            .to_string();
                        let start_ms = item
                            .pointer("/cueRange/startTimeMilliseconds")
                            .and_then(|v| {
                                v.as_u64()
                                    .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
                            })
                            .unwrap_or(0);
                        if !txt.is_empty() {
                            lines.push(YtmLyricLine { start_ms, text: txt });
                        }
                    }
                }
                let source = tl.get("sourceMessage").map(extract_text_val).unwrap_or_default();
                if !lines.is_empty() {
                    return (lines, source);
                }
            }
            for (_, v) in map {
                let (l, s) = find_timed_lyrics(v);
                if !l.is_empty() {
                    return (l, s);
                }
            }
            (Vec::new(), String::new())
        }
        Value::Array(arr) => {
            for v in arr {
                let (l, s) = find_timed_lyrics(v);
                if !l.is_empty() {
                    return (l, s);
                }
            }
            (Vec::new(), String::new())
        }
        _ => (Vec::new(), String::new()),
    }
}

#[tauri::command]
pub async fn ytm_get_artist(
    browse_id: Option<String>,
    artist_name: Option<String>,
    video_id: Option<String>,
) -> Result<YtmArtistResponse, String> {
    let mut target_id = browse_id
        .as_deref()
        .map(str::trim)
        .filter(|b| b.starts_with("UC") || b.starts_with("MPLA"))
        .unwrap_or("")
        .to_string();
    let mut hint_name = artist_name
        .as_deref()
        .map(clean_primary_artist_name)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("youtube music"))
        .unwrap_or_default();
    let vid = video_id.as_deref().map(str::trim).unwrap_or("");

    if !target_id.is_empty() {
        let guard = artist_cache().lock().unwrap();
        if let Some((ts, cached)) = guard.get(&target_id) {
            if ts.elapsed() < Duration::from_secs(300) {
                return Ok(cached.clone());
            }
        }
    }

    if target_id.is_empty() && !vid.is_empty() {
        if let Ok(next_resp) = post_ytm_innertube(
            "next",
            json!({
                "videoId": vid,
                "enablePersistentPlaylistPanel": true,
                "isAudioOnly": true
            }),
        )
        .await
        {
            let mut panel_tracks = Vec::new();
            let mut seen = HashSet::new();
            collect_panel_tracks(&next_resp, &mut panel_tracks, &mut seen);
            if let Some(first) = panel_tracks.into_iter().find(|t| t.video_id == vid).or_else(|| {
                let mut p2 = Vec::new();
                let mut s2 = HashSet::new();
                collect_panel_tracks(&next_resp, &mut p2, &mut s2);
                p2.into_iter().next()
            }) {
                if let Some(aid) = first.artist_id {
                    if aid.starts_with("UC") || aid.starts_with("MPLA") {
                        target_id = aid;
                    }
                }
                if hint_name.is_empty() && !first.artist.is_empty() {
                    hint_name = clean_primary_artist_name(&first.artist);
                }
            }
        }
    }

    if target_id.is_empty() && !hint_name.is_empty() {
        if let Ok(sr) = post_ytm_innertube(
            "search",
            json!({
                "query": hint_name,
                "params": "EgWKAQIgAWoKEAkQBRAKEAMQBA=="
            }),
        )
        .await
        {
            let mut sh = Vec::new();
            collect_shelves_recursive(&sr, &mut sh);
            let want_low = hint_name.to_lowercase();
            let mut first_cand: Option<String> = None;
            for s in &sh {
                for it in &s.items {
                    if let Some(ref bid) = it.browse_id {
                        if bid.starts_with("UC") || bid.starts_with("MPLA") {
                            if first_cand.is_none() {
                                first_cand = Some(bid.clone());
                            }
                            if it.title.trim().to_lowercase() == want_low {
                                target_id = bid.clone();
                                break;
                            }
                        }
                    }
                }
                if !target_id.is_empty() {
                    break;
                }
            }
            if target_id.is_empty() {
                if let Some(fc) = first_cand {
                    target_id = fc;
                }
            }
        }
    }

    if !target_id.is_empty() {
        {
            let guard = artist_cache().lock().unwrap();
            if let Some((ts, cached)) = guard.get(&target_id) {
                if ts.elapsed() < Duration::from_secs(300) {
                    return Ok(cached.clone());
                }
            }
        }

        if let Ok(resp) = post_ytm_innertube("browse", json!({ "browseId": target_id })).await {
            let header = resp
                .pointer("/header/musicImmersiveHeaderRenderer")
                .or_else(|| resp.pointer("/header/musicVisualHeaderRenderer"))
                .or_else(|| resp.pointer("/header/musicResponsiveHeaderRenderer"));

            let name = header
                .and_then(|h| h.get("title"))
                .map(extract_text_val)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| {
                    if hint_name.is_empty() {
                        "Artista".to_string()
                    } else {
                        hint_name.clone()
                    }
                });

            let listeners = header
                .and_then(|h| h.get("monthlyListenerCount"))
                .map(extract_text_val)
                .unwrap_or_default();
            let subs = header
                .and_then(|h| {
                    h.pointer("/subscriptionButton/subscribeButtonRenderer/subscriberCountText")
                })
                .map(extract_text_val)
                .unwrap_or_default();
            let subtitle = match (!listeners.is_empty(), !subs.is_empty()) {
                (true, true) => format!("{} · {} suscriptores", listeners, subs),
                (true, false) => listeners,
                (false, true) => format!("{} suscriptores", subs),
                (false, false) => "Artista en YouTube Music".to_string(),
            };

            let mut description = header
                .and_then(|h| h.get("description"))
                .map(extract_text_val)
                .unwrap_or_default();
            if description.is_empty() {
                let (d, _) = find_description_shelf_text(&resp);
                description = d;
            }

            let banner = header
                .and_then(|h| h.pointer("/thumbnail/musicThumbnailRenderer/thumbnail"))
                .or_else(|| {
                    header.and_then(|h| {
                        h.pointer("/foregroundThumbnail/musicThumbnailRenderer/thumbnail")
                    })
                })
                .map(|v| pick_best_thumb(v, None))
                .unwrap_or_default();

            let mut shelves = Vec::new();
            collect_shelves_recursive(&resp, &mut shelves);

            let mut tracks = Vec::new();
            let mut seen_vids = HashSet::new();
            let mut albums = Vec::new();
            let mut singles = Vec::new();
            let mut seen_colls = HashSet::new();

            for s in &shelves {
                let st_low = s.title.to_lowercase();
                let is_single_shelf = st_low.contains("sencillo")
                    || st_low.contains("single")
                    || st_low.contains("ep");
                for mut item in s.items.clone() {
                    if !item.video_id.is_empty() {
                        if item.artist_id.is_none() {
                            item.artist_id = Some(target_id.clone());
                        }
                        if item.artist.is_empty() || item.artist == "YouTube Music" {
                            item.artist = name.clone();
                        }
                        if seen_vids.insert(item.video_id.clone()) {
                            tracks.push(item);
                        }
                    } else if item.kind != "artist" {
                        let key = item
                            .browse_id
                            .as_deref()
                            .or(item.playlist_id.as_deref())
                            .unwrap_or("")
                            .to_string();
                        if !key.is_empty() && seen_colls.insert(key) {
                            if item.artist.is_empty() || item.artist == "YouTube Music" {
                                item.artist = name.clone();
                            }
                            if is_single_shelf {
                                singles.push(item);
                            } else {
                                albums.push(item);
                            }
                        }
                    }
                }
            }

            // Expand top 5 songs into full artist songs catalog if bottomEndpoint playlist exists
            if tracks.len() <= 10 {
                if let Some(more_bid) = find_first_more_songs_browse_id(&resp) {
                    if let Ok(pl) = ytm_get_playlist(Some(more_bid), None).await {
                        for mut tr in pl.tracks {
                            if tr.artist_id.is_none() {
                                tr.artist_id = Some(target_id.clone());
                            }
                            if tr.artist.is_empty() || tr.artist == "YouTube Music" {
                                tr.artist = name.clone();
                            }
                            if seen_vids.insert(tr.video_id.clone()) {
                                tracks.push(tr);
                            }
                        }
                    }
                }
            }

            if tracks.is_empty() && !name.is_empty() {
                if let Ok(sr) = ytm_search(name.clone(), Some("songs".to_string())).await {
                    for mut tr in sr.tracks {
                        if tr.artist_id.is_none() {
                            tr.artist_id = Some(target_id.clone());
                        }
                        if seen_vids.insert(tr.video_id.clone()) {
                            tracks.push(tr);
                        }
                    }
                }
            }

            let avatar = if !banner.is_empty() {
                banner.clone()
            } else {
                tracks
                    .first()
                    .map(|t| t.artwork.clone())
                    .unwrap_or_default()
            };

            let result = YtmArtistResponse {
                id: target_id.clone(),
                name,
                subtitle,
                description,
                avatar,
                banner,
                tracks,
                albums,
                singles,
            };

            {
                let mut guard = artist_cache().lock().unwrap();
                if guard.len() >= 24 {
                    guard.clear();
                }
                guard.insert(target_id, (Instant::now(), result.clone()));
            }
            return Ok(result);
        }
    }

    // Fallback profile via song search when artist has no dedicated UC artist browse page
    if !hint_name.is_empty() {
        let sr = ytm_search(hint_name.clone(), Some("all".to_string())).await?;
        let avatar = sr
            .tracks
            .first()
            .map(|t| t.artwork.clone())
            .unwrap_or_default();
        return Ok(YtmArtistResponse {
            id: hint_name.clone(),
            name: hint_name,
            subtitle: "Canciones en YouTube Music".to_string(),
            description: String::new(),
            avatar: avatar.clone(),
            banner: avatar,
            tracks: sr.tracks,
            albums: sr.collections,
            singles: Vec::new(),
        });
    }

    Err("No se encontró el perfil del artista en YouTube Music.".to_string())
}

fn parse_lrc_lines(lrc: &str) -> Vec<YtmLyricLine> {
    let mut out = Vec::new();
    for raw_line in lrc.lines() {
        let mut rest = raw_line.trim();
        if rest.is_empty() || !rest.starts_with('[') {
            continue;
        }
        let mut timestamps_ms: Vec<u64> = Vec::new();
        while rest.starts_with('[') {
            let Some(end_idx) = rest.find(']') else {
                break;
            };
            let tag = &rest[1..end_idx];
            if let Some((min_s, sec_s)) = tag.split_once(':') {
                if let Ok(mins) = min_s.trim().parse::<u64>() {
                    let sec_norm = sec_s.trim().replace(':', ".");
                    if let Ok(secs_f) = sec_norm.parse::<f64>() {
                        let ms = mins * 60_000 + (secs_f * 1000.0).round() as u64;
                        timestamps_ms.push(ms);
                        rest = &rest[end_idx + 1..];
                        continue;
                    }
                }
            }
            // Metadata tag like [ar:...] or [ti:...]
            timestamps_ms.clear();
            break;
        }
        if timestamps_ms.is_empty() {
            continue;
        }
        let text = rest.trim().to_string();
        for ms in timestamps_ms {
            out.push(YtmLyricLine {
                start_ms: ms,
                text: if text.is_empty() { "♪".to_string() } else { text.clone() },
            });
        }
    }
    out.sort_by_key(|l| l.start_ms);
    out
}

async fn fetch_innertube_lyrics(video_id: &str) -> Option<YtmLyricsResponse> {
    let next_resp = post_ytm_innertube("next", json!({ "videoId": video_id }))
        .await
        .ok()?;
    let tabs = next_resp
        .pointer("/contents/singleColumnMusicWatchNextResultsRenderer/tabbedRenderer/watchNextTabbedResultsRenderer/tabs")
        .and_then(|v| v.as_array())?;

    let mut lyrics_bid = String::new();
    for t in tabs {
        let tr = t.get("tabRenderer").unwrap_or(t);
        let pt = tr
            .pointer("/endpoint/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let bid = tr
            .pointer("/endpoint/browseEndpoint/browseId")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if !bid.is_empty() && (pt == "MUSIC_PAGE_TYPE_TRACK_LYRICS" || bid.starts_with("MPLYt")) {
            lyrics_bid = bid.to_string();
            break;
        }
    }
    if lyrics_bid.is_empty() {
        return None;
    }

    let b_resp = post_ytm_innertube("browse", json!({ "browseId": lyrics_bid }))
        .await
        .ok()?;

    let (timed_lines, timed_src) = find_timed_lyrics(&b_resp);
    if !timed_lines.is_empty() {
        let plain = timed_lines
            .iter()
            .map(|l| l.text.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        return Some(YtmLyricsResponse {
            video_id: video_id.to_string(),
            synced: true,
            lines: timed_lines,
            plain,
            source: if timed_src.is_empty() {
                "YouTube Music (Sincronizada)".to_string()
            } else {
                timed_src
            },
        });
    }

    let (desc, footer) = find_description_shelf_text(&b_resp);
    let clean_desc = desc.trim().to_string();
    if clean_desc.is_empty() {
        return None;
    }
    let lines = clean_desc
        .lines()
        .map(|l| YtmLyricLine {
            start_ms: 0,
            text: l.trim_end().to_string(),
        })
        .collect();
    Some(YtmLyricsResponse {
        video_id: video_id.to_string(),
        synced: false,
        lines,
        plain: clean_desc,
        source: if footer.is_empty() {
            "YouTube Music".to_string()
        } else {
            footer
        },
    })
}

async fn fetch_lrclib_lyrics(
    video_id: &str,
    raw_title: &str,
    raw_artist: &str,
    duration_sec: u64,
) -> Option<YtmLyricsResponse> {
    let (clean_title, is_tempo_altered) = clean_track_title_for_lyrics(raw_title);
    let clean_artist = clean_primary_artist_name(raw_artist);
    if clean_title.is_empty() {
        return None;
    }

    let mut url = url::Url::parse("https://lrclib.net/api/search").ok()?;
    url.query_pairs_mut().append_pair("track_name", &clean_title);
    if !clean_artist.is_empty() && !clean_artist.eq_ignore_ascii_case("youtube music") {
        url.query_pairs_mut().append_pair("artist_name", &clean_artist);
    }

    let resp = shared_http()
        .get(url)
        .timeout(Duration::from_millis(4500))
        .header("User-Agent", "SwiftPlay-v2/0.1.0 (Desktop)")
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let arr = resp.json::<Value>().await.ok()?;
    let list = arr.as_array()?;
    if list.is_empty() {
        return None;
    }

    let mut best_synced: Option<(i64, Vec<YtmLyricLine>, String)> = None;
    let mut best_plain: Option<(i64, String)> = None;
    let artist_low = clean_artist.to_lowercase();

    for entry in list.iter().take(12) {
        if entry.get("instrumental").and_then(|v| v.as_bool()) == Some(true) {
            continue;
        }
        let e_dur = entry
            .get("duration")
            .and_then(|v| v.as_f64())
            .map(|d| d.round() as i64)
            .unwrap_or(0);
        let dur_diff = if duration_sec > 0 && e_dur > 0 {
            (e_dur - (duration_sec as i64)).abs()
        } else {
            0
        };
        let e_artist = entry
            .get("artistName")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_lowercase();
        let mut score: i64 = 100 - dur_diff;
        if !artist_low.is_empty() && (e_artist.contains(&artist_low) || artist_low.contains(&e_artist)) {
            score += 40;
        }

        if !is_tempo_altered && (duration_sec == 0 || dur_diff <= 18) {
            if let Some(sl) = entry.get("syncedLyrics").and_then(|v| v.as_str()) {
                if !sl.trim().is_empty() {
                    let parsed = parse_lrc_lines(sl);
                    if parsed.len() >= 3 {
                        let plain = entry
                            .get("plainLyrics")
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.trim().is_empty())
                            .map(|s| s.trim().to_string())
                            .unwrap_or_else(|| {
                                parsed
                                    .iter()
                                    .map(|l| l.text.as_str())
                                    .collect::<Vec<_>>()
                                    .join("\n")
                            });
                        if best_synced.as_ref().map(|b| score > b.0).unwrap_or(true) {
                            best_synced = Some((score, parsed, plain));
                        }
                    }
                }
            }
        }

        if let Some(pl) = entry.get("plainLyrics").and_then(|v| v.as_str()) {
            let trimmed = pl.trim();
            if !trimmed.is_empty() && best_plain.as_ref().map(|b| score > b.0).unwrap_or(true) {
                best_plain = Some((score, trimmed.to_string()));
            }
        }
    }

    if let Some((_, lines, plain)) = best_synced {
        return Some(YtmLyricsResponse {
            video_id: video_id.to_string(),
            synced: true,
            lines,
            plain,
            source: "Letra sincronizada · LRCLIB".to_string(),
        });
    }

    if let Some((_, plain)) = best_plain {
        let lines = plain
            .lines()
            .map(|l| YtmLyricLine {
                start_ms: 0,
                text: l.trim_end().to_string(),
            })
            .collect();
        return Some(YtmLyricsResponse {
            video_id: video_id.to_string(),
            synced: false,
            lines,
            plain,
            source: "Letra · LRCLIB".to_string(),
        });
    }

    None
}

#[tauri::command]
pub async fn ytm_get_lyrics(
    video_id: String,
    title: Option<String>,
    artist: Option<String>,
    duration_sec: Option<u64>,
) -> Result<YtmLyricsResponse, String> {
    let vid = video_id.trim().to_string();
    if vid.is_empty() {
        return Err("video_id vacío".to_string());
    }

    {
        let guard = lyrics_cache().lock().unwrap();
        if let Some((ts, cached)) = guard.get(&vid) {
            if ts.elapsed() < Duration::from_secs(1800) {
                return Ok(cached.clone());
            }
        }
    }

    let t_str = title.unwrap_or_default();
    let a_str = artist.unwrap_or_default();
    let dur = duration_sec.unwrap_or(0);

    let (ytm_res, lrc_res) = tokio::join!(
        fetch_innertube_lyrics(&vid),
        fetch_lrclib_lyrics(&vid, &t_str, &a_str, dur)
    );

    let chosen = match (ytm_res, lrc_res) {
        (Some(y), _) if y.synced => y,
        (_, Some(l)) if l.synced => l,
        (Some(y), _) if !y.plain.is_empty() => y,
        (_, Some(l)) if !l.plain.is_empty() => l,
        _ => YtmLyricsResponse {
            video_id: vid.clone(),
            synced: false,
            lines: Vec::new(),
            plain: String::new(),
            source: String::new(),
        },
    };

    if !chosen.plain.is_empty() {
        let mut guard = lyrics_cache().lock().unwrap();
        if guard.len() >= 48 {
            guard.clear();
        }
        guard.insert(vid, (Instant::now(), chosen.clone()));
    }

    Ok(chosen)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_ytm_home_search_radio_and_audio_resolve() {
        let home = ytm_get_home(Some(true)).await.expect("ytm_get_home failed");
        assert!(!home.shelves.is_empty(), "home shelves should not be empty");
        assert!(!home.tracks.is_empty(), "home tracks should not be empty");

        let sr_all = ytm_search("Daft Punk".to_string(), Some("all".to_string()))
            .await
            .expect("ytm_search all failed");
        assert!(!sr_all.tracks.is_empty(), "search(all) tracks should not be empty");
        assert!(!sr_all.artists.is_empty(), "search(all) artists should not be empty");

        let artist_prof = ytm_get_artist(
            sr_all.artists[0].browse_id.clone(),
            Some("Daft Punk".to_string()),
            Some(sr_all.tracks[0].video_id.clone()),
        )
        .await
        .expect("ytm_get_artist failed");
        assert!(!artist_prof.tracks.is_empty(), "artist profile tracks should not be empty");

        let sr = ytm_search("Daft Punk Get Lucky".to_string(), Some("songs".to_string()))
            .await
            .expect("ytm_search failed");
        assert!(!sr.tracks.is_empty(), "search tracks should not be empty");
        let first_id = sr.tracks[0].video_id.clone();

        let lyrics = ytm_get_lyrics(
            first_id.clone(),
            Some(sr.tracks[0].title.clone()),
            Some(sr.tracks[0].artist.clone()),
            Some(sr.tracks[0].duration_sec),
        )
        .await
        .expect("ytm_get_lyrics failed");
        assert!(!lyrics.plain.is_empty(), "lyrics should not be empty for Get Lucky");

        let radio = ytm_get_radio(first_id.clone(), None)
            .await
            .expect("ytm_get_radio failed");
        assert!(!radio.is_empty(), "radio queue should not be empty");

        let stream = ytm_resolve_audio(first_id.clone(), None)
            .await
            .expect("ytm_resolve_audio failed");
        assert!(!stream.stream_url.is_empty(), "stream_url should not be empty");
        println!(
            "[TEST YTM] home_shelves={} search_all={} artists={} artist_tracks={} lyrics_synced={} radio={} resolved={} ({} kbps)",
            home.shelves.len(),
            sr_all.tracks.len(),
            sr_all.artists.len(),
            artist_prof.tracks.len(),
            lyrics.synced,
            radio.len(),
            stream.resolver,
            stream.bitrate
        );
    }

    #[tokio::test]
    #[ignore]
    async fn debug_probe_ytm_switch() {
        for vid in [
            "W80rrFI9b_A",
            "b0aCDgDy_OE",
            "fWNaR-rxAic",
        ] {
            let t0 = Instant::now();
            match ytm_resolve_audio(vid.to_string(), Some(true)).await {
                Ok(s) => println!(
                    "[YTM SWITCH PROBE] vid={} ok resolver={} bitrate={} elapsed={}ms",
                    vid,
                    s.resolver,
                    s.bitrate,
                    t0.elapsed().as_millis()
                ),
                Err(e) => println!(
                    "[YTM SWITCH PROBE] vid={} err={} elapsed={}ms",
                    vid,
                    e,
                    t0.elapsed().as_millis()
                ),
            }
        }
    }
}
