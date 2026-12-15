use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tokio::sync::Notify;

use crate::media::hls_proxy::{
    ensure_proxy_started, extract_attr, extract_attr_unquoted, make_proxy_m3u8_url,
    parse_hls_master, parse_utc_timestamp_unix, register_media_url, register_virtual_master,
    shared_http,
};
use crate::youtube::auth::{build_innertube_headers, extract_text_val, TempCookieGuard};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtVideoItem {
    pub id: String,
    pub title: String,
    pub author: String,
    pub channel_id: String,
    pub duration: String,
    pub duration_sec: u32,
    pub views_text: String,
    pub published_text: String,
    pub thumb_url: String,
    pub avatar_url: String,
    pub is_live: bool,
    #[serde(default)]
    pub watched_pct: u32,
    #[serde(default)]
    pub published_unix: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtChannelCard {
    pub id: String,
    pub title: String,
    pub handle: String,
    pub subscribers: String,
    pub avatar_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtHomeResponse {
    pub items: Vec<YtVideoItem>,
    pub continuation: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtSearchResponse {
    pub videos: Vec<YtVideoItem>,
    pub channels: Vec<YtChannelCard>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtChannelPage {
    pub id: String,
    pub title: String,
    pub handle: String,
    pub subscribers: String,
    pub avatar_url: String,
    pub videos: Vec<YtVideoItem>,
    pub streams: Vec<YtVideoItem>,
    pub videos_cont: Option<String>,
    pub streams_cont: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtComment {
    pub author: String,
    pub avatar_url: String,
    pub published: String,
    pub text: String,
    pub likes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtWatchMeta {
    pub video_id: String,
    pub description: String,
    pub subscribers_text: String,
    pub likes_text: String,
    pub related: Vec<YtVideoItem>,
    pub comments: Vec<YtComment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtResolvedVariant {
    pub label: String,
    pub height: u32,
    pub fps: u32,
    pub has_audio: bool,
    pub proxy_url: String,
    #[serde(default)]
    pub is_hls: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtResolvedMedia {
    pub video_id: String,
    pub title: String,
    pub author: String,
    pub channel_id: String,
    pub is_live: bool,
    pub duration_sec: u32,
    #[serde(default)]
    pub started_at_unix: Option<u64>,
    pub audio_proxy_url: Option<String>,
    pub hls_proxy_url: Option<String>,
    pub selected_label: String,
    pub variants: Vec<YtResolvedVariant>,
}

fn web_context() -> Value {
    json!({
        "context": {
            "client": {
                "clientName": "WEB",
                "clientVersion": "2.20261201.01.00",
                "hl": "es",
                "gl": "CL"
            }
        }
    })
}

pub fn parse_duration_text(raw: &str) -> u32 {
    let t = raw.trim();
    if t.is_empty() {
        return 0;
    }
    let parts: Vec<u32> = t
        .split(':')
        .filter_map(|p| p.trim().parse::<u32>().ok())
        .collect();
    match parts.as_slice() {
        [m, s] => m.saturating_mul(60).saturating_add(*s),
        [h, m, s] => h
            .saturating_mul(3600)
            .saturating_add(m.saturating_mul(60))
            .saturating_add(*s),
        [s] => *s,
        _ => 0,
    }
}

pub fn is_short_video(dur_sec: u32, url: &str, title: &str, is_live: bool) -> bool {
    let u = url.to_ascii_lowercase();
    let t = title.to_ascii_lowercase();
    if u.contains("/shorts/") || t.contains("#shorts") || t.contains("#short") {
        return true;
    }
    if !is_live && dur_sec > 0 && dur_sec <= 60 {
        return true;
    }
    false
}

fn pick_best_thumb(arr: Option<&Value>, video_id: &str) -> String {
    if let Some(list) = arr.and_then(|v| v.as_array()) {
        let min_w = if video_id.is_empty() { 68 } else { 320 };
        let items: Vec<(u64, &str)> = list
            .iter()
            .filter_map(|t| {
                let u = t.get("url")?.as_str()?;
                let w = t.get("width").and_then(|x| x.as_u64()).unwrap_or(0);
                Some((w, u))
            })
            .collect();
        let chosen = items
            .iter()
            .filter(|(w, _)| *w >= min_w)
            .min_by_key(|(w, _)| *w)
            .or_else(|| items.iter().max_by_key(|(w, _)| *w))
            .map(|(_, u)| *u);
        if let Some(url) = chosen {
            if url.starts_with("//") {
                return format!("https:{url}");
            }
            return url.to_string();
        }
    }
    if !video_id.is_empty() {
        return format!("https://i.ytimg.com/vi/{video_id}/mqdefault.jpg");
    }
    String::new()
}

fn find_channel_id(node: &Value) -> String {
    match node {
        Value::Array(arr) => {
            for el in arr {
                let f = find_channel_id(el);
                if !f.is_empty() {
                    return f;
                }
            }
            String::new()
        }
        Value::Object(map) => {
            if let Some(be) = map.get("browseEndpoint").and_then(|v| v.as_object()) {
                if let Some(bid) = be.get("browseId").and_then(|v| v.as_str()) {
                    let t = bid.trim();
                    if t.starts_with("UC") {
                        return t.to_string();
                    }
                }
            }
            for v in map.values() {
                let f = find_channel_id(v);
                if !f.is_empty() {
                    return f;
                }
            }
            String::new()
        }
        _ => String::new(),
    }
}

fn extract_continuation_token(root: &Value) -> Option<String> {
    let mut found = None;
    fn walk(node: &Value, out: &mut Option<String>) {
        if out.is_some() {
            return;
        }
        match node {
            Value::Array(arr) => {
                for el in arr {
                    walk(el, out);
                    if out.is_some() {
                        break;
                    }
                }
            }
            Value::Object(map) => {
                if let Some(tok) = node
                    .pointer("/continuationItemRenderer/continuationEndpoint/continuationCommand/token")
                    .and_then(|v| v.as_str())
                {
                    if !tok.trim().is_empty() {
                        *out = Some(tok.trim().to_string());
                        return;
                    }
                }
                for v in map.values() {
                    walk(v, out);
                    if out.is_some() {
                        break;
                    }
                }
            }
            _ => {}
        }
    }
    walk(root, &mut found);
    found
}

fn is_badge_live(badge: &Value) -> bool {
    let txt = badge
        .get("text")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    let style = badge
        .get("badgeStyle")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_uppercase();
    if style.contains("LIVE") || matches!(txt.as_str(), "LIVE" | "EN VIVO" | "EN DIRECTO" | "DIRECTO") {
        return true;
    }
    if let Some(sources) = badge.pointer("/icon/sources").and_then(|v| v.as_array()) {
        for s in sources {
            let nm = s
                .pointer("/clientResource/imageName")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_ascii_uppercase();
            if nm.contains("LIVE") {
                return true;
            }
        }
    }
    false
}

fn extract_innertube_videos(root: &Value, limit: usize, block_shelves: bool) -> Vec<YtVideoItem> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();

    fn walk(
        node: &Value,
        limit: usize,
        block_shelves: bool,
        out: &mut Vec<YtVideoItem>,
        seen: &mut HashSet<String>,
    ) {
        if out.len() >= limit {
            return;
        }
        match node {
            Value::Array(arr) => {
                for el in arr {
                    if out.len() >= limit {
                        break;
                    }
                    walk(el, limit, block_shelves, out, seen);
                }
            }
            Value::Object(map) => {
                // Skip Shorts items strictly
                if map.contains_key("reelShelfRenderer")
                    || map.contains_key("reelItemRenderer")
                    || map.contains_key("shortsLockupViewModel")
                {
                    return;
                }
                // On Home feed, skip horizontal promo/news/shorts sections cleanly
                if block_shelves
                    && (map.contains_key("richSectionRenderer")
                        || map.contains_key("richShelfRenderer")
                        || map.contains_key("shelfRenderer"))
                {
                    return;
                }
                if let Some(rs) = map.get("richShelfRenderer") {
                    let shelf_t = extract_text_val(rs.get("title").unwrap_or(&Value::Null))
                        .to_ascii_lowercase();
                    if shelf_t.contains("shorts") {
                        return;
                    }
                }

                // Classic videoRenderer / gridVideoRenderer / compactVideoRenderer
                for vr_key in ["videoRenderer", "gridVideoRenderer", "compactVideoRenderer"] {
                    if let Some(vr) = map.get(vr_key) {
                        let vid = vr
                            .get("videoId")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .trim();
                        if !vid.is_empty() && seen.insert(vid.to_string()) {
                            let title = extract_text_val(vr.get("title").unwrap_or(&Value::Null))
                                .trim()
                                .to_string();
                            let author = extract_text_val(
                                vr.get("ownerText")
                                    .or_else(|| vr.get("longBylineText"))
                                    .or_else(|| vr.get("shortBylineText"))
                                    .unwrap_or(&Value::Null),
                            )
                            .trim()
                            .to_string();
                            let mut dur_str = extract_text_val(
                                vr.get("lengthText").unwrap_or(&Value::Null),
                            )
                            .trim()
                            .to_string();
                            let mut ov_live = false;
                            let mut watched_pct: u32 = 0;
                            if let Some(overlays) =
                                vr.get("thumbnailOverlays").and_then(|v| v.as_array())
                            {
                                for ov in overlays {
                                    if let Some(rep) = ov.get("thumbnailOverlayResumePlaybackRenderer") {
                                        let pct = rep
                                            .get("percentDurationWatched")
                                            .and_then(|v| v.as_u64())
                                            .unwrap_or(0) as u32;
                                        watched_pct = watched_pct.max(pct.min(100));
                                    }
                                    if let Some(tsr) = ov.get("thumbnailOverlayTimeStatusRenderer") {
                                        let ts_txt = extract_text_val(
                                            tsr.get("text").unwrap_or(&Value::Null),
                                        )
                                        .trim()
                                        .to_string();
                                        let ts_style = tsr
                                            .get("style")
                                            .and_then(|v| v.as_str())
                                            .unwrap_or("")
                                            .to_ascii_uppercase();
                                        if ts_style.contains("LIVE")
                                            || matches!(
                                                ts_txt.to_ascii_uppercase().as_str(),
                                                "LIVE" | "EN VIVO" | "EN DIRECTO" | "DIRECTO"
                                            )
                                        {
                                            ov_live = true;
                                        } else if ts_txt.contains(':') && dur_str.is_empty() {
                                            dur_str = ts_txt;
                                        }
                                    }
                                }
                            }
                            let badges_upper = vr
                                .get("badges")
                                .map(|b| b.to_string().to_ascii_uppercase())
                                .unwrap_or_default();
                            let is_live = dur_str.is_empty()
                                && (ov_live
                                    || badges_upper.contains("LIVE")
                                    || badges_upper.contains("EN VIVO")
                                    || badges_upper.contains("EN DIRECTO"));
                            let nav_url = vr
                                .pointer("/navigationEndpoint/commandMetadata/webCommandMetadata/url")
                                .and_then(|v| v.as_str())
                                .unwrap_or("");
                            let dur_sec = parse_duration_text(&dur_str);

                            if !title.is_empty()
                                && !is_short_video(dur_sec, nav_url, &title, is_live)
                            {
                                let thumb = pick_best_thumb(vr.pointer("/thumbnail/thumbnails"), vid);
                                let avatar = pick_best_thumb(
                                    vr.pointer("/channelThumbnailSupportedRenderers/channelThumbnailWithLinkRenderer/thumbnail/thumbnails")
                                        .or_else(|| vr.pointer("/avatar/decoratedAvatarViewModel/avatar/avatarViewModel/image/sources")),
                                    "",
                                );
                                let views_text = extract_text_val(
                                    vr.get("shortViewCountText")
                                        .or_else(|| vr.get("viewCountText"))
                                        .unwrap_or(&Value::Null),
                                )
                                .trim()
                                .to_string();
                                let published_text = extract_text_val(
                                    vr.get("publishedTimeText").unwrap_or(&Value::Null),
                                )
                                .trim()
                                .to_string();
                                let channel_id = find_channel_id(vr);
                                out.push(YtVideoItem {
                                    id: vid.to_string(),
                                    title,
                                    author: if author.is_empty() {
                                        "YouTube".to_string()
                                    } else {
                                        author
                                    },
                                    channel_id,
                                    duration: if is_live {
                                        "EN VIVO".to_string()
                                    } else {
                                        dur_str
                                    },
                                    duration_sec: dur_sec,
                                    views_text,
                                    published_text,
                                    thumb_url: thumb,
                                    avatar_url: avatar,
                                    is_live,
                                    watched_pct,
                                    published_unix: 0,
                                });
                            }
                        }
                        return;
                    }
                }

                // Modern YouTube lockupViewModel
                if let Some(lm) = map.get("lockupViewModel") {
                    let ctype = lm
                        .get("contentType")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let vid = lm.get("contentId").and_then(|v| v.as_str()).unwrap_or("");
                    let nav_url = lm
                        .pointer("/rendererContext/commandContext/onTap/innertubeCommand/commandMetadata/webCommandMetadata/url")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    if vid.len() == 11
                        && (ctype.is_empty() || ctype == "LOCKUP_CONTENT_TYPE_VIDEO")
                        && !nav_url.to_ascii_lowercase().contains("/shorts/")
                        && seen.insert(vid.to_string())
                    {
                        let meta_vm = lm
                            .pointer("/metadata/lockupMetadataViewModel")
                            .unwrap_or(&Value::Null);
                        let title = extract_text_val(meta_vm.get("title").unwrap_or(&Value::Null))
                            .trim()
                            .to_string();
                        let rows = meta_vm
                            .pointer("/metadata/contentMetadataViewModel/metadataRows")
                            .and_then(|v| v.as_array())
                            .cloned()
                            .unwrap_or_default();
                        let mut author = String::new();
                        let mut views_text = String::new();
                        let mut published_text = String::new();
                        let is_meta_metric = |txt: &str| -> bool {
                            let low = txt.to_ascii_lowercase();
                            low.contains("visualiza")
                                || low.contains("vista")
                                || low.contains("view")
                                || low.contains("espectador")
                                || low.contains("watching")
                                || low.contains("hace ")
                                || low.contains(" ago")
                                || low.contains("emitido")
                                || low.contains("transmitido")
                                || low.contains("streamed")
                                || low.contains("premiered")
                                || low.contains("estreno")
                                || low.contains("programado")
                                || low.contains("scheduled")
                        };
                        let is_views_metric = |txt: &str| -> bool {
                            let low = txt.to_ascii_lowercase();
                            low.contains("visualiza")
                                || low.contains("vista")
                                || low.contains("view")
                                || low.contains("espectador")
                                || low.contains("watching")
                        };
                        for (r_idx, row) in rows.iter().enumerate() {
                            if let Some(parts) = row.get("metadataParts").and_then(|v| v.as_array()) {
                                for (p_idx, part) in parts.iter().enumerate() {
                                    let txt = extract_text_val(
                                        part.get("text").unwrap_or(&Value::Null),
                                    )
                                    .trim()
                                    .to_string();
                                    if txt.is_empty() {
                                        continue;
                                    }
                                    if r_idx == 0 && p_idx == 0 && rows.len() > 1 && !is_meta_metric(&txt) {
                                        author = txt;
                                    } else if is_views_metric(&txt) {
                                        if views_text.is_empty() {
                                            views_text = txt;
                                        }
                                    } else if published_text.is_empty() && (r_idx > 0 || p_idx > 0 || is_meta_metric(&txt)) {
                                        published_text = txt;
                                    } else if author.is_empty() && r_idx == 0 && p_idx == 0 && !is_meta_metric(&txt) {
                                        author = txt;
                                    } else if published_text.is_empty() {
                                        published_text = txt;
                                    }
                                }
                            }
                        }

                        let mut dur_str = String::new();
                        let mut is_live = false;
                        let mut watched_pct: u32 = 0;
                        let cimg = lm
                            .pointer("/contentImage/thumbnailViewModel")
                            .unwrap_or(&Value::Null);
                        if let Some(overlays) = cimg.get("overlays").and_then(|v| v.as_array()) {
                            for ov in overlays {
                                if let Some(pb) = ov.get("thumbnailOverlayProgressBarViewModel") {
                                    let pct = pb.get("startPercent").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                                    watched_pct = watched_pct.max(pct.min(100));
                                }
                                if let Some(pb2) = ov.pointer("/thumbnailBottomOverlayViewModel/progressBar/thumbnailOverlayProgressBarViewModel") {
                                    let pct = pb2.get("startPercent").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                                    watched_pct = watched_pct.max(pct.min(100));
                                }
                                let mut badge_arrs: Vec<&Value> = Vec::new();
                                if let Some(b1) = ov
                                    .pointer("/thumbnailOverlayBadgeViewModel/thumbnailBadges")
                                    .and_then(|v| v.as_array())
                                {
                                    badge_arrs.extend(b1.iter());
                                }
                                if let Some(b2) = ov
                                    .pointer("/thumbnailBottomOverlayViewModel/badges")
                                    .and_then(|v| v.as_array())
                                {
                                    badge_arrs.extend(b2.iter());
                                }
                                for b in badge_arrs {
                                    let tb = b.get("thumbnailBadgeViewModel").unwrap_or(b);
                                    let txt = tb
                                        .get("text")
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("")
                                        .trim()
                                        .to_string();
                                    if is_badge_live(tb) {
                                        is_live = true;
                                    } else if txt.contains(':') && dur_str.is_empty() {
                                        dur_str = txt;
                                    }
                                }
                            }
                        }
                        let dur_sec = parse_duration_text(&dur_str);
                        if !title.is_empty() && !is_short_video(dur_sec, nav_url, &title, is_live) {
                            let thumb = pick_best_thumb(cimg.pointer("/image/sources"), vid);
                            let avatar = pick_best_thumb(
                                meta_vm.pointer("/image/decoratedAvatarViewModel/avatar/avatarViewModel/image/sources"),
                                "",
                            );
                            let channel_id = find_channel_id(meta_vm);
                            out.push(YtVideoItem {
                                id: vid.to_string(),
                                title,
                                author: if author.is_empty() {
                                    "YouTube".to_string()
                                } else {
                                    author
                                },
                                channel_id,
                                duration: if is_live {
                                    "EN VIVO".to_string()
                                } else {
                                    dur_str
                                },
                                duration_sec: dur_sec,
                                views_text,
                                published_text,
                                thumb_url: thumb,
                                avatar_url: avatar,
                                is_live,
                                watched_pct,
                                published_unix: 0,
                            });
                        }
                    }
                    return;
                }

                for v in map.values() {
                    if out.len() >= limit {
                        break;
                    }
                    walk(v, limit, block_shelves, out, seen);
                }
            }
            _ => {}
        }
    }

    walk(root, limit, block_shelves, &mut out, &mut seen);
    out
}

fn extract_channel_cards(root: &Value, limit: usize) -> Vec<YtChannelCard> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    fn walk(
        node: &Value,
        limit: usize,
        out: &mut Vec<YtChannelCard>,
        seen: &mut HashSet<String>,
    ) {
        if out.len() >= limit {
            return;
        }
        match node {
            Value::Array(arr) => {
                for el in arr {
                    if out.len() >= limit {
                        break;
                    }
                    walk(el, limit, out, seen);
                }
            }
            Value::Object(map) => {
                if let Some(cr) = map.get("channelRenderer") {
                    let cid = cr
                        .get("channelId")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim();
                    if !cid.is_empty() && seen.insert(cid.to_string()) {
                        let title = extract_text_val(cr.get("title").unwrap_or(&Value::Null))
                            .trim()
                            .to_string();
                        let subs = extract_text_val(
                            cr.get("videoCountText").unwrap_or(&Value::Null),
                        )
                        .trim()
                        .to_string();
                        let handle = extract_text_val(
                            cr.get("subscriberCountText").unwrap_or(&Value::Null),
                        )
                        .trim()
                        .to_string();
                        let avatar_url = pick_best_thumb(cr.pointer("/thumbnail/thumbnails"), "");
                        out.push(YtChannelCard {
                            id: cid.to_string(),
                            title,
                            handle,
                            subscribers: subs,
                            avatar_url,
                        });
                    }
                    return;
                }
                for v in map.values() {
                    if out.len() >= limit {
                        break;
                    }
                    walk(v, limit, out, seen);
                }
            }
            _ => {}
        }
    }
    walk(root, limit, &mut out, &mut seen);
    out
}

async fn post_innertube(endpoint: &str, payload: Value) -> Result<Value, String> {
    let url = format!("https://www.youtube.com/youtubei/v1/{endpoint}?prettyPrint=false");
    let headers = build_innertube_headers("https://www.youtube.com");
    let mut req = shared_http().post(&url);
    for (k, v) in headers {
        req = req.header(&k, &v);
    }
    let resp = req
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Error conectando con YouTube: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("YouTube HTTP {}", resp.status().as_u16()));
    }
    resp.json::<Value>()
        .await
        .map_err(|e| format!("Respuesta JSON inválida de YouTube: {e}"))
}

#[tauri::command]
pub async fn yt_get_home_feed(
    continuation: Option<String>,
    exclude_ids: Option<Vec<String>>,
    min_items: Option<usize>,
) -> Result<YtHomeResponse, String> {
    let target_count = min_items.unwrap_or(28).clamp(12, 60);
    let mut skip: HashSet<String> = exclude_ids.unwrap_or_default().into_iter().collect();

    let mut payload = web_context();
    let is_first = continuation
        .as_deref()
        .map(|s| s.trim().is_empty())
        .unwrap_or(true);
    if is_first {
        payload["browseId"] = json!("FEwhat_to_watch");
    } else if let Some(tok) = continuation.clone() {
        if let Some(seed_idx) = tok.strip_prefix("GUEST_SEED:") {
            let seeds = [
                "tendencias youtube español",
                "tecnologia ciencia gaming",
                "directos en vivo español",
                "programacion ia arquitectura",
                "musica en vivo conciertos 4k",
                "documentales espacio historia",
            ];
            let idx = seed_idx.parse::<usize>().unwrap_or(0) % seeds.len();
            let mut sp = web_context();
            sp["query"] = json!(seeds[idx]);
            let d = post_innertube("search", sp).await?;
            let items: Vec<YtVideoItem> = extract_innertube_videos(&d, 36, false)
                .into_iter()
                .filter(|x| skip.insert(x.id.clone()))
                .collect();
            return Ok(YtHomeResponse {
                items,
                continuation: Some(format!("GUEST_SEED:{}", (idx + 1) % seeds.len())),
            });
        }
        payload["continuation"] = json!(tok);
    }

    let data = post_innertube("browse", payload).await?;
    let mut items: Vec<YtVideoItem> = extract_innertube_videos(&data, 48, true)
        .into_iter()
        .filter(|x| skip.insert(x.id.clone()))
        .collect();
    let mut next_tok = extract_continuation_token(&data);

    // Follow continuation hops up to 4 times until target_count is reached (keeps pages of 24 full!)
    let mut hops = 0u8;
    while items.len() < target_count && hops < 4 {
        let Some(tok) = next_tok.clone() else {
            break;
        };
        if tok.starts_with("GUEST_SEED:") {
            break;
        }
        hops += 1;
        let mut p_next = web_context();
        p_next["continuation"] = json!(tok);
        let Ok(d_next) = post_innertube("browse", p_next).await else {
            break;
        };
        let extra = extract_innertube_videos(&d_next, 36, true);
        let prev_len = items.len();
        for it in extra {
            if skip.insert(it.id.clone()) {
                items.push(it);
            }
        }
        let new_tok = extract_continuation_token(&d_next);
        if new_tok.as_deref() == next_tok.as_deref() || (items.len() == prev_len && new_tok.is_none()) {
            next_tok = None;
            break;
        }
        next_tok = new_tok;
    }

    // Guest / unauthenticated fallback when YouTube hides FEwhat_to_watch
    if is_first && items.is_empty() {
        let mut p_exp = web_context();
        p_exp["browseId"] = json!("FEexplore");
        if let Ok(d_exp) = post_innertube("browse", p_exp).await {
            items = extract_innertube_videos(&d_exp, 36, true)
                .into_iter()
                .filter(|x| skip.insert(x.id.clone()))
                .collect();
            next_tok = extract_continuation_token(&d_exp);
        }
        if items.len() < target_count {
            let mut s1 = web_context();
            s1["query"] = json!("tecnologia gaming español");
            let mut s2 = web_context();
            s2["query"] = json!("en vivo directo español");
            let (r1, r2) = tokio::join!(post_innertube("search", s1), post_innertube("search", s2));
            for res in [r1, r2] {
                if let Ok(d) = res {
                    for it in extract_innertube_videos(&d, 24, false) {
                        if skip.insert(it.id.clone()) {
                            items.push(it);
                        }
                    }
                }
            }
            if next_tok.is_none() {
                next_tok = Some("GUEST_SEED:0".to_string());
            }
        }
    }

    Ok(YtHomeResponse {
        items,
        continuation: next_tok,
    })
}

#[tauri::command]
pub async fn yt_search(query: String) -> Result<YtSearchResponse, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(YtSearchResponse {
            videos: Vec::new(),
            channels: Vec::new(),
        });
    }
    let mut payload = web_context();
    payload["query"] = json!(q);
    let data = post_innertube("search", payload).await?;
    let videos = extract_innertube_videos(&data, 24, false);
    let channels = extract_channel_cards(&data, 12);
    Ok(YtSearchResponse { videos, channels })
}

#[tauri::command]
pub async fn yt_get_channel_page(channel_id: String) -> Result<YtChannelPage, String> {
    let mut cid = channel_id.trim().to_string();
    if cid.is_empty() {
        return Err("ID de canal vacío.".into());
    }
    if cid.starts_with('@') || !cid.starts_with("UC") {
        let mut q_pay = web_context();
        q_pay["query"] = json!(cid.clone());
        if let Ok(sr) = post_innertube("search", q_pay).await {
            let found_id = find_channel_id(&sr);
            if !found_id.is_empty() {
                cid = found_id;
            }
        }
    }

    let mut pay_vids = web_context();
    pay_vids["browseId"] = json!(cid.clone());
    pay_vids["params"] = json!("EgZ2aWRlb3PyBgQKAjoA");

    let mut pay_live = web_context();
    pay_live["browseId"] = json!(cid.clone());
    pay_live["params"] = json!("EgdzdHJlYW1z8gYECgJ6AA==");

    let (res_vids, res_live) = tokio::join!(
        post_innertube("browse", pay_vids),
        post_innertube("browse", pay_live)
    );
    let d_vids = res_vids?;

    let mut title = String::new();
    let mut handle = String::new();
    let mut subscribers = String::new();
    let mut avatar_url = String::new();

    if let Some(ph) = d_vids
        .pointer("/header/pageHeaderRenderer/content/pageHeaderViewModel")
    {
        title = extract_text_val(ph.get("title").unwrap_or(&Value::Null))
            .trim()
            .to_string();
        if let Some(rows) = ph
            .pointer("/metadata/contentMetadataViewModel/metadataRows")
            .and_then(|v| v.as_array())
        {
            for r in rows {
                if let Some(parts) = r.get("metadataParts").and_then(|v| v.as_array()) {
                    for p in parts {
                        let txt = extract_text_val(p.get("text").unwrap_or(&Value::Null))
                            .trim()
                            .to_string();
                        if txt.starts_with('@') && handle.is_empty() {
                            handle = txt;
                        } else if (txt.to_ascii_lowercase().contains("suscriptor")
                            || txt.to_ascii_lowercase().contains("subscriber"))
                            && subscribers.is_empty()
                        {
                            subscribers = txt;
                        }
                    }
                }
            }
        }
        avatar_url = pick_best_thumb(
            ph.pointer("/image/decoratedAvatarViewModel/avatar/avatarViewModel/image/sources"),
            "",
        );
    }
    if let Some(meta) = d_vids.pointer("/metadata/channelMetadataRenderer") {
        if title.is_empty() {
            title = meta
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
        }
        if avatar_url.is_empty() {
            avatar_url = pick_best_thumb(meta.pointer("/avatar/thumbnails"), "");
        }
    }

    let mut videos = extract_innertube_videos(&d_vids, 36, false);
    let videos_cont = extract_continuation_token(&d_vids);
    for v in &mut videos {
        if v.channel_id.is_empty() {
            v.channel_id = cid.clone();
        }
        if !title.is_empty() && (v.author.is_empty() || v.author == "YouTube") {
            v.author = title.clone();
        }
        if !avatar_url.is_empty() && v.avatar_url.is_empty() {
            v.avatar_url = avatar_url.clone();
        }
    }

    let (streams, streams_cont) = match res_live {
        Ok(d_live) => {
            let mut st = extract_innertube_videos(&d_live, 24, false);
            let cont = extract_continuation_token(&d_live);
            for v in &mut st {
                if v.channel_id.is_empty() {
                    v.channel_id = cid.clone();
                }
                if !title.is_empty() && (v.author.is_empty() || v.author == "YouTube") {
                    v.author = title.clone();
                }
                if !avatar_url.is_empty() && v.avatar_url.is_empty() {
                    v.avatar_url = avatar_url.clone();
                }
            }
            (st, cont)
        }
        Err(_) => (Vec::new(), None),
    };

    Ok(YtChannelPage {
        id: cid,
        title: if title.is_empty() {
            "Canal de YouTube".to_string()
        } else {
            title
        },
        handle,
        subscribers,
        avatar_url,
        videos,
        streams,
        videos_cont,
        streams_cont,
    })
}

fn find_comments_continuation_token(root: &Value) -> Option<String> {
    fn walk_any_tok(node: &Value) -> Option<String> {
        match node {
            Value::Object(map) => {
                if let Some(t) = map.get("token").and_then(|v| v.as_str()) {
                    if !t.is_empty() {
                        return Some(t.to_string());
                    }
                }
                for v in map.values() {
                    if let Some(found) = walk_any_tok(v) {
                        return Some(found);
                    }
                }
                None
            }
            Value::Array(arr) => arr.iter().find_map(walk_any_tok),
            _ => None,
        }
    }
    fn walk_panel(node: &Value) -> Option<String> {
        match node {
            Value::Object(map) => {
                let pid = map.get("panelIdentifier").and_then(|v| v.as_str()).unwrap_or("");
                let tid = map.get("targetId").and_then(|v| v.as_str()).unwrap_or("");
                if pid == "engagement-panel-comments-section" || tid == "engagement-panel-comments-section" {
                    if let Some(t) = walk_any_tok(node) {
                        return Some(t);
                    }
                }
                for v in map.values() {
                    if let Some(found) = walk_panel(v) {
                        return Some(found);
                    }
                }
                None
            }
            Value::Array(arr) => arr.iter().find_map(walk_panel),
            _ => None,
        }
    }
    walk_panel(root)
}

fn collect_entity_comments(root: &Value, comments: &mut Vec<YtComment>, seen: &mut HashSet<String>) {
    if let Some(muts) = root.pointer("/frameworkUpdates/entityBatchUpdate/mutations").and_then(|v| v.as_array()) {
        for m in muts {
            if comments.len() >= 30 {
                break;
            }
            let Some(ce) = m.pointer("/payload/commentEntityPayload") else {
                continue;
            };
            let cid = ce.pointer("/properties/commentId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let text = ce.pointer("/properties/content/content").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            if text.is_empty() {
                continue;
            }
            let dedup_key = if cid.is_empty() { format!("{}|{}", ce.pointer("/author/displayName").and_then(|v| v.as_str()).unwrap_or(""), &text[..text.len().min(32)]) } else { cid };
            if !seen.insert(dedup_key) {
                continue;
            }
            let author = ce.pointer("/author/displayName").and_then(|v| v.as_str()).unwrap_or("Usuario").trim().to_string();
            let avatar_url = ce.pointer("/author/avatarThumbnailUrl").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let published = ce.pointer("/properties/publishedTime").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let likes = ce
                .pointer("/toolbar/likeCountNotliked")
                .or_else(|| ce.pointer("/toolbar/likeCountLiked"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            comments.push(YtComment {
                author,
                avatar_url,
                published,
                text,
                likes,
            });
        }
    }
}

fn collect_watch_meta(root: &Value, video_id: &str) -> YtWatchMeta {
    let mut description = String::new();
    let mut subscribers_text = String::new();
    let mut likes_text = String::new();
    let mut comments = Vec::new();
    let mut seen_comments = HashSet::new();

    fn walk_meta(
        node: &Value,
        desc: &mut String,
        subs: &mut String,
        likes: &mut String,
        comments: &mut Vec<YtComment>,
        seen: &mut HashSet<String>,
    ) {
        match node {
            Value::Array(arr) => {
                for el in arr {
                    walk_meta(el, desc, subs, likes, comments, seen);
                }
            }
            Value::Object(map) => {
                if desc.is_empty() {
                    if let Some(s) = node.pointer("/attributedDescriptionBodyText/content").and_then(|v| v.as_str()) {
                        if !s.trim().is_empty() {
                            *desc = s.to_string();
                        }
                    } else if let Some(s) = map.get("attributedDescription").and_then(|v| v.get("content")).and_then(|v| v.as_str()) {
                        if !s.trim().is_empty() {
                            *desc = s.to_string();
                        }
                    } else if let Some(s) = map.get("videoSecondaryInfoRenderer") {
                        let d = extract_text_val(s.get("attributedDescription").or_else(|| s.get("description")).unwrap_or(&Value::Null));
                        if !d.trim().is_empty() {
                            *desc = d;
                        }
                    }
                }
                if subs.is_empty() {
                    if let Some(sub) = node.pointer("/videoOwnerRenderer/subscriberCountText") {
                        let t = extract_text_val(sub).trim().to_string();
                        if !t.is_empty() {
                            *subs = t;
                        }
                    }
                }
                if likes.is_empty() {
                    if let Some(l) = node.pointer("/segmentedLikeDislikeButtonViewModel/likeButtonViewModel/likeButtonViewModel/toggleButtonViewModel/toggleButtonViewModel/defaultButtonViewModel/buttonViewModel/title") {
                        let t = extract_text_val(l).trim().to_string();
                        if !t.is_empty() && t != "Me gusta" && t != "Like" {
                            *likes = t;
                        }
                    }
                }
                if comments.len() < 30 {
                    if let Some(cr) = map.get("commentRenderer") {
                        let author = extract_text_val(cr.get("authorText").unwrap_or(&Value::Null))
                            .trim()
                            .to_string();
                        let text = extract_text_val(cr.get("contentText").unwrap_or(&Value::Null))
                            .trim()
                            .to_string();
                        let published = extract_text_val(cr.get("publishedTimeText").unwrap_or(&Value::Null))
                            .trim()
                            .to_string();
                        let avatar_url = pick_best_thumb(cr.pointer("/authorThumbnail/thumbnails"), "");
                        let lk = extract_text_val(cr.get("voteCount").unwrap_or(&Value::Null))
                            .trim()
                            .to_string();
                        if !text.is_empty() && seen.insert(format!("{author}|{}", &text[..text.len().min(32)])) {
                            comments.push(YtComment {
                                author,
                                avatar_url,
                                published,
                                text,
                                likes: lk,
                            });
                        }
                        return;
                    }
                }
                for v in map.values() {
                    walk_meta(v, desc, subs, likes, comments, seen);
                }
            }
            _ => {}
        }
    }

    collect_entity_comments(root, &mut comments, &mut seen_comments);
    walk_meta(
        root,
        &mut description,
        &mut subscribers_text,
        &mut likes_text,
        &mut comments,
        &mut seen_comments,
    );
    let related = extract_innertube_videos(root, 12, false);
    YtWatchMeta {
        video_id: video_id.to_string(),
        description,
        subscribers_text,
        likes_text,
        related,
        comments,
    }
}

#[tauri::command]
pub async fn yt_get_watch_meta(video_id: String) -> Result<YtWatchMeta, String> {
    let vid = video_id.trim();
    if vid.is_empty() {
        return Err("video_id vacío".into());
    }
    let mut payload = web_context();
    payload["videoId"] = json!(vid);
    let data = post_innertube("next", payload).await?;
    let mut meta = collect_watch_meta(&data, vid);
    if meta.comments.is_empty() {
        if let Some(tok) = find_comments_continuation_token(&data) {
            let mut c_payload = web_context();
            c_payload["continuation"] = json!(tok);
            if let Ok(c_data) = post_innertube("next", c_payload).await {
                let mut seen = HashSet::new();
                collect_entity_comments(&c_data, &mut meta.comments, &mut seen);
                if meta.comments.is_empty() {
                    let extra = collect_watch_meta(&c_data, vid);
                    meta.comments = extra.comments;
                }
            }
        }
    }
    Ok(meta)
}

fn find_bin_tool(names: &[&str]) -> Option<PathBuf> {
    if let Ok(exe) = std::env::current_exe() {
        let mut dir = exe.parent().map(|p| p.to_path_buf());
        for _ in 0..4 {
            if let Some(d) = dir {
                for nm in names {
                    let c1 = d.join(nm);
                    if c1.exists() {
                        return Some(c1);
                    }
                    let c2 = d.join("bin").join(nm);
                    if c2.exists() {
                        return Some(c2);
                    }
                }
                dir = d.parent().map(|p| p.to_path_buf());
            } else {
                break;
            }
        }
    }
    let repo_bin = PathBuf::from(r"C:\Users\benja\Desktop\Proyectos\SwiftPlay-v2\bin");
    for nm in names {
        let c = repo_bin.join(nm);
        if c.exists() {
            return Some(c);
        }
    }
    None
}

fn find_on_system_path(names: &[&str]) -> Option<PathBuf> {
    if let Some(path_os) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_os) {
            for nm in names {
                let cand = dir.join(nm);
                if cand.is_file() {
                    return Some(cand);
                }
            }
        }
    }
    None
}

pub(crate) fn find_ytdlp_exe() -> Option<PathBuf> {
    if let Some(p) = find_bin_tool(&["yt-dlp.exe"]) {
        return Some(p);
    }
    if let Some(p) = find_on_system_path(&["yt-dlp.exe", "yt-dlp"]) {
        return Some(p);
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        let py_root = local.join("Programs").join("Python");
        if let Ok(entries) = std::fs::read_dir(py_root) {
            for ent in entries.flatten() {
                let cand = ent.path().join("Scripts").join("yt-dlp.exe");
                if cand.is_file() {
                    return Some(cand);
                }
            }
        }
    }
    Some(PathBuf::from("yt-dlp"))
}

fn find_js_runtime_arg() -> Option<(String, String)> {
    if let Some(p) = find_bin_tool(&["qjs.exe"]) {
        return Some(("quickjs".to_string(), p.display().to_string()));
    }
    if let Some(p) = find_bin_tool(&["deno.exe"]).or_else(|| find_on_system_path(&["deno.exe"])) {
        return Some(("deno".to_string(), p.display().to_string()));
    }
    if let Some(p) = find_bin_tool(&["node.exe"]).or_else(|| find_on_system_path(&["node.exe"])) {
        return Some(("node".to_string(), p.display().to_string()));
    }
    for fixed in [
        r"C:\Program Files\nodejs\node.exe",
        r"C:\Program Files (x86)\nodejs\node.exe",
    ] {
        let p = PathBuf::from(fixed);
        if p.is_file() {
            return Some(("node".to_string(), p.display().to_string()));
        }
    }
    None
}

fn find_ytdlp_python() -> Option<PathBuf> {
    if let Ok(exe) = std::env::current_exe() {
        let mut dir = exe.parent().map(|p| p.to_path_buf());
        for _ in 0..5 {
            if let Some(d) = dir {
                for cand in [
                    d.join("python").join("python.exe"),
                    d.join(".venv").join("Scripts").join("python.exe"),
                ] {
                    if cand.exists() {
                        return Some(cand);
                    }
                }
                dir = d.parent().map(|p| p.to_path_buf());
            } else {
                break;
            }
        }
    }
    let fallback = PathBuf::from(r"C:\Users\benja\Desktop\Proyectos\SwiftPlay-v2\.venv\Scripts\python.exe");
    if fallback.exists() {
        return Some(fallback);
    }
    None
}

fn ytdlp_cache_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .map(|d| d.join("SwiftPlay-v2").join("ytdlp_cache"))
        .unwrap_or_else(|| std::env::temp_dir().join("sp2_ytdlp_cache"));
    let _ = std::fs::create_dir_all(&base);
    base
}

fn kill_process_tree(pid: u32) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Stdio;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let pid_s = pid.to_string();
        if let Ok(mut tk) = Command::new("taskkill")
            .args(["/F", "/T", "/PID", &pid_s])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
        {
            let _ = tk.wait();
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = pid;
}

const YTDLP_WORKER_PY: &str = r#"
import sys, os, glob, json, threading
try:
    import yt_dlp
except Exception as e:
    sys.stdout.write(json.dumps({"ok": False, "fatal": f"no_yt_dlp: {e}"}) + "\n")
    sys.stdout.flush()
    sys.exit(2)

try:
    from yt_dlp.extractor.youtube.jsc._builtin.ejs import EJSBaseJCP
    EJSBaseJCP._ENABLE_PREPROCESSED_PLAYER_CACHE = True
except Exception:
    pass

idle_timer = None
def cancel_idle():
    global idle_timer
    if idle_timer is not None:
        idle_timer.cancel()
        idle_timer = None

def arm_idle():
    global idle_timer
    cancel_idle()
    idle_timer = threading.Timer(45.0, os._exit, [0])
    idle_timer.daemon = True
    idle_timer.start()

arm_idle()
js_name = sys.argv[1] if len(sys.argv) > 1 else ""
js_path = sys.argv[2] if len(sys.argv) > 2 else ""
cache_dir = sys.argv[3] if len(sys.argv) > 3 else ""

if cache_dir:
    try:
        cs_dir = os.path.join(cache_dir, "challenge-solver")
        if os.path.isdir(cs_dir):
            pfiles = glob.glob(os.path.join(cs_dir, "player*"))
            if len(pfiles) > 3:
                pfiles.sort(key=lambda p: os.path.getmtime(p), reverse=True)
                for old_p in pfiles[3:]:
                    try:
                        os.remove(old_p)
                    except Exception:
                        pass
    except Exception:
        pass

base_opts = {
    "quiet": True,
    "no_warnings": True,
    "noplaylist": True,
    "skip_download": True,
    "ignore_no_formats_error": True,
    "nocheckcertificate": True,
    "socket_timeout": 5,
}
if cache_dir:
    base_opts["cachedir"] = cache_dir
if js_name and js_path:
    base_opts["js_runtimes"] = {js_name: {"path": js_path}}

ydl_pool = {}
last_ck_hash = ""

def get_ydl(clients_tuple, cfile):
    use_auth = bool(cfile)
    key = (clients_tuple, use_auth)
    ydl = ydl_pool.get(key)
    if ydl is None:
        opts = dict(base_opts)
        if clients_tuple:
            skip = ["initial_data"]
            opts["extractor_args"] = {
                "youtube": {
                    "player_client": list(clients_tuple),
                    "player_skip": skip,
                }
            }
        if use_auth:
            opts["cookiefile"] = cfile
        ydl = yt_dlp.YoutubeDL(opts)
        ydl_pool[key] = ydl
    return ydl

def has_usable(info, mode):
    if not info:
        return False
    if mode == "audio":
        for f in (info.get("formats") or []):
            vc = f.get("vcodec") or "none"
            ac = f.get("acodec") or "none"
            fid = str(f.get("format_id") or "")
            if vc == "none" and (ac != "none" or fid.startswith(("234", "233"))) and f.get("url"):
                return True
        return False
    if info.get("is_live") and info.get("manifest_url"):
        return True
    for f in (info.get("formats") or []):
        if (f.get("vcodec") or "none") != "none" and (f.get("height") or 0) > 0 and f.get("url"):
            return True
    return False

for line in sys.stdin:
    cancel_idle()
    line = line.strip()
    if not line:
        arm_idle()
        continue
    try:
        req = json.loads(line)
        url = req["url"]
        cfile = req.get("cookiefile") or ""
        ck_hash = req.get("ck_hash") or ""
        mode = req.get("mode") or "video"
        if ck_hash != last_ck_hash:
            for k in [k for k in ydl_pool if k[1]]:
                ydl_pool.pop(k, None)
            last_ck_hash = ck_hash

        if mode == "audio":
            plans = [("tv", "web_safari"), ()] if cfile else [(), ("tv", "web_safari")]
        else:
            plans = [(), ("web_safari", "tv")]
        clean = {}
        last_exc = None
        for clients_tuple in plans:
            try:
                ydl = get_ydl(clients_tuple, cfile)
                info = ydl.extract_info(url, download=False)
                if has_usable(info, mode):
                    clean = ydl.sanitize_info(info) or {}
                    last_exc = None
                    break
                if info and not clean:
                    clean = ydl.sanitize_info(info) or {}
            except Exception as ex:
                last_exc = ex

        if not has_usable(clean, mode) and last_exc is not None:
            raise last_exc

        sys.stdout.write(json.dumps({"ok": True, "info": clean}, ensure_ascii=True, default=str) + "\n")
        sys.stdout.flush()
    except Exception as exc:
        sys.stdout.write(json.dumps({"ok": False, "err": str(exc)}, ensure_ascii=True) + "\n")
        sys.stdout.flush()
    finally:
        arm_idle()
"#;

struct PyWorkerState {
    child: std::process::Child,
    stdin: std::process::ChildStdin,
    rx: std::sync::mpsc::Receiver<String>,
}

static PY_WORKER: OnceLock<Mutex<Option<PyWorkerState>>> = OnceLock::new();
static PY_WORKER_DISABLED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn py_worker_slot() -> &'static Mutex<Option<PyWorkerState>> {
    PY_WORKER.get_or_init(|| Mutex::new(None))
}

