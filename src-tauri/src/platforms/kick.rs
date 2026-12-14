use crate::media::hls_proxy::{
    ensure_proxy_started, make_proxy_m3u8_url, parse_hls_master, parse_utc_timestamp_unix,
    pick_variant, shared_http, DEFAULT_UA, KickCategoryItem, LiveChannelItem, ResolvedLiveStream,
    SearchResponse, StreamVariant,
};
use futures_util::future::join_all;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KickCategoryStreamsResponse {
    pub slug: String,
    pub name: String,
    pub category: Option<KickCategoryItem>,
    pub streams: Vec<LiveChannelItem>,
}

static KICK_TOP_CATS_CACHE: OnceLock<Mutex<Option<(Instant, Vec<KickCategoryItem>)>>> =
    OnceLock::new();

fn top_cats_cache() -> &'static Mutex<Option<(Instant, Vec<KickCategoryItem>)>> {
    KICK_TOP_CATS_CACHE.get_or_init(|| Mutex::new(None))
}

fn pick_str(obj: &Value, ptrs: &[&str]) -> String {
    for p in ptrs {
        if let Some(s) = obj.pointer(p).and_then(|v| v.as_str()) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
    }
    String::new()
}

pub(crate) async fn fetch_kick_json(url: &str) -> Result<Value, String> {
    let url_owned = url.to_string();
    let out = tokio::task::spawn_blocking(move || {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mut cmd = std::process::Command::new("curl.exe");
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.args([
            "-sS",
            "--compressed",
            "--max-time",
            "12",
            "-w",
            "\n%{http_code}",
            "-H",
            "Accept: application/json, text/plain, */*",
            "-H",
            "Accept-Language: es-ES,es;q=0.9,en;q=0.8",
            "-H",
            "Referer: https://kick.com/",
            "-H",
            "Origin: https://kick.com",
            "-H",
            &format!("User-Agent: {DEFAULT_UA}"),
            &url_owned,
        ]);
        cmd.output()
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
    .map_err(|e| format!("Error ejecutando consulta de Kick: {e}"))?;

    let raw = String::from_utf8_lossy(&out.stdout);
    let (body, code_str) = raw.rsplit_once('\n').unwrap_or((raw.as_ref(), "0"));
    let code: u16 = code_str.trim().parse().unwrap_or(0);

    if code == 404 {
        return Err("Canal no encontrado en Kick.".into());
    }
    if code < 200 || code >= 300 {
        let err_tail = String::from_utf8_lossy(&out.stderr);
        return Err(format!("Kick HTTP {code} {}", err_tail.trim()));
    }
    serde_json::from_str::<Value>(body)
        .map_err(|e| format!("JSON inválido en Kick: {e}"))
}

pub(crate) async fn post_kick_json(url: &str, json_body: Value) -> Result<Value, String> {
    let url_owned = url.to_string();
    let payload = json_body.to_string();
    let out = tokio::task::spawn_blocking(move || {
        use std::io::Write;
        use std::os::windows::process::CommandExt;
        use std::process::Stdio;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mut cmd = std::process::Command::new("curl.exe");
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.args([
            "-sS",
            "--compressed",
            "--max-time",
            "10",
            "-X",
            "POST",
            "-w",
            "\n%{http_code}",
            "-H",
            "Content-Type: application/json",
            "-H",
            "Accept: application/json, text/plain, */*",
            "-H",
            "Origin: https://kick.com",
            "-H",
            "Referer: https://kick.com/",
            "-H",
            &format!("User-Agent: {DEFAULT_UA}"),
            "-d",
            "@-",
            &url_owned,
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

        let mut child = cmd.spawn()?;
        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(payload.as_bytes());
        }
        child.wait_with_output()
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
    .map_err(|e| format!("Error ejecutando POST Kick: {e}"))?;

    let raw = String::from_utf8_lossy(&out.stdout);
    let (body, code_str) = raw.rsplit_once('\n').unwrap_or((raw.as_ref(), "0"));
    let code: u16 = code_str.trim().parse().unwrap_or(0);
    if code < 200 || code >= 300 {
        return Err(format!("Kick POST HTTP {code}"));
    }
    serde_json::from_str::<Value>(body)
        .map_err(|e| format!("JSON POST inválido en Kick: {e}"))
}

fn featured_item_to_channel(entry: &Value) -> Option<LiveChannelItem> {
    let slug = pick_str(entry, &["/channel/slug", "/slug"]).to_lowercase();
    if slug.is_empty() {
        return None;
    }
    let author = {
        let u = pick_str(
            entry,
            &["/channel/user/username", "/channel/slug", "/slug"],
        );
        if u.is_empty() {
            slug.clone()
        } else {
            u
        }
    };
    let title = {
        let t = pick_str(entry, &["/session_title"]);
        if t.is_empty() {
            format!("{author} en directo")
        } else {
            t
        }
    };
    let viewers = entry
        .get("viewer_count")
        .or_else(|| entry.get("viewers"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let thumb_url = pick_str(
        entry,
        &["/thumbnail/src", "/thumbnail/url"],
    );
    let avatar_url = pick_str(
        entry,
        &[
            "/channel/user/profilepic",
            "/channel/user/profilePic",
            "/channel/user/profile_pic",
        ],
    );
    let game = {
        let c = pick_str(entry, &["/categories/0/name", "/category/name"]);
        if c.is_empty() {
            "Kick".to_string()
        } else {
            c
        }
    };
    let game_slug = pick_str(entry, &["/categories/0/slug", "/category/slug"]);
    let playback_url = {
        let p = pick_str(entry, &["/channel/playback_url", "/source"]);
        if p.is_empty() {
            None
        } else {
            Some(p)
        }
    };

    Some(LiveChannelItem {
        id: slug.clone(),
        platform: "kick".to_string(),
        login: slug.clone(),
        title,
        author,
        game,
        game_slug,
        viewers,
        is_live: entry
            .get("is_live")
            .and_then(|v| v.as_bool())
            .unwrap_or(true),
        thumb_url,
        avatar_url,
        channel_url: format!("https://kick.com/{slug}"),
        followers: entry
            .pointer("/channel/followers_count")
            .or_else(|| entry.get("followers_count"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0),
        bio: pick_str(entry, &["/channel/user/bio"]),
        chatroom_id: entry.pointer("/chatroom/id").and_then(|v| v.as_u64()),
        playback_url,
        started_at_unix: {
            let st = pick_str(entry, &["/start_time", "/created_at"]);
            parse_utc_timestamp_unix(&st)
        },
    })
}

fn channel_v2_to_item(ch: &Value) -> Option<LiveChannelItem> {
    let slug = pick_str(ch, &["/slug"]).to_lowercase();
    if slug.is_empty() {
        return None;
    }
    let author = {
        let u = pick_str(ch, &["/user/username"]);
        if u.is_empty() {
            slug.clone()
        } else {
            u
        }
    };
    let avatar_url = pick_str(
        ch,
        &["/user/profile_pic", "/user/profilePic", "/user/profilepic"],
    );
    let chatroom_id = ch.pointer("/chatroom/id").and_then(|v| v.as_u64());
    let followers = ch
        .get("followers_count")
        .or_else(|| ch.get("followersCount"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let bio = pick_str(ch, &["/user/bio"]);
    let playback_top = pick_str(ch, &["/playback_url"]);

    let ls = ch.get("livestream").filter(|v| v.is_object());
    if let Some(live) = ls {
        let is_live = live.get("is_live").and_then(|v| v.as_bool()).unwrap_or(true);
        let viewers = live
            .get("viewer_count")
            .or_else(|| live.get("viewers"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let title = {
            let t = pick_str(live, &["/session_title"]);
            if t.is_empty() {
                format!("{author} en directo")
            } else {
                t
            }
        };
        let thumb_url = pick_str(live, &["/thumbnail/url", "/thumbnail/src"]);
        let game = {
            let g = pick_str(live, &["/categories/0/name", "/category/name"]);
            if g.is_empty() {
                "Kick".to_string()
            } else {
                g
            }
        };
        let game_slug = pick_str(live, &["/categories/0/slug", "/category/slug"]);
        let pb = {
            let s = pick_str(live, &["/source"]);
            let pb_live = pick_str(live, &["/playback_url"]);
            [playback_top, s, pb_live]
                .into_iter()
                .find(|u| u.starts_with("https://") || u.starts_with("http://"))
        };

        return Some(LiveChannelItem {
            id: slug.clone(),
            platform: "kick".to_string(),
            login: slug.clone(),
            title,
            author,
            game,
            game_slug,
            viewers,
            is_live,
            thumb_url,
            avatar_url,
            channel_url: format!("https://kick.com/{slug}"),
            followers,
            bio,
            chatroom_id,
            playback_url: pb,
            started_at_unix: {
                let st = pick_str(live, &["/start_time", "/created_at"]);
                parse_utc_timestamp_unix(&st)
            },
        });
    }

    Some(LiveChannelItem {
        id: slug.clone(),
        platform: "kick".to_string(),
        login: slug.clone(),
        title: format!("{author} (Desconectado)"),
        author,
        game: "Offline".to_string(),
        game_slug: String::new(),
        viewers: 0,
        is_live: false,
        thumb_url: String::new(),
        avatar_url,
        channel_url: format!("https://kick.com/{slug}"),
        followers,
        bio,
        chatroom_id,
        playback_url: if playback_top.is_empty() {
            None
        } else {
            Some(playback_top)
        },
        started_at_unix: None,
    })
}

async fn fetch_single_channel(slug: &str) -> Result<LiveChannelItem, String> {
    let clean = slug.trim().trim_start_matches('@').to_lowercase();
    let url = format!("https://kick.com/api/v2/channels/{clean}");
    let json = fetch_kick_json(&url).await?;
    channel_v2_to_item(&json).ok_or_else(|| "Canal Kick sin datos".into())
}

#[tauri::command]
pub async fn kick_get_streams(
    language: String,
    limit: Option<usize>,
) -> Result<Vec<LiveChannelItem>, String> {
    let target = limit.unwrap_or(48).clamp(1, 72);
    let urls: Vec<String> = if language.trim().eq_ignore_ascii_case("ES") {
        vec![
            "https://kick.com/stream/livestreams/es?page=1&limit=48&sort=desc&strict=true".into(),
            "https://kick.com/stream/livestreams/es?page=2&limit=48&sort=desc&strict=true".into(),
            "https://kick.com/stream/featured-livestreams/es?page=1".into(),
        ]
    } else {
        vec![
            "https://kick.com/stream/livestreams/es?page=1&limit=48&sort=desc".into(),
            "https://kick.com/stream/livestreams/es?page=2&limit=48&sort=desc".into(),
            "https://kick.com/stream/livestreams/en?page=1&limit=48&sort=desc&strict=true".into(),
        ]
    };

    let responses = join_all(urls.iter().map(|u| fetch_kick_json(u))).await;
    let mut seen: HashSet<String> = HashSet::new();
    let mut out: Vec<LiveChannelItem> = Vec::new();
    let mut last_err = None;

    for res in responses {
        match res {
            Ok(data) => {
                if let Some(arr) = data.get("data").and_then(|v| v.as_array()) {
                    for entry in arr {
                        if let Some(item) = featured_item_to_channel(entry) {
                            if seen.insert(item.login.clone()) {
                                out.push(item);
                            }
                        }
                    }
                }
            }
            Err(e) => last_err = Some(e),
        }
    }

    if out.is_empty() {
        if let Some(err) = last_err {
            return Err(err);
        }
    }

    out.sort_by(|a, b| b.viewers.cmp(&a.viewers));
    out.truncate(target);
    Ok(out)
}

#[tauri::command]
pub async fn kick_get_channels_status(
    slugs: Vec<String>,
) -> Result<Vec<LiveChannelItem>, String> {
    let mut clean: Vec<String> = Vec::new();
    for raw in slugs {
        let s = raw.trim().trim_start_matches('@').to_lowercase();
        if !s.is_empty() && !clean.iter().any(|x| x == &s) {
            clean.push(s);
        }
    }
    if clean.is_empty() {
        return Ok(Vec::new());
    }

    let mut out = Vec::new();
    for chunk in clean.chunks(8) {
        let res = join_all(chunk.iter().map(|s| fetch_single_channel(s))).await;
        for r in res {
            if let Ok(item) = r {
                out.push(item);
            }
        }
    }
    out.sort_by(|a, b| b.is_live.cmp(&a.is_live).then_with(|| b.viewers.cmp(&a.viewers)));
    Ok(out)
}

fn search_v2_stream_to_item(entry: &Value) -> Option<LiveChannelItem> {
    let slug = pick_str(entry, &["/channel/slug", "/slug"]).to_lowercase();
    if slug.is_empty() {
        return None;
    }
    let author = {
        let u = pick_str(entry, &["/channel/username", "/channel/slug"]);
        if u.is_empty() {
            slug.clone()
        } else {
            u
        }
    };
    let title = {
        let t = pick_str(entry, &["/title", "/session_title"]);
        if t.is_empty() {
            format!("{author} en directo")
        } else {
            t
        }
    };
    let viewers = entry
        .get("viewer_count")
        .or_else(|| entry.get("viewers"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let thumb_url = pick_str(entry, &["/thumbnail/src", "/thumbnail/url"]);
    let avatar_url = pick_str(entry, &["/channel/profile_picture", "/channel/profilepic"]);
    let game = {
        let c = pick_str(entry, &["/category/name", "/categories/0/name"]);
        if c.is_empty() {
            "Kick".to_string()
        } else {
            c
        }
    };
    let game_slug = pick_str(entry, &["/category/slug", "/categories/0/slug"]);

    Some(LiveChannelItem {
        id: slug.clone(),
        platform: "kick".to_string(),
        login: slug.clone(),
        title,
        author,
        game,
        game_slug,
        viewers,
        is_live: true,
        thumb_url,
        avatar_url,
        channel_url: format!("https://kick.com/{slug}"),
        followers: 0,
        bio: String::new(),
        chatroom_id: entry.pointer("/channel/id").and_then(|v| v.as_u64()),
        playback_url: None,
        started_at_unix: {
            let st = pick_str(entry, &["/start_time", "/started_at", "/created_at"]);
            parse_utc_timestamp_unix(&st)
        },
    })
}

fn search_v2_channel_to_item(ch: &Value) -> Option<LiveChannelItem> {
    let slug = pick_str(ch, &["/slug"]).to_lowercase();
    if slug.is_empty() {
        return None;
    }
    let author = {
        let u = pick_str(ch, &["/username", "/slug"]);
        if u.is_empty() {
            slug.clone()
        } else {
            u
        }
    };
    let is_live = ch
        .get("is_live")
        .or_else(|| ch.get("isLive"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let followers = ch
        .get("follower_count")
        .or_else(|| ch.get("followers_count"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let avatar_url = pick_str(ch, &["/profile_picture", "/profilePic", "/profilepic"]);

    Some(LiveChannelItem {
        id: slug.clone(),
        platform: "kick".to_string(),
        login: slug.clone(),
        title: if is_live {
            format!("{author} en directo")
        } else {
            format!("{author} (Desconectado)")
        },
        author,
        game: if is_live { "Kick" } else { "Offline" }.to_string(),
        game_slug: String::new(),
        viewers: 0,
        is_live,
        thumb_url: String::new(),
        avatar_url,
        channel_url: format!("https://kick.com/{slug}"),
        followers,
        bio: String::new(),
        chatroom_id: None,
        playback_url: None,
        started_at_unix: None,
    })
}

fn parse_kick_category(val: &Value) -> Option<KickCategoryItem> {
    let slug = pick_str(val, &["/slug"]).to_lowercase();
    let name = pick_str(val, &["/name"]);
    if slug.is_empty() || name.is_empty() {
        return None;
    }
    let id = val.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
    let viewers = val
        .get("viewers")
        .or_else(|| val.get("viewer_count"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let livestream_count = val
        .get("livestream_count")
        .and_then(|v| v.as_u64())
        .unwrap_or(0);

    let mut banner_url = pick_str(
        val,
        &[
            "/banner/url",
            "/thumbnail/src",
            "/banner/src",
            "/thumbnail/url",
        ],
    );
    if banner_url.is_empty() {
        let srcset = pick_str(val, &["/banner/responsive", "/thumbnail/srcset"]);
        if let Some(first_tok) = srcset.split(',').next() {
            if let Some(u) = first_tok.split_whitespace().next() {
                if u.starts_with("https://") || u.starts_with("http://") {
                    banner_url = u.to_string();
                }
            }
        }
    }

    let parent_name = pick_str(val, &["/category/name"]);
    let tags = val
        .get("tags")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .take(4)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    Some(KickCategoryItem {
        id,
        slug,
        name,
        viewers,
        livestream_count,
        banner_url,
        parent_name,
        tags,
    })
}

fn slugify_category_fallback(name: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in name.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    out
}

#[tauri::command]
pub async fn kick_get_categories(query: Option<String>) -> Result<Vec<KickCategoryItem>, String> {
    let q = query.as_deref().map(str::trim).unwrap_or("");
    if q.is_empty() {
        {
            let guard = top_cats_cache().lock().unwrap();
            if let Some((ts, cached)) = guard.as_ref() {
                if ts.elapsed() < Duration::from_secs(90) && !cached.is_empty() {
                    return Ok(cached.clone());
                }
            }
        }

        let urls = [
            "https://kick.com/api/v1/subcategories?limit=32&page=1",
            "https://kick.com/api/v1/subcategories?limit=32&page=2",
        ];
        let responses = join_all(urls.iter().map(|u| fetch_kick_json(u))).await;
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        let mut last_err = None;

        for res in responses {
            match res {
                Ok(data) => {
                    if let Some(arr) = data.get("data").and_then(|v| v.as_array()) {
                        for entry in arr {
                            if let Some(cat) = parse_kick_category(entry) {
                                if seen.insert(cat.slug.clone()) {
                                    out.push(cat);
                                }
                            }
                        }
                    }
                }
                Err(e) => last_err = Some(e),
            }
        }

        if out.is_empty() {
            if let Some(e) = last_err {
                return Err(e);
            }
        }

        out.sort_by(|a, b| b.viewers.cmp(&a.viewers));
        if !out.is_empty() {
            let mut guard = top_cats_cache().lock().unwrap();
            *guard = Some((Instant::now(), out.clone()));
        }
        return Ok(out);
    }

    let mut search_url = reqwest::Url::parse("https://search.kick.com/api/v2/search")
        .map_err(|e| format!("{e}"))?;
    search_url.query_pairs_mut().append_pair("query", q);

    let mut seen = HashSet::new();
    let mut out = Vec::new();
    let q_low = q.to_lowercase();

    if let Ok(resp) = fetch_kick_json(search_url.as_str()).await {
        for ptr in ["/data/categories", "/data/subcategories"] {
            if let Some(arr) = resp.pointer(ptr).and_then(|v| v.as_array()) {
                for entry in arr.iter().take(24) {
                    if let Some(cat) = parse_kick_category(entry) {
                        if seen.insert(cat.slug.clone()) {
                            out.push(cat);
                        }
                    }
                }
            }
        }
    }

    // Also include matching items from cached top categories so banners/viewers stay rich
    let cached_top = {
        let guard = top_cats_cache().lock().unwrap();
        guard.as_ref().map(|(_, list)| list.clone()).unwrap_or_default()
    };
    for cat in cached_top {
        if cat.name.to_lowercase().contains(&q_low)
            || cat.slug.contains(&q_low)
            || cat.tags.iter().any(|t| t.to_lowercase().contains(&q_low))
        {
            if seen.insert(cat.slug.clone()) {
                out.push(cat);
            }
        }
    }

    out.sort_by(|a, b| {
        let a_exact = a.name.eq_ignore_ascii_case(q) || a.slug.eq_ignore_ascii_case(q);
        let b_exact = b.name.eq_ignore_ascii_case(q) || b.slug.eq_ignore_ascii_case(q);
        b_exact
            .cmp(&a_exact)
            .then_with(|| (b.viewers > 0).cmp(&(a.viewers > 0)))
            .then_with(|| b.viewers.cmp(&a.viewers))
            .then_with(|| b.livestream_count.cmp(&a.livestream_count))
    });
    out.truncate(24);
    Ok(out)
}

#[tauri::command]
pub async fn kick_get_category_streams(
    category_slug: Option<String>,
    category_name: Option<String>,
    language: String,
    limit: Option<usize>,
) -> Result<KickCategoryStreamsResponse, String> {
    let target = limit.unwrap_or(48).clamp(1, 72);
    let mut slug = category_slug
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty() && s != "kick" && s != "offline")
        .unwrap_or_default();
    let hint_name = category_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("kick") && !s.eq_ignore_ascii_case("offline"))
        .unwrap_or("");

    let mut matched_cat: Option<KickCategoryItem> = None;

    if !slug.is_empty() {
        let guard = top_cats_cache().lock().unwrap();
        if let Some((_, list)) = guard.as_ref() {
            matched_cat = list.iter().find(|c| c.slug == slug).cloned();
        }
    }

    if slug.is_empty() && !hint_name.is_empty() {
        if let Ok(cats) = kick_get_categories(Some(hint_name.to_string())).await {
            if let Some(best) = cats
                .iter()
                .find(|c| c.name.eq_ignore_ascii_case(hint_name))
                .or_else(|| cats.first())
            {
                slug = best.slug.clone();
                matched_cat = Some(best.clone());
            }
        }
        if slug.is_empty() {
            slug = slugify_category_fallback(hint_name);
        }
    }

    if slug.is_empty() {
        return Err("Categoría de Kick inválida.".to_string());
    }

    if matched_cat.is_none() {
        let q_lookup = if !hint_name.is_empty() { hint_name } else { &slug };
        if let Ok(cats) = kick_get_categories(Some(q_lookup.to_string())).await {
            if let Some(found) = cats.into_iter().find(|c| c.slug == slug) {
                matched_cat = Some(found);
            }
        }
    }

    let mut enc_slug = String::new();
    for b in url::form_urlencoded::byte_serialize(slug.as_bytes()) {
        enc_slug.push_str(b);
    }

    let urls: Vec<String> = if language.trim().eq_ignore_ascii_case("ES") {
        vec![
            format!("https://kick.com/stream/livestreams/es?page=1&limit=36&subcategory={enc_slug}&sort=desc&strict=true"),
            format!("https://kick.com/stream/livestreams/es?page=2&limit=36&subcategory={enc_slug}&sort=desc&strict=true"),
        ]
    } else {
        vec![
            format!("https://kick.com/stream/livestreams/en?page=1&limit=36&subcategory={enc_slug}&sort=desc"),
            format!("https://kick.com/stream/livestreams/en?page=2&limit=36&subcategory={enc_slug}&sort=desc"),
        ]
    };

    let responses = join_all(urls.iter().map(|u| fetch_kick_json(u))).await;
    let mut seen = HashSet::new();
    let mut streams = Vec::new();
    let mut last_err = None;

    for res in responses {
        match res {
            Ok(data) => {
                if let Some(arr) = data.get("data").and_then(|v| v.as_array()) {
                    for entry in arr {
                        if matched_cat.is_none() {
                            if let Some(cat_obj) = entry.pointer("/categories/0") {
                                matched_cat = parse_kick_category(cat_obj);
                            }
                        }
                        if let Some(mut item) = featured_item_to_channel(entry) {
                            if item.game_slug.is_empty() {
                                item.game_slug = slug.clone();
                            }
                            if seen.insert(item.login.clone()) {
                                streams.push(item);
                            }
                        }
                    }
                }
            }
            Err(e) => last_err = Some(e),
        }
    }

    if streams.is_empty() {
        if let Some(err) = last_err {
            return Err(err);
        }
    }

    streams.sort_by(|a, b| b.viewers.cmp(&a.viewers));
    streams.truncate(target);

    let resolved_name = matched_cat
        .as_ref()
        .map(|c| c.name.clone())
        .or_else(|| streams.first().map(|s| s.game.clone()))
        .filter(|s| !s.is_empty() && s != "Kick")
        .unwrap_or_else(|| {
            if !hint_name.is_empty() {
                hint_name.to_string()
            } else {
                slug.clone()
            }
        });

    Ok(KickCategoryStreamsResponse {
        slug,
        name: resolved_name,
        category: matched_cat,
        streams,
    })
}

#[tauri::command]
pub async fn kick_search_channels(query: String) -> Result<SearchResponse, String> {
    let raw = query.trim();
    if raw.is_empty() {
        return Ok(SearchResponse {
            streams: Vec::new(),
            channels: Vec::new(),
            categories: Vec::new(),
        });
    }

    let mut direct_slug: Option<String> = None;
    let lower = raw.to_lowercase();
    if let Some(idx) = lower.find("kick.com/") {
        let slug = lower[idx + 9..]
            .split(['/', '?', '#'])
            .next()
            .unwrap_or("")
            .trim();
        if !slug.is_empty() {
            direct_slug = Some(slug.to_string());
        }
    } else if !raw.contains(' ') {
        let slug = raw.trim_start_matches('@').to_lowercase();
        if !slug.is_empty() {
            direct_slug = Some(slug);
        }
    }

    let mut search_url = reqwest::Url::parse("https://search.kick.com/api/v2/search")
        .map_err(|e| format!("{e}"))?;
    search_url.query_pairs_mut().append_pair("query", raw);

    let mut streams: Vec<LiveChannelItem> = Vec::new();
    let mut channels_map: HashMap<String, LiveChannelItem> = HashMap::new();
    let mut stream_by_slug: HashMap<String, LiveChannelItem> = HashMap::new();
    let mut categories: Vec<KickCategoryItem> = Vec::new();
    let mut seen_cats: HashSet<String> = HashSet::new();

    if let Ok(resp) = fetch_kick_json(search_url.as_str()).await {
        for ptr in ["/data/categories", "/data/subcategories"] {
            if let Some(arr) = resp.pointer(ptr).and_then(|v| v.as_array()) {
                for entry in arr.iter().take(16) {
                    if let Some(cat) = parse_kick_category(entry) {
                        if seen_cats.insert(cat.slug.clone()) {
                            categories.push(cat);
                        }
                    }
                }
            }
        }
        if let Some(arr) = resp.pointer("/data/livestreams").and_then(|v| v.as_array()) {
            for entry in arr.iter().take(24) {
                if let Some(item) = search_v2_stream_to_item(entry) {
                    if !stream_by_slug.contains_key(&item.login) {
                        stream_by_slug.insert(item.login.clone(), item.clone());
                        streams.push(item.clone());
                    }
                    channels_map.entry(item.login.clone()).or_insert(item);
                }
            }
        }
        if let Some(arr) = resp.pointer("/data/channels").and_then(|v| v.as_array()) {
            for ch in arr.iter().take(24) {
                if let Some(mut item) = search_v2_channel_to_item(ch) {
                    if let Some(st) = stream_by_slug.get(&item.login) {
                        item.is_live = true;
                        item.viewers = st.viewers;
                        item.thumb_url = st.thumb_url.clone();
                        item.title = st.title.clone();
                        item.game = st.game.clone();
                        item.game_slug = st.game_slug.clone();
                    }
                    channels_map.insert(item.login.clone(), item);
                }
            }
        }
    }

    categories.sort_by(|a, b| {
        let a_exact = a.name.eq_ignore_ascii_case(raw) || a.slug.eq_ignore_ascii_case(raw);
        let b_exact = b.name.eq_ignore_ascii_case(raw) || b.slug.eq_ignore_ascii_case(raw);
        b_exact
            .cmp(&a_exact)
            .then_with(|| (b.viewers > 0).cmp(&(a.viewers > 0)))
            .then_with(|| b.viewers.cmp(&a.viewers))
    });
    categories.truncate(8);

    // If user searched a game/category name, supplement live streams from that category!
    if streams.len() < 12 {
        if let Some(top_cat) = categories.first().filter(|c| c.viewers > 0 || c.livestream_count > 0) {
            let mut enc_slug = String::new();
            for b in url::form_urlencoded::byte_serialize(top_cat.slug.as_bytes()) {
                enc_slug.push_str(b);
            }
            let cat_url = format!(
                "https://kick.com/stream/livestreams/es?page=1&limit=16&subcategory={enc_slug}&sort=desc"
            );
            if let Ok(data) = fetch_kick_json(&cat_url).await {
                if let Some(arr) = data.get("data").and_then(|v| v.as_array()) {
                    for entry in arr {
                        if let Some(item) = featured_item_to_channel(entry) {
                            if !stream_by_slug.contains_key(&item.login) {
                                stream_by_slug.insert(item.login.clone(), item.clone());
                                streams.push(item.clone());
                            }
                            channels_map.entry(item.login.clone()).or_insert(item);
                        }
                    }
                }
            }
        }
    }

    // Supplement to 12 live streams when < 12 from featured live feeds (ES + EN)
    if streams.len() < 12 {
        let q_low = raw.to_lowercase();
        if let Ok(feat) = kick_get_streams("ALL".into(), Some(48)).await {
            for item in feat {
                if item.login.contains(&q_low)
                    || item.author.to_lowercase().contains(&q_low)
                    || item.title.to_lowercase().contains(&q_low)
                    || item.game.to_lowercase().contains(&q_low)
                {
                    if !stream_by_slug.contains_key(&item.login) {
                        stream_by_slug.insert(item.login.clone(), item.clone());
                        streams.push(item.clone());
                    }
                    channels_map.entry(item.login.clone()).or_insert(item);
                }
            }
        }
    }

    // Only fetch direct channel if missing from fast search hits (e.g. kick.com/<slug> URL or exact handle)
    if let Some(slug) = direct_slug.clone() {
        if !channels_map.contains_key(&slug) || raw.contains("kick.com/") {
            if let Ok(item) = fetch_single_channel(&slug).await {
                if item.is_live && !stream_by_slug.contains_key(&item.login) {
                    streams.insert(0, item.clone());
                }
                channels_map.insert(item.login.clone(), item);
            }
        }
    }

    streams.sort_by(|a, b| b.viewers.cmp(&a.viewers));
    streams.truncate(12);
    let mut channels: Vec<LiveChannelItem> = channels_map.into_values().collect();
    channels.sort_by(|a, b| {
        let a_exact = direct_slug.as_ref().map(|s| a.login == *s).unwrap_or(false);
        let b_exact = direct_slug.as_ref().map(|s| b.login == *s).unwrap_or(false);
        b_exact
            .cmp(&a_exact)
            .then_with(|| b.is_live.cmp(&a.is_live))
            .then_with(|| b.followers.cmp(&a.followers))
    });
    channels.truncate(12);

    Ok(SearchResponse {
        streams,
        channels,
        categories,
    })
}

#[tauri::command]
pub async fn kick_resolve_stream(
    slug: String,
    quality: Option<String>,
    audio_only: Option<bool>,
) -> Result<ResolvedLiveStream, String> {
    let clean = slug.trim().trim_start_matches('@').to_lowercase();
    if clean.is_empty() {
        return Err("Canal de Kick inválido.".into());
    }
    let want_audio = audio_only.unwrap_or(false);
    let want_quality = quality.unwrap_or_else(|| "best".to_string());

    let meta = fetch_single_channel(&clean).await?;
    let pb_url = meta
        .playback_url
        .clone()
        .filter(|s| s.starts_with("https://") || s.starts_with("http://"))
        .ok_or_else(|| format!("El canal '{clean}' no está en directo ahora en Kick."))?;

    if !meta.is_live {
        return Err(format!("El canal '{clean}' no está en directo ahora en Kick."));
    }

    let port = ensure_proxy_started().await?;
    let referer = "https://kick.com/";

    // Fetch master playlist to discover quality variants cleanly
    let master_text = match shared_http()
        .get(&pb_url)
        .header("Referer", referer)
        .header("Origin", "https://kick.com")
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r.text().await.unwrap_or_default(),
        _ => String::new(),
    };

    let raw_variants = if master_text.trim().is_empty() {
        Vec::new()
    } else {
        parse_hls_master(&master_text, &pb_url)
    };
    let chosen = pick_variant(&raw_variants, want_audio, &want_quality);

    let proxy_url = chosen
        .as_ref()
        .map(|v| make_proxy_m3u8_url(port, &v.url, referer))
        .unwrap_or_else(|| make_proxy_m3u8_url(port, &pb_url, referer));

    let selected_label = chosen
        .as_ref()
        .map(|v| v.label.clone())
        .unwrap_or_else(|| "Auto".to_string());

    let mut variants: Vec<StreamVariant> = raw_variants
        .into_iter()
        .filter(|v| !v.is_audio_only)
        .map(|v| StreamVariant {
            label: v.label,
            name: v.name,
            resolution: v.resolution,
            height: v.height,
            bandwidth: v.bandwidth,
            is_audio_only: v.is_audio_only,
            proxy_url: make_proxy_m3u8_url(port, &v.url, referer),
        })
        .collect();
    variants.sort_by(|a, b| (b.height, b.bandwidth).cmp(&(a.height, a.bandwidth)));

    Ok(ResolvedLiveStream {
        platform: "kick".to_string(),
        login: clean,
        title: meta.title,
        author: meta.author,
        game: meta.game,
        game_slug: meta.game_slug,
        viewers: meta.viewers,
        thumb_url: meta.thumb_url,
        avatar_url: meta.avatar_url,
        chatroom_id: meta.chatroom_id,
        proxy_url,
        selected_label,
        is_audio_only: want_audio,
        started_at_unix: meta.started_at_unix,
        variants,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_kick_categories_and_category_streams() {
        let top = kick_get_categories(None)
            .await
            .expect("kick_get_categories top failed");
        assert!(!top.is_empty(), "top Kick categories should not be empty");

        let searched = kick_get_categories(Some("valorant".to_string()))
            .await
            .expect("kick_get_categories search failed");
        assert!(!searched.is_empty(), "searched Kick categories should not be empty");

        let cat_streams = kick_get_category_streams(
            Some(top[0].slug.clone()),
            Some(top[0].name.clone()),
            "ALL".to_string(),
            Some(16),
        )
        .await
        .expect("kick_get_category_streams failed");
        assert!(
            !cat_streams.streams.is_empty(),
            "Kick category streams should not be empty"
        );
        println!(
            "[TEST KICK] top_cats={} search_cats={} cat='{}' streams={}",
            top.len(),
            searched.len(),
            cat_streams.name,
            cat_streams.streams.len()
        );
    }
}
