use crate::hls_proxy::{
    ensure_proxy_started, make_proxy_m3u8_url, parse_hls_master, pick_variant, shared_http,
    DEFAULT_UA, LiveChannelItem, ResolvedLiveStream, SearchResponse, StreamVariant,
};
use futures_util::future::join_all;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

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
        let c = pick_str(entry, &["/categories/0/name"]);
        if c.is_empty() {
            "Kick".to_string()
        } else {
            c
        }
    };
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
            let g = pick_str(live, &["/categories/0/name"]);
            if g.is_empty() {
                "Kick".to_string()
            } else {
                g
            }
        };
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
            viewers,
            is_live,
            thumb_url,
            avatar_url,
            channel_url: format!("https://kick.com/{slug}"),
            followers,
            bio,
            chatroom_id,
            playback_url: pb,
        });
    }

    Some(LiveChannelItem {
        id: slug.clone(),
        platform: "kick".to_string(),
        login: slug.clone(),
        title: format!("{author} (Desconectado)"),
        author,
        game: "Offline".to_string(),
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

    Some(LiveChannelItem {
        id: slug.clone(),
        platform: "kick".to_string(),
        login: slug.clone(),
        title,
        author,
        game,
        viewers,
        is_live: true,
        thumb_url,
        avatar_url,
        channel_url: format!("https://kick.com/{slug}"),
        followers: 0,
        bio: String::new(),
        chatroom_id: entry.pointer("/channel/id").and_then(|v| v.as_u64()),
        playback_url: None,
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
        viewers: 0,
        is_live,
        thumb_url: String::new(),
        avatar_url,
        channel_url: format!("https://kick.com/{slug}"),
        followers,
        bio: String::new(),
        chatroom_id: None,
        playback_url: None,
    })
}

#[tauri::command]
pub async fn kick_search_channels(query: String) -> Result<SearchResponse, String> {
    let raw = query.trim();
    if raw.is_empty() {
        return Ok(SearchResponse {
            streams: Vec::new(),
            channels: Vec::new(),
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

    if let Ok(resp) = fetch_kick_json(search_url.as_str()).await {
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
                    }
                    channels_map.insert(item.login.clone(), item);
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

    Ok(SearchResponse { streams, channels })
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
        viewers: meta.viewers,
        thumb_url: meta.thumb_url,
        avatar_url: meta.avatar_url,
        chatroom_id: meta.chatroom_id,
        proxy_url,
        selected_label,
        is_audio_only: want_audio,
        variants,
    })
}