pub fn shutdown_ytdlp_worker() {
    if let Ok(mut guard) = py_worker_slot().try_lock() {
        if let Some(mut w) = guard.take() {
            kill_process_tree(w.child.id());
            let _ = w.child.kill();
            let _ = w.child.wait();
        }
    }
}

fn try_warm_python_worker(
    url: &str,
    cookie_path: Option<&str>,
    ck_hash: &str,
    audio_only: bool,
) -> Option<Result<Value, String>> {
    use std::io::{BufRead, BufReader, Write};
    use std::process::Stdio;
    if PY_WORKER_DISABLED.load(std::sync::atomic::Ordering::Relaxed) {
        return None;
    }
    let py = find_ytdlp_python()?;
    let mut guard = {
        let deadline = Instant::now() + Duration::from_millis(2000);
        loop {
            match py_worker_slot().try_lock() {
                Ok(g) => break g,
                Err(std::sync::TryLockError::WouldBlock) => {
                    if Instant::now() >= deadline {
                        return None;
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                Err(_) => return None,
            }
        }
    };

    let needs_spawn = match guard.as_mut() {
        Some(w) => matches!(w.child.try_wait(), Ok(Some(_)) | Err(_)),
        None => true,
    };
    if needs_spawn {
        guard.take();
        let mut cmd = Command::new(&py);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        cmd.arg("-X").arg("utf8").arg("-u").arg("-c").arg(YTDLP_WORKER_PY);
        if let Some((jn, jp)) = find_js_runtime_arg() {
            cmd.arg(jn).arg(jp);
        } else {
            cmd.arg("").arg("");
        }
        cmd.arg(ytdlp_cache_dir());
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let mut child = cmd.spawn().ok()?;
        let stdin = child.stdin.take()?;
        let stdout = child.stdout.take()?;
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            let mut buf = String::new();
            while reader.read_line(&mut buf).ok().filter(|&n| n > 0).is_some() {
                let line = buf.trim().to_string();
                buf.clear();
                if !line.is_empty() && tx.send(line).is_err() {
                    break;
                }
            }
        });
        *guard = Some(PyWorkerState { child, stdin, rx });
    }

    let w = guard.as_mut()?;
    let payload = json!({
        "url": url,
        "cookiefile": cookie_path.unwrap_or(""),
        "ck_hash": ck_hash,
        "mode": if audio_only { "audio" } else { "video" },
    })
    .to_string();
    if writeln!(w.stdin, "{payload}").is_err() || w.stdin.flush().is_err() {
        if let Some(mut dead) = guard.take() {
            kill_process_tree(dead.child.id());
            let _ = dead.child.kill();
            let _ = dead.child.wait();
        }
        return None;
    }
    match w.rx.recv_timeout(Duration::from_secs(16)) {
        Ok(line) => {
            if let Ok(v) = serde_json::from_str::<Value>(&line) {
                if v.get("fatal").is_some() {
                    PY_WORKER_DISABLED.store(true, std::sync::atomic::Ordering::Relaxed);
                    if let Some(mut dead) = guard.take() {
                        kill_process_tree(dead.child.id());
                        let _ = dead.child.kill();
                        let _ = dead.child.wait();
                    }
                    return None;
                }
                if v.get("ok").and_then(|b| b.as_bool()).unwrap_or(false) {
                    if let Some(info) = v.get("info").cloned() {
                        return Some(Ok(info));
                    }
                }
                let err = v
                    .get("err")
                    .and_then(|s| s.as_str())
                    .unwrap_or("Error desconocido")
                    .to_string();
                return Some(Err(err));
            }
            None
        }
        Err(_) => {
            if let Some(mut dead) = guard.take() {
                kill_process_tree(dead.child.id());
                let _ = dead.child.kill();
                let _ = dead.child.wait();
            }
            Some(Err("Tiempo de espera agotado al resolver el video en YouTube.".into()))
        }
    }
}

fn fnv1a_64_hex(data: &[u8]) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in data {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

fn run_ytdlp_cli_once(
    ytdlp: &PathBuf,
    url: &str,
    cookie_str: Option<&str>,
    clients_arg: Option<&str>,
) -> Result<Value, String> {
    use std::io::Read;
    use std::process::Stdio;

    let mut cmd = Command::new(ytdlp);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let cache_dir = ytdlp_cache_dir();
    cmd.args([
        "--dump-single-json",
        "--ignore-no-formats-error",
        "--no-playlist",
        "--no-warnings",
        "--no-check-certificates",
        "--skip-download",
        "--cache-dir",
    ]);
    cmd.arg(&cache_dir);
    if let Some(ca) = clients_arg {
        cmd.args(["--extractor-args", ca]);
    }
    cmd.args(["--socket-timeout", "5"]);
    if let Some((jn, jp)) = find_js_runtime_arg() {
        cmd.arg("--js-runtimes").arg(format!("{jn}:{jp}"));
    }
    if let Some(cp) = cookie_str {
        cmd.arg("--cookies").arg(cp);
    }
    cmd.arg(url);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Error ejecutando yt-dlp: {e}"))?;

    let mut out_pipe = child.stdout.take();
    let mut err_pipe = child.stderr.take();
    let t_out = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut r) = out_pipe {
            let _ = r.read_to_end(&mut buf);
        }
        buf
    });
    let t_err = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut r) = err_pipe {
            let _ = r.read_to_end(&mut buf);
        }
        buf
    });

    let deadline = Instant::now() + Duration::from_secs(14);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {
                if Instant::now() >= deadline {
                    kill_process_tree(child.id());
                    let _ = child.kill();
                    let _ = child.wait();
                    let _ = t_out.join();
                    let _ = t_err.join();
                    return Err("Tiempo de espera agotado al resolver el video en YouTube.".into());
                }
                std::thread::sleep(Duration::from_millis(80));
            }
            Err(e) => {
                kill_process_tree(child.id());
                let _ = child.kill();
                return Err(format!("Error esperando yt-dlp: {e}"));
            }
        }
    }

    let stdout_bytes = t_out.join().unwrap_or_default();
    let stderr_bytes = t_err.join().unwrap_or_default();
    let stdout_str = String::from_utf8_lossy(&stdout_bytes);
    if stdout_str.trim().starts_with('{') {
        if let Ok(v) = serde_json::from_str::<Value>(&stdout_str) {
            return Ok(v);
        }
    }
    let err = String::from_utf8_lossy(&stderr_bytes);
    Err(format!(
        "No se pudo obtener el stream de YouTube: {}",
        err.lines().last().unwrap_or("error desconocido")
    ))
}

pub(crate) fn run_ytdlp_dump(
    ytdlp: &PathBuf,
    url: &str,
    use_cookies: bool,
    audio_only: bool,
) -> Result<Value, String> {
    let ck_hash = if use_cookies {
        crate::youtube::auth::load_session_cookies()
            .map(|c| fnv1a_64_hex(c.as_bytes()))
            .unwrap_or_default()
    } else {
        String::new()
    };
    let cookie_guard = if use_cookies {
        TempCookieGuard::from_session()
    } else {
        None
    };
    let cookie_str = cookie_guard
        .as_ref()
        .and_then(|cg| cg.path())
        .map(|p| p.display().to_string());

    let started = Instant::now();
    if let Some(py_res) = try_warm_python_worker(url, cookie_str.as_deref(), &ck_hash, audio_only) {
        match py_res {
            Ok(v) if has_playable_formats(&v, audio_only) => return Ok(v),
            Err(e) => return Err(e),
            Ok(_) => {
                if started.elapsed() >= Duration::from_secs(16) {
                    return Err("No se encontraron formatos reproducibles.".into());
                }
            }
        }
    }

    // Try default yt-dlp client pipeline first (works with modern JS runtime challenge solver for VOD, Live & Music)
    match run_ytdlp_cli_once(ytdlp, url, cookie_str.as_deref(), None) {
        Ok(v) if has_playable_formats(&v, audio_only) => return Ok(v),
        Err(e) => {
            if started.elapsed() >= Duration::from_secs(16) {
                return Err(e);
            }
        }
        Ok(_) => {
            if started.elapsed() >= Duration::from_secs(16) {
                return Err("No se encontraron formatos reproducibles.".into());
            }
        }
    }

    let clients_arg = if audio_only {
        "youtube:player_client=tv,web_safari;player_skip=initial_data"
    } else {
        "youtube:player_client=web_safari,tv;player_skip=initial_data"
    };
    run_ytdlp_cli_once(ytdlp, url, cookie_str.as_deref(), Some(clients_arg))
}

pub(crate) fn has_playable_formats(info: &Value, audio_only: bool) -> bool {
    if !audio_only {
        let is_live = info.get("is_live").and_then(|v| v.as_bool()).unwrap_or(false);
        if is_live
            && info
                .get("manifest_url")
                .and_then(|v| v.as_str())
                .map(|s| !s.is_empty())
                .unwrap_or(false)
        {
            return true;
        }
    }
    let Some(fmts) = info.get("formats").and_then(|v| v.as_array()) else {
        return false;
    };
    if audio_only {
        return fmts.iter().any(|f| {
            let vc = f.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none");
            let ac = f.get("acodec").and_then(|v| v.as_str()).unwrap_or("none");
            let fid = f.get("format_id").and_then(|v| v.as_str()).unwrap_or("");
            let u = f.get("url").and_then(|v| v.as_str()).unwrap_or("");
            vc == "none"
                && (ac != "none" || fid.starts_with("234") || fid.starts_with("233"))
                && !u.is_empty()
        });
    }
    fmts.iter().any(|f| {
        let vc = f.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none");
        let h = f.get("height").and_then(|v| v.as_u64()).unwrap_or(0);
        let u = f.get("url").and_then(|v| v.as_str()).unwrap_or("");
        vc != "none" && h > 0 && !u.is_empty()
    })
}

pub(crate) fn original_audio_score(f: &Value) -> u64 {
    let fid = f
        .get("format_id")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let lang_pref = f
        .get("language_preference")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let note = f
        .get("format_note")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let is_track_default = f
        .pointer("/audio_track/is_default")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let url_low = f
        .get("url")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let mut score: u64 = 5_000_000;
    if url_low.contains("acont%3doriginal") || url_low.contains("acont=original") {
        score += 4_000_000;
    }
    if url_low.contains("acont%3ddubbed")
        || url_low.contains("acont=dubbed")
        || url_low.contains("acont%3ddescriptive")
        || url_low.contains("acont=descriptive")
    {
        score = score.saturating_sub(4_000_000);
    }
    if lang_pref > 0 {
        score += 1_000_000;
    } else if lang_pref < 0 {
        score = score.saturating_sub(500_000);
    }
    if note.contains("original") {
        score += 1_500_000;
    }
    if is_track_default || (note.contains("default") && !note.contains("dub")) {
        score += 400_000;
    }
    if note.contains("dub") || note.contains("doblad") {
        score = score.saturating_sub(1_000_000);
    }
    if fid.contains("-drc") {
        score = score.saturating_sub(10_000);
    }
    score
}

fn extract_headers_vec(obj: &Value) -> Vec<(String, String)> {
    let mut out = Vec::new();
    if let Some(map) = obj.as_object() {
        for (k, v) in map {
            if let Some(s) = v.as_str() {
                out.push((k.clone(), s.to_string()));
            }
        }
    }
    out
}

static YT_STREAM_CACHE: OnceLock<Mutex<HashMap<String, (Instant, YtResolvedMedia)>>> = OnceLock::new();
static YT_VISITOR_DATA: OnceLock<tokio::sync::RwLock<Option<(Instant, String)>>> = OnceLock::new();
static VISIONOS_GATED_UNTIL: OnceLock<Mutex<Option<Instant>>> = OnceLock::new();
static VISIONOS_BOT_STREAK: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

pub(crate) fn is_visionos_gated() -> bool {
    let slot = VISIONOS_GATED_UNTIL.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = slot.lock() {
        if let Some(until) = *guard {
            return Instant::now() < until;
        }
    }
    false
}

pub(crate) fn note_visionos_ok() {
    VISIONOS_BOT_STREAK.store(0, std::sync::atomic::Ordering::Relaxed);
}

pub(crate) fn note_visionos_login_required(reason: &str) {
    let r_low = reason.to_ascii_lowercase();
    let looks_like_bot_gate = r_low.contains("not a bot")
        || r_low.contains("no eres un bot")
        || r_low.contains("confirm you");
    let looks_like_login_gate = looks_like_bot_gate
        || r_low.contains("sign in")
        || r_low.contains("inicia ses");
    if !looks_like_login_gate {
        return;
    }
    let streak = VISIONOS_BOT_STREAK.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
    let threshold = if looks_like_bot_gate { 5 } else { 6 };
    if streak >= threshold {
        let slot = VISIONOS_GATED_UNTIL.get_or_init(|| Mutex::new(None));
        if let Ok(mut guard) = slot.lock() {
            *guard = Some(Instant::now() + Duration::from_secs(45));
        }
    }
}

fn yt_visitor_slot() -> &'static tokio::sync::RwLock<Option<(Instant, String)>> {
    YT_VISITOR_DATA.get_or_init(|| tokio::sync::RwLock::new(None))
}

pub(crate) async fn get_yt_visitor_data(force_refresh: bool) -> Option<String> {
    if !force_refresh {
        if let Ok(guard) = yt_visitor_slot().try_read() {
            if let Some((ts, ref tok)) = *guard {
                if ts.elapsed() < Duration::from_secs(1800) && !tok.is_empty() {
                    return Some(tok.clone());
                }
            }
        }
    }
    let text = shared_http()
        .get("https://www.youtube.com/sw.js_data")
        .timeout(Duration::from_secs(4))
        .header("User-Agent", "Mozilla/5.0")
        .send()
        .await
        .ok()?
        .text()
        .await
        .ok()?;
    let bytes = text.as_bytes();
    let mut found = None;
    for i in 0..bytes.len().saturating_sub(14) {
        if bytes[i] == b'C' && bytes[i + 1] == b'g' {
            let mut end = i + 2;
            while end < bytes.len()
                && (bytes[end].is_ascii_alphanumeric() || matches!(bytes[end], b'_' | b'-' | b'%'))
            {
                end += 1;
            }
            if end - i >= 12 {
                found = Some(text[i..end].to_string());
                break;
            }
        }
    }
    let tok = found?;
    let mut w = yt_visitor_slot().write().await;
    *w = Some((Instant::now(), tok.clone()));
    Some(tok)
}

async fn try_resolve_visionos_hls(
    vid: &str,
    target_max_h: u32,
    port: u16,
) -> Option<YtResolvedMedia> {
    if is_visionos_gated() {
        return None;
    }
    const VISIONOS_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";

    let mut visitor = get_yt_visitor_data(false).await?;
    let mut data_opt: Option<Value> = None;
    let mut last_login_reason: Option<String> = None;

    for attempt in 0..3 {
        let payload = json!({
            "videoId": vid,
            "context": {
                "client": {
                    "clientName": "VISIONOS",
                    "clientVersion": "1.02",
                    "deviceMake": "Apple",
                    "deviceModel": "RealityDevice17,1",
                    "userAgent": VISIONOS_UA,
                    "osName": "visionOS",
                    "osVersion": "26.5.23O471",
                    "hl": "en",
                    "visitorData": visitor,
                }
            },
            "contentCheckOk": true,
            "racyCheckOk": true,
        });
        let resp = shared_http()
            .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
            .timeout(Duration::from_secs(4))
            .header("Content-Type", "application/json")
            .header("User-Agent", VISIONOS_UA)
            .header("X-YouTube-Client-Name", "101")
            .header("X-YouTube-Client-Version", "1.02")
            .header("X-Goog-Visitor-Id", &visitor)
            .json(&payload)
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            continue;
        }
        let d: Value = resp.json().await.ok()?;
        let status = d
            .pointer("/playabilityStatus/status")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if status == "OK" {
            note_visionos_ok();
            data_opt = Some(d);
            break;
        }
        if status == "LOGIN_REQUIRED" {
            let reason = d
                .pointer("/playabilityStatus/reason")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            last_login_reason = Some(reason);
        }
        if attempt < 2 {
            if let Some(fresh_vd) = get_yt_visitor_data(true).await {
                visitor = fresh_vd;
                continue;
            }
        }
        break;
    }

    if data_opt.is_none() {
        if let Some(reason) = last_login_reason.as_deref() {
            note_visionos_login_required(reason);
        }
    }

    let d = data_opt?;
    let hls_manifest_url = d
        .pointer("/streamingData/hlsManifestUrl")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())?;
    let vd = d.get("videoDetails").unwrap_or(&Value::Null);
    let is_live_now = d
        .pointer("/microformat/playerMicroformatRenderer/liveBroadcastDetails/isLiveNow")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let is_live = vd.get("isLive").and_then(|v| v.as_bool()).unwrap_or(false) || is_live_now;
    let started_at_unix = d
        .pointer("/microformat/playerMicroformatRenderer/liveBroadcastDetails/startTimestamp")
        .and_then(|v| v.as_str())
        .and_then(parse_utc_timestamp_unix);
    let duration_sec = vd
        .get("lengthSeconds")
        .and_then(|v| {
            v.as_str()
                .and_then(|s| s.parse::<u32>().ok())
                .or_else(|| v.as_u64().map(|n| n as u32))
        })
        .unwrap_or(0);
    if !is_live && duration_sec == 0 {
        return None;
    }

    let title = vd
        .get("title")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("YouTube")
        .to_string();
    let author = vd
        .get("author")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("YouTube")
        .to_string();
    let channel_id = vd
        .get("channelId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let master_text = shared_http()
        .get(&hls_manifest_url)
        .header("User-Agent", VISIONOS_UA)
        .send()
        .await
        .ok()?
        .text()
        .await
        .ok()?;
    if !master_text.contains("#EXTM3U") {
        return None;
    }

    let mut best_audio_by_group: HashMap<String, (u64, String)> = HashMap::new();
    let mut best_audio_overall: Option<(u64, String)> = None;
    let mut best_video_by_key: HashMap<(u32, bool), (u64, String, u32, u64, String, String)> =
        HashMap::new();

    let mut pending_stream: Option<(u64, u32, u32, String, String)> = None;
    for raw_line in master_text.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(attrs) = line.strip_prefix("#EXT-X-MEDIA:") {
            let mtype = extract_attr_unquoted(attrs, "TYPE")
                .unwrap_or_default()
                .to_ascii_uppercase();
            if mtype == "AUDIO" {
                let uri = extract_attr(attrs, "URI").unwrap_or_default();
                let group = extract_attr(attrs, "GROUP-ID").unwrap_or_default();
                let name = extract_attr(attrs, "NAME").unwrap_or_default();
                let def = extract_attr_unquoted(attrs, "DEFAULT")
                    .unwrap_or_default()
                    .to_ascii_uppercase();
                if !uri.is_empty() {
                    let group_low = group.to_ascii_lowercase();
                    let name_low = name.to_ascii_lowercase();
                    let uri_low = uri.to_ascii_lowercase();
                    let mut rank: u64 = 5_000_000;
                    if group == "234" {
                        rank += 100_000;
                    } else if group == "233" {
                        rank += 50_000;
                    }
                    if uri_low.contains("acont%3doriginal") || uri_low.contains("acont=original") {
                        rank += 4_000_000;
                    }
                    if name_low.contains("original") {
                        rank += 2_000_000;
                    }
                    if def == "YES" {
                        rank += 300_000;
                    }
                    if uri_low.contains("acont%3ddubbed")
                        || uri_low.contains("acont=dubbed")
                        || uri_low.contains("acont%3ddescriptive")
                        || uri_low.contains("acont=descriptive")
                    {
                        rank = rank.saturating_sub(4_000_000);
                    }
                    if name_low.contains("dub") || name_low.contains("doblad") {
                        rank = rank.saturating_sub(1_000_000);
                    }
                    if group_low.contains("drc") || name_low.contains("drc") {
                        rank = rank.saturating_sub(10_000);
                    }
                    if best_audio_by_group
                        .get(&group)
                        .map(|(cur, _)| rank > *cur)
                        .unwrap_or(true)
                    {
                        best_audio_by_group.insert(group, (rank, uri.clone()));
                    }
                    if best_audio_overall
                        .as_ref()
                        .map(|(cur, _)| rank > *cur)
                        .unwrap_or(true)
                    {
                        best_audio_overall = Some((rank, uri));
                    }
                }
            }
            continue;
        }
        if let Some(attrs) = line.strip_prefix("#EXT-X-STREAM-INF:") {
            let bw = extract_attr_unquoted(attrs, "BANDWIDTH")
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(500_000);
            let res = extract_attr_unquoted(attrs, "RESOLUTION").unwrap_or_default();
            let h = res
                .split('x')
                .nth(1)
                .and_then(|s| s.parse::<u32>().ok())
                .unwrap_or(0);
            let fps = extract_attr_unquoted(attrs, "FRAME-RATE")
                .and_then(|s| s.parse::<f64>().ok())
                .map(|f| f.round() as u32)
                .unwrap_or(30);
            let codecs = extract_attr(attrs, "CODECS").unwrap_or_default();
            let vcodec = codecs.split(',').next().unwrap_or("").trim().to_string();
            let audio_group = extract_attr(attrs, "AUDIO").unwrap_or_default();
            pending_stream = Some((bw, h, fps, vcodec, audio_group));
            continue;
        }
        if line.starts_with('#') {
            continue;
        }
        if let Some((bw, h, fps, vcodec, audio_group)) = pending_stream.take() {
            if h == 0 || h > 1440 || vcodec.starts_with("av01") {
                continue;
            }
            let codec_score: u64 = if vcodec.starts_with("avc1") {
                1_000_000
            } else if vcodec.starts_with("vp9") || vcodec.starts_with("vp09") {
                250_000
            } else {
                500_000
            };
            let aud_bonus: u64 = if audio_group == "234" { 50_000 } else { 0 };
            let score = codec_score + (bw / 1000) + aud_bonus;
            let key = (h, fps >= 50);
            if best_video_by_key
                .get(&key)
                .map(|(cur, _, _, _, _, _)| score > *cur)
                .unwrap_or(true)
            {
                best_video_by_key.insert(
                    key,
                    (score, line.to_string(), fps, bw, vcodec, audio_group),
                );
            }
        }
    }

    if best_video_by_key.is_empty() {
        return None;
    }

    let mut list: Vec<(u32, u32, String, u64, String, String)> = best_video_by_key
        .into_iter()
        .map(|((h, _), (_, u, fps, bw, vc, ag))| (h, fps, u, bw, vc, ag))
        .collect();
    list.sort_by(|a, b| (b.0, b.1).cmp(&(a.0, a.1)));

    let mut variants = Vec::with_capacity(list.len());
    for (h, fps, v_url, bw, vcodec, audio_group) in list {
        let lbl = if fps >= 50 {
            format!("{h}p{fps}")
        } else {
            format!("{h}p")
        };
        let video_m3u8 = make_proxy_m3u8_url(port, &v_url, "https://www.youtube.com/");
        let audio_url_opt = best_audio_by_group
            .get(&audio_group)
            .or(best_audio_overall.as_ref())
            .map(|(_, u)| u.as_str());
        let proxy_url = if let Some(a_raw) = audio_url_opt {
            let audio_m3u8 = make_proxy_m3u8_url(port, a_raw, "https://www.youtube.com/");
            register_virtual_master(port, &video_m3u8, &audio_m3u8, h, fps, bw, &vcodec)
        } else {
            video_m3u8
        };
        variants.push(YtResolvedVariant {
            label: lbl,
            height: h,
            fps,
            has_audio: true,
            proxy_url,
            is_hls: true,
        });
    }

    let chosen = variants
        .iter()
        .find(|v| v.height <= target_max_h)
        .or_else(|| variants.first())?
        .clone();

    Some(YtResolvedMedia {
        video_id: vid.to_string(),
        title,
        author,
        channel_id,
        is_live,
        duration_sec: if is_live { 0 } else { duration_sec },
        started_at_unix,
        audio_proxy_url: None,
        hls_proxy_url: Some(chosen.proxy_url.clone()),
        selected_label: chosen.label,
        variants,
    })
}
static YT_INFLIGHT: OnceLock<tokio::sync::Mutex<HashMap<String, Arc<Notify>>>> = OnceLock::new();

fn yt_stream_cache() -> &'static Mutex<HashMap<String, (Instant, YtResolvedMedia)>> {
    YT_STREAM_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn yt_inflight() -> &'static tokio::sync::Mutex<HashMap<String, Arc<Notify>>> {
    YT_INFLIGHT.get_or_init(|| tokio::sync::Mutex::new(HashMap::new()))
}

fn get_cached_yt_media(key: &str) -> Option<YtResolvedMedia> {
    let mut guard = yt_stream_cache().lock().ok()?;
    let now = Instant::now();
    guard.retain(|_, (ts, m)| {
        let ttl = if m.is_live { 45 } else { 900 };
        now.duration_since(*ts) < Duration::from_secs(ttl)
    });
    guard.get(key).map(|(_, media)| media.clone())
}

fn put_cached_yt_media(key: String, media: &YtResolvedMedia) {
    if let Ok(mut guard) = yt_stream_cache().lock() {
        if guard.len() >= 18 {
            if let Some(oldest) = guard.iter().min_by_key(|(_, (ts, _))| *ts).map(|(k, _)| k.clone()) {
                guard.remove(&oldest);
            }
        }
        guard.insert(key, (Instant::now(), media.clone()));
    }
}

struct InflightCleanup {
    key: String,
    notify: Arc<Notify>,
}

impl Drop for InflightCleanup {
    fn drop(&mut self) {
        if let Ok(mut map) = yt_inflight().try_lock() {
            map.remove(&self.key);
        }
        self.notify.notify_waiters();
    }
}

#[tauri::command]
pub async fn yt_prefetch_stream(video_id: String, quality: Option<String>) -> Result<bool, String> {
    let vid = video_id.trim().to_string();
    if vid.is_empty() {
        return Ok(false);
    }
    let qual = quality.clone().unwrap_or_else(|| "best".to_string());
    let key = format!("{vid}|{}", qual.trim());
    if get_cached_yt_media(&key).is_some() {
        return Ok(true);
    }
    {
        let inflight = yt_inflight().lock().await;
        if inflight.contains_key(&key) {
            return Ok(true);
        }
    }
    let _ = yt_resolve_stream(vid, Some(qual)).await;
    Ok(true)
}

#[tauri::command]
pub async fn yt_resolve_stream(
    video_id: String,
    quality: Option<String>,
) -> Result<YtResolvedMedia, String> {
    let vid = video_id.trim().to_string();
    if vid.is_empty() {
        return Err("video_id inválido.".into());
    }
    let qual_pref = quality.unwrap_or_else(|| "best".to_string());
    let cache_key = format!("{vid}|{}", qual_pref.trim());

    if let Some(cached) = get_cached_yt_media(&cache_key) {
        return Ok(cached);
    }

    let mut waited_once = false;
    let notify_guard = loop {
        let existing = {
            let mut inflight = yt_inflight().lock().await;
            if let Some(n) = inflight.get(&cache_key) {
                Some(n.clone())
            } else {
                let n = Arc::new(Notify::new());
                inflight.insert(cache_key.clone(), n.clone());
                break InflightCleanup {
                    key: cache_key.clone(),
                    notify: n,
                };
            }
        };
        if let Some(n) = existing {
            n.notified().await;
            if let Some(cached) = get_cached_yt_media(&cache_key) {
                return Ok(cached);
            }
            if waited_once {
                return yt_resolve_stream_uncached(vid, qual_pref, None).await;
            }
            waited_once = true;
        }
    };

    let res = yt_resolve_stream_uncached(vid, qual_pref, Some(&cache_key)).await;
    {
        let mut inflight = yt_inflight().lock().await;
        inflight.remove(&notify_guard.key);
    }
    notify_guard.notify.notify_waiters();
    std::mem::forget(notify_guard);
    res
}

async fn yt_resolve_stream_uncached(
    vid: String,
    qual_pref: String,
    cache_key: Option<&str>,
) -> Result<YtResolvedMedia, String> {
    let port = ensure_proxy_started().await?;
    let target_max_h: u32 = match qual_pref.trim() {
        "1080" => 1080,
        "720" => 720,
        "480" => 480,
        "360" => 360,
        _ => 1080,
    };

    if let Some(fast) = try_resolve_visionos_hls(&vid, target_max_h, port).await {
        if let Some(ck) = cache_key {
            put_cached_yt_media(ck.to_string(), &fast);
        }
        return Ok(fast);
    }

    let ytdlp = find_ytdlp_exe().ok_or_else(|| "No se encontró yt-dlp.exe.".to_string())?;
    let url = format!("https://www.youtube.com/watch?v={vid}");

    let info: Value = tokio::task::spawn_blocking(move || {
        let is_auth = crate::youtube::auth::is_authenticated();
        if is_auth {
            match run_ytdlp_dump(&ytdlp, &url, true, false) {
                Ok(v_auth) if has_playable_formats(&v_auth, false) => return Ok(v_auth),
                Err(e) if is_visionos_gated() => return Err(e),
                _ if is_visionos_gated() => {
                    return Err("No hay formatos reproducibles disponibles para este video.".to_string());
                }
                _ => {}
            }
        }
        match run_ytdlp_dump(&ytdlp, &url, false, false) {
            Ok(v_guest) if has_playable_formats(&v_guest, false) => Ok(v_guest),
            Err(e) => Err(e),
            _ => Err("No hay formatos reproducibles disponibles para este video.".to_string()),
        }
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))??;

    let title = info
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("YouTube")
        .to_string();
    let author = info
        .get("uploader")
        .or_else(|| info.get("channel"))
        .and_then(|v| v.as_str())
        .unwrap_or("YouTube")
        .to_string();
    let channel_id = info
        .get("channel_id")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let is_live = info
        .get("is_live")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let started_at_unix = info
        .get("release_timestamp")
        .and_then(|v| v.as_u64())
        .or_else(|| {
            info.get("start_time")
                .and_then(|v| v.as_u64())
        });
    let duration_sec = info.get("duration").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
    let formats = info
        .get("formats")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    if is_live {
        let mut hls_vars: Vec<(u32, u64, bool, String)> = Vec::new();
        let mut best_live_audio: Option<(u64, String)> = None;
        for f in &formats {
            let proto = f.get("protocol").and_then(|v| v.as_str()).unwrap_or("");
            let f_url = f.get("url").and_then(|v| v.as_str()).unwrap_or("");
            if !(proto.contains("m3u8") || f_url.contains(".m3u8")) || f_url.is_empty() {
                continue;
            }
            let h = f.get("height").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
            let vcodec = f.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none");
            let acodec = f.get("acodec").and_then(|v| v.as_str()).unwrap_or("none");
            let tbr = f.get("tbr").and_then(|v| v.as_f64()).unwrap_or(0.0) as u64;
            if vcodec == "none" && h == 0 {
                let replace = best_live_audio
                    .as_ref()
                    .map(|(cur, _)| tbr > *cur)
                    .unwrap_or(true);
                if replace {
                    best_live_audio = Some((tbr, f_url.to_string()));
                }
            } else if h > 0 {
                let has_aud = acodec != "none";
                hls_vars.push((h, tbr, has_aud, f_url.to_string()));
            }
        }
        // Fallback: master manifest_url parsed via parse_hls_master
        if hls_vars.is_empty() {
            if let Some(m_url) = info.get("manifest_url").and_then(|v| v.as_str()) {
                if let Ok(resp) = shared_http().get(m_url).send().await {
                    if let Ok(txt) = resp.text().await {
                        for rv in parse_hls_master(&txt, m_url) {
                            if !rv.is_audio_only && rv.height > 0 {
                                hls_vars.push((rv.height, rv.bandwidth, true, rv.url));
                            }
                        }
                    }
                }
                if hls_vars.is_empty() {
                    let proxy_u = make_proxy_m3u8_url(port, m_url, "https://www.youtube.com/");
                    let out = YtResolvedMedia {
                        video_id: vid,
                        title,
                        author,
                        channel_id,
                        is_live: true,
                        duration_sec: 0,
                        started_at_unix,
                        audio_proxy_url: None,
                        hls_proxy_url: Some(proxy_u.clone()),
                        selected_label: "Auto".to_string(),
                        variants: vec![YtResolvedVariant {
                            label: "Auto".to_string(),
                            height: 720,
                            fps: 30,
                            has_audio: true,
                            proxy_url: proxy_u,
                            is_hls: true,
                        }],
                    };
                    if let Some(ck) = cache_key {
                        put_cached_yt_media(ck.to_string(), &out);
                    }
                    return Ok(out);
                }
            }
        }
        hls_vars.sort_by(|a, b| (b.0, b.2, b.1).cmp(&(a.0, a.2, a.1)));
        let live_audio_m3u8 = best_live_audio
            .as_ref()
            .map(|(_, u)| make_proxy_m3u8_url(port, u, "https://www.youtube.com/"));
        let mut seen_h = HashSet::new();
        let mut variants = Vec::new();
        for (h, tbr, has_aud, f_url) in hls_vars {
            if h > 1080 || !seen_h.insert(h) {
                continue;
            }
            let v_m3u8 = make_proxy_m3u8_url(port, &f_url, "https://www.youtube.com/");
            let (proxy_url, final_has_audio) = match (!has_aud, live_audio_m3u8.as_deref()) {
                (true, Some(a_m3u8)) => (
                    register_virtual_master(
                        port,
                        &v_m3u8,
                        a_m3u8,
                        h,
                        30,
                        tbr.saturating_mul(1000).max(500_000),
                        "",
                    ),
                    true,
                ),
                _ => (v_m3u8, has_aud),
            };
            variants.push(YtResolvedVariant {
                label: format!("{h}p"),
                height: h,
                fps: 30,
                has_audio: final_has_audio,
                proxy_url,
                is_hls: true,
            });
        }
        let chosen = variants
            .iter()
            .find(|v| v.height <= target_max_h)
            .or_else(|| variants.first())
            .ok_or_else(|| "No hay manifest HLS disponible para este directo.".to_string())?;
        let live_audio_proxy = if !chosen.has_audio {
            live_audio_m3u8
        } else {
            None
        };
        let out = YtResolvedMedia {
            video_id: vid,
            title,
            author,
            channel_id,
            is_live: true,
            duration_sec: 0,
            started_at_unix,
            audio_proxy_url: live_audio_proxy,
            hls_proxy_url: Some(chosen.proxy_url.clone()),
            selected_label: chosen.label.clone(),
            variants,
        };
        if let Some(ck) = cache_key {
            put_cached_yt_media(ck.to_string(), &out);
        }
        return Ok(out);
    }

    // VOD Priority 1: HLS m3u8_native (manifest.googlevideo.com — 0 403s, low RAM 10s rolling buffer, instant seek)
    let mut best_hls_audio: Option<(u64, String)> = None;
    let mut best_hls_by_key: HashMap<(u32, bool), (u64, String, bool, u32, u64, String)> = HashMap::new();
    for f in &formats {
        let proto = f.get("protocol").and_then(|v| v.as_str()).unwrap_or("");
        let f_url = f.get("url").and_then(|v| v.as_str()).unwrap_or("");
        if !(proto.contains("m3u8") || f_url.contains(".m3u8")) || f_url.is_empty() {
            continue;
        }
        let fid = f.get("format_id").and_then(|v| v.as_str()).unwrap_or("");
        let h = f.get("height").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        let vcodec = f.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none");
        let acodec = f.get("acodec").and_then(|v| v.as_str()).unwrap_or("none");
        let tbr = f.get("tbr").and_then(|v| v.as_f64()).unwrap_or(0.0) as u64;
        if vcodec == "none" && h == 0 {
            if acodec == "none" && !fid.starts_with("233") && !fid.starts_with("234") {
                continue;
            }
            let qual_score: u64 = if fid.starts_with("234") {
                100_000
            } else if fid.starts_with("233") {
                50_000
            } else {
                10_000
            };
            let lang_score = original_audio_score(f);
            let rank = lang_score + qual_score + tbr;
            if best_hls_audio.as_ref().map(|(c, _)| rank > *c).unwrap_or(true) {
                best_hls_audio = Some((rank, f_url.to_string()));
            }
            continue;
        }
        if h == 0 || h > 1440 || vcodec.starts_with("av01") {
            continue;
        }
        let codec_score: u64 = if vcodec.starts_with("avc1") {
            1_000_000
        } else if vcodec.starts_with("vp9") || vcodec.starts_with("vp09") {
            250_000
        } else {
            500_000
        };
        let fps = f.get("fps").and_then(|v| v.as_f64()).unwrap_or(30.0).round() as u32;
        let is_60 = fps >= 50;
        let has_aud = acodec != "none";
        let aud_score: u64 = if has_aud {
            original_audio_score(f)
        } else {
            7_000_000
        };
        let score = aud_score + codec_score + tbr;
        let key = (h, is_60);
        if best_hls_by_key.get(&key).map(|(c, _, _, _, _, _)| score > *c).unwrap_or(true) {
            best_hls_by_key.insert(key, (score, f_url.to_string(), has_aud, fps, tbr, vcodec.to_string()));
        }
    }

    // web_safari (authenticated) returns pre-merged HLS (video+audio muxed) without separate audio tracks
    let has_muxed_hls = best_hls_by_key.values().any(|(_, _, has_aud, _, _, _)| *has_aud);
    if !best_hls_by_key.is_empty() && (best_hls_audio.is_some() || has_muxed_hls) {
        let mut hls_list: Vec<(u32, u32, String, bool, u64, String)> = best_hls_by_key
            .into_iter()
            .map(|((h, _), (_, u, has_aud, fps, tbr, vc))| (h, fps, u, has_aud, tbr, vc))
            .filter(|(_, _, _, has_aud, _, _)| *has_aud || best_hls_audio.is_some())
            .collect();
        hls_list.sort_by(|a, b| (b.0, b.1).cmp(&(a.0, a.1)));
        let audio_m3u8 = best_hls_audio
            .as_ref()
            .map(|(_, u)| make_proxy_m3u8_url(port, u, "https://www.youtube.com/"));
        let mut variants = Vec::new();
        for (h, fps, u, has_aud, tbr, vc) in hls_list {
            let lbl = if fps >= 50 { format!("{h}p{fps}") } else { format!("{h}p") };
            let video_m3u8 = make_proxy_m3u8_url(port, &u, "https://www.youtube.com/");
            let proxy_url = match (has_aud, audio_m3u8.as_deref()) {
                (false, Some(a_m3u8)) => register_virtual_master(
                    port,
                    &video_m3u8,
                    a_m3u8,
                    h,
                    fps,
                    tbr.saturating_mul(1000).max(500_000),
                    &vc,
                ),
                _ => video_m3u8,
            };
            variants.push(YtResolvedVariant {
                label: lbl,
                height: h,
                fps,
                has_audio: true,
                proxy_url,
                is_hls: true,
            });
        }
        let chosen = variants
            .iter()
            .find(|v| v.height <= target_max_h)
            .or_else(|| variants.first())
            .unwrap()
            .clone();
        let out = YtResolvedMedia {
            video_id: vid,
            title,
            author,
            channel_id,
            is_live: false,
            duration_sec,
            started_at_unix: None,
            audio_proxy_url: None,
            hls_proxy_url: Some(chosen.proxy_url.clone()),
            selected_label: chosen.label,
            variants,
        };
        if let Some(ck) = cache_key {
            put_cached_yt_media(ck.to_string(), &out);
        }
        return Ok(out);
    }

    // VOD Fallback: HTTP video/audio streams when HLS is unavailable
    let mut best_audio: Option<(u64, String, Vec<(String, String)>)> = None;
    for f in &formats {
        let vcodec = f.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none");
        let acodec = f.get("acodec").and_then(|v| v.as_str()).unwrap_or("none");
        let proto = f.get("protocol").and_then(|v| v.as_str()).unwrap_or("");
        let ext = f.get("ext").and_then(|v| v.as_str()).unwrap_or("");
        let f_url = f.get("url").and_then(|v| v.as_str()).unwrap_or("");
        if vcodec != "none" || acodec == "none" || !proto.starts_with("http") || f_url.is_empty() {
            continue;
        }
        let score_codec: u64 = if ext == "m4a" || acodec.starts_with("mp4a") {
            10_000
        } else {
            1_000
        };
        let abr = f
            .get("abr")
            .or_else(|| f.get("tbr"))
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0) as u64;
        let lang_score = original_audio_score(f);
        let rank = lang_score + score_codec + abr;
        let replace = best_audio
            .as_ref()
            .map(|(cur, _, _)| rank > *cur)
            .unwrap_or(true);
        if replace {
            let hdrs = extract_headers_vec(f.get("http_headers").unwrap_or(&Value::Null));
            best_audio = Some((rank, f_url.to_string(), hdrs));
        }
    }

    let audio_proxy_url = best_audio.map(|(_, u, hdrs)| register_media_url(port, &u, hdrs));

    // Collect browser-compatible video tracks (prefer H.264/avc1 mp4, fallback vp9 webm)
    let mut best_by_key: HashMap<(u32, bool), (u64, String, Vec<(String, String)>, bool, u32)> =
        HashMap::new();
    for f in &formats {
        let vcodec = f.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none");
        let acodec = f.get("acodec").and_then(|v| v.as_str()).unwrap_or("none");
        let proto = f.get("protocol").and_then(|v| v.as_str()).unwrap_or("");
        let ext = f.get("ext").and_then(|v| v.as_str()).unwrap_or("");
        let f_url = f.get("url").and_then(|v| v.as_str()).unwrap_or("");
        let h = f.get("height").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        if vcodec == "none" || !proto.starts_with("http") || f_url.is_empty() || h == 0 || h > 1440 {
            continue;
        }
        let codec_score: u64 = if vcodec.starts_with("avc1") && ext == "mp4" {
            1_000_000
        } else if ext == "mp4" && !vcodec.starts_with("av01") {
            500_000
        } else if vcodec.starts_with("vp9") || vcodec.starts_with("vp09") {
            250_000
        } else {
            continue;
        };
        let fps = f.get("fps").and_then(|v| v.as_f64()).unwrap_or(30.0).round() as u32;
        let is_60 = fps >= 50;
        let tbr = f.get("tbr").and_then(|v| v.as_f64()).unwrap_or(0.0) as u64;
        let has_audio = acodec != "none";
        let score = codec_score + tbr;
        let key = (h, is_60);
        let replace = best_by_key
            .get(&key)
            .map(|(cur, _, _, _, _)| score > *cur)
            .unwrap_or(true);
        if replace {
            let hdrs = extract_headers_vec(f.get("http_headers").unwrap_or(&Value::Null));
            best_by_key.insert(key, (score, f_url.to_string(), hdrs, has_audio, fps));
        }
    }

    let mut raw_list: Vec<(u32, u32, String, Vec<(String, String)>, bool)> = best_by_key
        .into_iter()
        .map(|((h, _), (_, u, hdrs, has_aud, fps))| (h, fps, u, hdrs, has_aud))
        .collect();
    raw_list.sort_by(|a, b| (b.0, b.1).cmp(&(a.0, a.1)));

    let mut variants = Vec::new();
    for (h, fps, u, hdrs, has_aud) in raw_list {
        let lbl = if fps >= 50 {
            format!("{h}p{fps}")
        } else {
            format!("{h}p")
        };
        let proxy_url = register_media_url(port, &u, hdrs);
        variants.push(YtResolvedVariant {
            label: lbl,
            height: h,
            fps,
            has_audio: has_aud,
            proxy_url,
            is_hls: false,
        });
    }

    if variants.is_empty() {
        return Err("No se encontraron formatos compatibles para reproducir este video.".into());
    }

    let chosen = variants
        .iter()
        .find(|v| v.height <= target_max_h)
        .or_else(|| variants.first())
        .unwrap()
        .clone();

    let out = YtResolvedMedia {
        video_id: vid,
        title,
        author,
        channel_id,
        is_live: false,
        duration_sec,
        started_at_unix: None,
        audio_proxy_url,
        hls_proxy_url: None,
        selected_label: chosen.label,
        variants,
    };
    if let Some(ck) = cache_key {
        put_cached_yt_media(ck.to_string(), &out);
    }
    Ok(out)
}

fn xml_tag_value(block: &str, tag: &str) -> String {
    let open = format!("<{tag}");
    let close = format!("</{tag}>");
    let Some(pos) = block.find(&open) else {
        return String::new();
    };
    let rest = &block[pos..];
    let Some(gt) = rest.find('>') else {
        return String::new();
    };
    let after = &rest[gt + 1..];
    let Some(end) = after.find(&close) else {
        return String::new();
    };
    after[..end]
        .trim()
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
}

async fn fetch_channel_latest_rss(cid: String) -> Option<YtVideoItem> {
    if !cid.starts_with("UC") {
        return None;
    }
    let url = format!("https://www.youtube.com/feeds/videos.xml?channel_id={cid}");
    let resp = shared_http().get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let xml = resp.text().await.ok()?;
    let mut pos = 0usize;
    let mut best: Option<YtVideoItem> = None;
    while let Some(rel_start) = xml[pos..].find("<entry>") {
        let start = pos + rel_start;
        let Some(rel_end) = xml[start..].find("</entry>") else {
            break;
        };
        let entry = &xml[start..start + rel_end + "</entry>".len()];
        pos = start + rel_end + "</entry>".len();

        let vid = xml_tag_value(entry, "yt:videoId");
        let title = xml_tag_value(entry, "title");
        if vid.is_empty() || title.is_empty() {
            continue;
        }
        if entry.contains("/shorts/") || is_short_video(0, "", &title, false) {
            continue;
        }
        let author = xml_tag_value(entry, "name");
        let pub_raw = xml_tag_value(entry, "published");
        let pub_short = pub_raw.get(..10).unwrap_or(&pub_raw).to_string();
        let pub_unix = parse_utc_timestamp_unix(&pub_raw).unwrap_or(0);
        let candidate = YtVideoItem {
            id: vid.clone(),
            title,
            author: if author.is_empty() { "YouTube".into() } else { author },
            channel_id: cid.clone(),
            duration: String::new(),
            duration_sec: 0,
            views_text: "Subida reciente".to_string(),
            published_text: pub_short,
            thumb_url: format!("https://i.ytimg.com/vi/{vid}/mqdefault.jpg"),
            avatar_url: String::new(),
            is_live: false,
            watched_pct: 0,
            published_unix: pub_unix,
        };
        match &best {
            None => best = Some(candidate),
            Some(cur) => {
                if candidate.published_unix > cur.published_unix {
                    best = Some(candidate);
                }
            }
        }
    }
    best
}

#[tauri::command]
pub async fn yt_check_favorites_uploads(channel_ids: Vec<String>) -> Result<Vec<YtVideoItem>, String> {
    let mut clean_ids: Vec<String> = Vec::new();
    let mut seen = HashSet::new();
    for raw in channel_ids {
        let c = raw.trim().to_string();
        if c.starts_with("UC") && seen.insert(c.clone()) {
            clean_ids.push(c);
        }
    }
    let mut out = Vec::new();
    for chunk in clean_ids.chunks(6) {
        let mut futs = Vec::new();
        for c in chunk {
            futs.push(fetch_channel_latest_rss(c.clone()));
        }
        for res in futures_util::future::join_all(futs).await.into_iter().flatten() {
            out.push(res);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_short_filter_and_duration() {
        assert_eq!(parse_duration_text("12:34"), 754);
        assert_eq!(parse_duration_text("1:02:03"), 3723);
        assert!(is_short_video(45, "", "Mi video", false));
        assert!(is_short_video(180, "https://www.youtube.com/shorts/abc", "Hola", false));
        assert!(is_short_video(180, "", "Clip #shorts", false));
        assert!(!is_short_video(45, "", "Directo rápido", true));
        assert!(!is_short_video(600, "", "Tutorial Rust", false));
        assert!(parse_utc_timestamp_unix("2026-12-09 20:57:54").is_some());
        assert!(parse_utc_timestamp_unix("2026-12-09T20:57:54Z").is_some());
    }

    #[tokio::test]
    async fn test_youtube_live_stream_resolve() {
        // Find an active live stream via YouTube search with live filter or general live query
        let srch = yt_search("lofi hip hop radio live 24/7".into())
            .await
            .expect("yt_search live");
        let live_item = srch
            .videos
            .iter()
            .find(|v| v.is_live)
            .expect("expected at least one active YouTube live stream in search");
        let resolved = yt_resolve_stream(live_item.id.clone(), Some("720".into()))
            .await
            .expect("yt_resolve_stream live");
        assert!(resolved.is_live, "resolved stream must have is_live=true");
        assert!(!resolved.variants.is_empty(), "expected live variants");
        let hls_url = resolved.hls_proxy_url.as_ref().expect("expected live hls_proxy_url");
        let master_txt = shared_http()
            .get(hls_url)
            .send()
            .await
            .expect("fetch live master")
            .text()
            .await
            .expect("live master text");
        assert!(master_txt.contains("#EXTM3U"));
        let sub_url = master_txt
            .lines()
            .find(|l| !l.is_empty() && !l.starts_with('#'))
            .expect("live sub-playlist url");
        let sub_txt = shared_http()
            .get(sub_url)
            .send()
            .await
            .expect("fetch live sub-playlist")
            .text()
            .await
            .expect("live sub-playlist text");
        assert!(sub_txt.contains("#EXTINF:"));
        let last_seg = sub_txt
            .lines()
            .rev()
            .find(|l| !l.is_empty() && !l.starts_with('#'))
            .expect("live last segment");
        let seg_bytes = shared_http()
            .get(last_seg)
            .send()
            .await
            .expect("fetch live segment")
            .bytes()
            .await
            .expect("live segment bytes");
        assert!(seg_bytes.len() > 10_000, "expected real >10KB live segment, got {}", seg_bytes.len());
        println!(
            "[TEST YT LIVE] id={} title='{}' variants={} started_at={:?} seg_bytes={}",
            resolved.video_id,
            resolved.title,
            resolved.variants.len(),
            resolved.started_at_unix,
            seg_bytes.len()
        );
    }

    #[test]
    #[ignore]
    fn debug_probe_formats() {
        let ytdlp = find_ytdlp_exe().unwrap();
        for vid in ["aqz-KE-bpKQ", "OpoherKhQzY"] {
            let url = format!("https://www.youtube.com/watch?v={vid}");
            let t0 = Instant::now();
            let res = run_ytdlp_dump(&ytdlp, &url, crate::youtube::auth::is_authenticated(), false);
            println!("[PROBE] {vid} auth={} took={}ms", crate::youtube::auth::is_authenticated(), t0.elapsed().as_millis());
            match res {
                Ok(v) => {
                    let fmts = v.get("formats").and_then(|f| f.as_array()).cloned().unwrap_or_default();
                    let mut summary: HashMap<String, usize> = HashMap::new();
                    for f in &fmts {
                        let proto = f.get("protocol").and_then(|x| x.as_str()).unwrap_or("?");
                        let vc = f.get("vcodec").and_then(|x| x.as_str()).unwrap_or("none");
                        let has_url = f.get("url").and_then(|x| x.as_str()).map(|s| !s.is_empty()).unwrap_or(false);
                        let key = format!("{proto}|{}|url={has_url}", if vc == "none" { "audio" } else { "video" });
                        *summary.entry(key).or_default() += 1;
                    }
                    println!("[PROBE] {vid} formats={} summary={:?}", fmts.len(), summary);
                }
                Err(e) => println!("[PROBE] {vid} ERR {e}"),
            }
        }
    }

    #[tokio::test]
    async fn test_youtube_home_search_and_vod_resolve() {
        let home = yt_get_home_feed(None, None, Some(24)).await.expect("yt_get_home_feed");
        assert!(!home.items.is_empty(), "expected non-empty YouTube home feed");
        assert!(home.items.iter().all(|v| v.is_live || v.duration_sec == 0 || v.duration_sec > 60));

        let ch = yt_get_channel_page("@DoggieDasher".into()).await.expect("yt_get_channel_page");
        assert!(!ch.videos.is_empty(), "expected Doggie videos");
        assert!(!ch.videos[0].thumb_url.is_empty(), "expected Doggie thumbnail URL");
        assert!(!ch.videos[0].published_text.is_empty(), "expected Doggie video date/published_text");

        let fav_rss = yt_check_favorites_uploads(vec![ch.id.clone()]).await.expect("yt_check_favorites_uploads");
        assert!(!fav_rss.is_empty(), "expected RSS latest video for favorite YT channel");

        let srch = yt_search("lofi hip hop".into()).await.expect("yt_search");
        assert!(!srch.videos.is_empty(), "expected YouTube search videos");

        let vod = yt_resolve_stream("aqz-KE-bpKQ".into(), Some("720".into()))
            .await
            .expect("yt_resolve_stream VOD");
        assert!(!vod.is_live);
        assert!(!vod.variants.is_empty(), "expected playable video variants");
        let t_vod = Instant::now();
        let origins = yt_resolve_stream("OpoherKhQzY".into(), Some("1080".into()))
            .await
            .expect("yt_resolve_stream OpoherKhQzY");
        let resolve_ms = t_vod.elapsed().as_millis();
        let max_ms: u128 = if is_visionos_gated() { 4500 } else { 3000 };
        assert!(
            resolve_ms < max_ms,
            "expected fast HLS resolve <{max_ms}ms (visionos_gated={}), got {resolve_ms}ms",
            is_visionos_gated()
        );
        assert!(!origins.variants.is_empty(), "expected playable OpoherKhQzY variants");
        let master_url = origins.hls_proxy_url.as_ref().expect("expected HLS url");
        let master_m3u8 = shared_http().get(master_url).send().await.expect("get ytmaster").text().await.expect("ytmaster text");
        assert!(master_m3u8.contains("#EXTM3U"));
        if !master_m3u8.contains("#EXT-X-MEDIA:TYPE=AUDIO") {
            // Muxed HLS (authenticated web_safari): media playlist with video+audio in each TS segment
            let seg = master_m3u8.lines().find(|l| !l.is_empty() && !l.starts_with('#')).expect("muxed seg line");
            assert!(seg.contains("/seg?"), "muxed seg must route via /seg, got {seg}");
            let seg_bytes = shared_http().get(seg).send().await.expect("get muxed seg").bytes().await.expect("muxed seg bytes");
            assert!(seg_bytes.len() > 20_000, "expected real >20KB muxed segment, got {}", seg_bytes.len());
            assert_eq!(seg_bytes.first(), Some(&0x47), "expected MPEG-TS sync byte 0x47 for muxed seg");
            let meta = yt_get_watch_meta("6PQhtWsCIfo".into()).await.expect("yt_get_watch_meta");
            assert!(!meta.description.is_empty(), "expected non-empty description");
            println!("VERIFIED YT (muxed HLS) resolve_ms={} variants={} seg_bytes={} vod_variants={}", resolve_ms, origins.variants.len(), seg_bytes.len(), vod.variants.len());
            return;
        }
        assert!(master_m3u8.contains("#EXT-X-MEDIA:TYPE=AUDIO"));
        assert!(master_m3u8.contains("#EXT-X-STREAM-INF"));
        let aud_line = master_m3u8.lines().find(|l| l.starts_with("#EXT-X-MEDIA:TYPE=AUDIO")).expect("audio media line");
        let u_marker = "URI=\"";
        let u_start = aud_line.find(u_marker).expect("URI attr") + u_marker.len();
        let hls_a_url = &aud_line[u_start..u_start + aud_line[u_start..].find('"').expect("closing quote")];
        assert!(!hls_a_url.contains("dubbed-auto"), "expected original audio track, got {hls_a_url}");
        let hls_v_url = master_m3u8.lines().find(|l| !l.is_empty() && !l.starts_with('#')).expect("video playlist line");
        let v_m3u8 = shared_http().get(hls_v_url).send().await.expect("get v m3u8").text().await.expect("v m3u8 text");
        assert!(v_m3u8.contains("#EXTM3U"));
        let v_seg = v_m3u8.lines().find(|l| !l.is_empty() && !l.starts_with('#')).expect("video seg line");
        assert!(v_seg.contains("/seg?") && !v_seg.contains("/m3u8?"), "video seg must route via /seg, got {v_seg}");
        let v_seg_bytes = shared_http().get(v_seg).send().await.expect("get v seg").bytes().await.expect("v seg bytes");
        assert!(v_seg_bytes.len() > 20_000, "expected real >20KB HLS video segment, got {}", v_seg_bytes.len());
        assert_eq!(v_seg_bytes.first(), Some(&0x47), "expected MPEG-TS sync byte 0x47 for video seg");
        let a_m3u8 = shared_http().get(hls_a_url).send().await.expect("get a m3u8").text().await.expect("a m3u8 text");
        assert!(a_m3u8.contains("#EXTM3U"));
        let a_seg = a_m3u8.lines().find(|l| !l.is_empty() && !l.starts_with('#')).expect("audio seg line");
        assert!(a_seg.contains("/seg?") && !a_seg.contains("/m3u8?"), "audio seg must route via /seg, got {a_seg}");
        let a_seg_bytes = shared_http().get(a_seg).send().await.expect("get a seg").bytes().await.expect("a seg bytes");
        assert!(a_seg_bytes.len() > 10_000, "expected real >10KB HLS audio segment, got {}", a_seg_bytes.len());
        assert!(
            a_seg_bytes.starts_with(b"ID3")
                || a_seg_bytes.first() == Some(&0x47)
                || a_seg_bytes.first() == Some(&0xFF),
            "expected valid HLS audio segment header (ID3/TS/ADTS), got {:?}",
            &a_seg_bytes[..a_seg_bytes.len().min(8)]
        );
        let meta = yt_get_watch_meta("6PQhtWsCIfo".into()).await.expect("yt_get_watch_meta");
        assert!(!meta.description.is_empty(), "expected non-empty description");
        assert!(!meta.comments.is_empty(), "expected non-empty comments from continuation");
        println!("VERIFIED YT resolve_ms={} home={} doggie_vids={} doggie_pub={} rss_id={} vod_variants={} desc_len={} comments={}", resolve_ms, home.items.len(), ch.videos.len(), ch.videos[0].published_text, fav_rss[0].id, vod.variants.len(), meta.description.len(), meta.comments.len());
    }
}
