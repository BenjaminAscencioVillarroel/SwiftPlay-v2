use crate::media::hls_proxy::{
    ensure_proxy_started, make_proxy_m3u8_url, parse_hls_master, parse_utc_timestamp_unix,
    pick_variant, shared_http, LiveChannelItem, ResolvedLiveStream, SearchResponse, StreamVariant,
};
use serde_json::{json, Value};

const TWITCH_GQL_URL: &str = "https://gql.twitch.tv/gql";
const TWITCH_CLIENT_ID: &str = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const TOKEN_PERSISTED_SHA256: &str =
    "0828119ded1c13477966434e15800ff57ddacf13ba1911c129dc2200705b0712";

async fn post_gql(payload: Value) -> Result<Value, String> {
    let resp = shared_http()
        .post(TWITCH_GQL_URL)
        .header("Client-ID", TWITCH_CLIENT_ID)
        .header("Referer", "https://www.twitch.tv/")
        .header("Origin", "https://www.twitch.tv")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Error de red en Twitch: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Twitch HTTP {}", resp.status().as_u16()));
    }
    resp.json::<Value>()
        .await
        .map_err(|e| format!("JSON inválido en Twitch: {e}"))
}

fn format_thumb(tmpl: &str, login: &str) -> String {
    if !tmpl.trim().is_empty() {
        return tmpl.replace("{width}", "440").replace("{height}", "248");
    }
    if login.is_empty() {
        String::new()
    } else {
        format!("https://static-cdn.jtvnw.net/previews-ttv/live_user_{login}-440x248.jpg")
    }
}

fn node_to_item(node: &Value) -> Option<LiveChannelItem> {
    let b = node.get("broadcaster")?;
    let login = b.get("login")?.as_str()?.trim().to_lowercase();
    if login.is_empty() {
        return None;
    }
    let author = b
        .get("displayName")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&login)
        .to_string();
    let title = node
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let viewers = node
        .get("viewersCount")
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let game = node
        .pointer("/game/displayName")
        .or_else(|| node.pointer("/game/name"))
        .and_then(|v| v.as_str())
        .unwrap_or("En directo")
        .trim()
        .to_string();
    let thumb_raw = node
        .get("previewImageURL")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let avatar_url = b
        .get("profileImageURL")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let started_at_unix = node
        .get("createdAt")
        .and_then(|v| v.as_str())
        .and_then(parse_utc_timestamp_unix);

    Some(LiveChannelItem {
        id: login.clone(),
        platform: "twitch".to_string(),
        login: login.clone(),
        title: if title.is_empty() {
            format!("{author} en directo")
        } else {
            title
        },
        author,
        game,
        game_slug: String::new(),
        viewers,
        is_live: true,
        thumb_url: format_thumb(thumb_raw, &login),
        avatar_url,
        channel_url: format!("https://www.twitch.tv/{login}"),
        followers: 0,
        bio: String::new(),
        chatroom_id: None,
        playback_url: None,
        started_at_unix,
    })
}

fn user_to_item(u: &Value) -> Option<LiveChannelItem> {
    let login = u.get("login")?.as_str()?.trim().to_lowercase();
    if login.is_empty() {
        return None;
    }
    let author = u
        .get("displayName")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&login)
        .to_string();
    let avatar_url = u
        .get("profileImageURL")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let stream = u.get("stream").filter(|v| v.is_object());
    if let Some(st) = stream {
        let title = st
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let viewers = st.get("viewersCount").and_then(|v| v.as_u64()).unwrap_or(0);
        let game = st
            .pointer("/game/displayName")
            .or_else(|| st.pointer("/game/name"))
            .and_then(|v| v.as_str())
            .unwrap_or("En directo")
            .to_string();
        let thumb_raw = st
            .get("previewImageURL")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let started_at_unix = st
            .get("createdAt")
            .and_then(|v| v.as_str())
            .and_then(parse_utc_timestamp_unix);
        return Some(LiveChannelItem {
            id: login.clone(),
            platform: "twitch".to_string(),
            login: login.clone(),
            title: if title.is_empty() {
                format!("{author} en directo")
            } else {
                title
            },
            author,
            game,
            game_slug: String::new(),
            viewers,
            is_live: true,
            thumb_url: format_thumb(thumb_raw, &login),
            avatar_url,
            channel_url: format!("https://www.twitch.tv/{login}"),
            followers: 0,
            bio: String::new(),
            chatroom_id: None,
            playback_url: None,
            started_at_unix,
        });
    }

    Some(LiveChannelItem {
        id: login.clone(),
        platform: "twitch".to_string(),
        login: login.clone(),
        title: format!("{author} (Desconectado)"),
        author,
        game: "Offline".to_string(),
        game_slug: String::new(),
        viewers: 0,
        is_live: false,
        thumb_url: String::new(),
        avatar_url,
        channel_url: format!("https://www.twitch.tv/{login}"),
        followers: 0,
        bio: String::new(),
        chatroom_id: None,
        playback_url: None,
        started_at_unix: None,
    })
}

const GQL_USERS_QUERY: &str = r#"
query($logins: [String!]!) {
  users(logins: $logins) {
    id
    login
    displayName
    profileImageURL(width: 70)
    stream {
      id
      title
      viewersCount
      createdAt
      previewImageURL(width: 440, height: 248)
      game { name displayName }
    }
  }
}"#;

#[tauri::command]
pub async fn twitch_get_streams(
    language: String,
    limit: Option<usize>,
) -> Result<Vec<LiveChannelItem>, String> {
    let target = limit.unwrap_or(48).clamp(1, 60);
    let mut options = json!({ "sort": "VIEWER_COUNT" });
    if language.trim().eq_ignore_ascii_case("ES") {
        options["languages"] = json!(["ES"]);
    }

    let query = r#"
    query($first: Int!, $after: Cursor, $options: StreamOptions) {
      streams(first: $first, after: $after, options: $options) {
        pageInfo { hasNextPage }
        edges {
          cursor
          node {
            id
            title
            viewersCount
            createdAt
            previewImageURL(width: 440, height: 248)
            game { name displayName }
            broadcaster { login displayName profileImageURL(width: 70) }
          }
        }
      }
    }"#;

    let mut out: Vec<LiveChannelItem> = Vec::with_capacity(target);
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut cursor: Option<String> = None;

    for _ in 0..3 {
        if out.len() >= target {
            break;
        }
        let batch = (target - out.len()).min(30);
        let data = post_gql(json!({
            "query": query,
            "variables": {
                "first": batch,
                "after": cursor,
                "options": options
            }
        }))
        .await?;

        let edges = data
            .pointer("/data/streams/edges")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        if edges.is_empty() {
            break;
        }
        let mut last_cursor = None;
        for edge in &edges {
            if let Some(c) = edge.get("cursor").and_then(|v| v.as_str()) {
                last_cursor = Some(c.to_string());
            }
            if let Some(node) = edge.get("node") {
                if let Some(item) = node_to_item(node) {
                    if seen.insert(item.login.clone()) {
                        out.push(item);
                    }
                }
            }
        }
        let has_next = data
            .pointer("/data/streams/pageInfo/hasNextPage")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if !has_next || last_cursor.is_none() {
            break;
        }
        cursor = last_cursor;
    }
    Ok(out)
}

#[tauri::command]
pub async fn twitch_get_channels_status(
    logins: Vec<String>,
) -> Result<Vec<LiveChannelItem>, String> {
    let mut clean: Vec<String> = Vec::new();
    for raw in logins {
        let l = raw.trim().trim_start_matches('@').to_lowercase();
        if !l.is_empty() && !clean.iter().any(|x| x == &l) {
            clean.push(l);
        }
    }
    if clean.is_empty() {
        return Ok(Vec::new());
    }

    let mut out = Vec::new();
    for chunk in clean.chunks(30) {
        let data = post_gql(json!({
            "query": GQL_USERS_QUERY,
            "variables": { "logins": chunk }
        }))
        .await?;
        let users = data
            .pointer("/data/users")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        for u in users {
            if let Some(item) = user_to_item(&u) {
                out.push(item);
            }
        }
    }
    out.sort_by(|a, b| b.is_live.cmp(&a.is_live).then_with(|| b.viewers.cmp(&a.viewers)));
    Ok(out)
}

#[tauri::command]
pub async fn twitch_search_channels(query: String) -> Result<SearchResponse, String> {
    let raw = query.trim();
    if raw.is_empty() {
        return Ok(SearchResponse {
            streams: Vec::new(),
            channels: Vec::new(),
            categories: Vec::new(),
        });
    }

    let mut direct_handle: Option<String> = None;
    let lower = raw.to_lowercase();
    if let Some(idx) = lower.find("twitch.tv/") {
        let slug = lower[idx + 10..]
            .split(['/', '?', '#'])
            .next()
            .unwrap_or("")
            .trim();
        if !slug.is_empty() {
            direct_handle = Some(slug.to_string());
        }
    } else if !raw.contains(' ') {
        let handle = raw.trim_start_matches('@').to_lowercase();
        if !handle.is_empty() {
            direct_handle = Some(handle);
        }
    }

    let gql_search = r#"
    query($userQuery: String!) {
      searchFor(userQuery: $userQuery, platform: "web") {
        channels {
          items {
            login
            displayName
            profileImageURL(width: 70)
            stream {
              id
              title
              viewersCount
              previewImageURL(width: 440, height: 248)
              game { name displayName }
            }
          }
        }
      }
      searchSuggestions(queryFragment: $userQuery) {
        edges {
          node {
            text
            content {
              ... on SearchSuggestionChannel {
                user {
                  login
                  displayName
                  profileImageURL(width: 70)
                  stream {
                    id
                    title
                    viewersCount
                    previewImageURL(width: 440, height: 248)
                    game { name displayName }
                  }
                }
              }
            }
          }
        }
      }
    }"#;

    let search_fut = post_gql(json!({
        "query": gql_search,
        "variables": { "userQuery": raw }
    }));

    let mut by_login: std::collections::HashMap<String, LiveChannelItem> =
        std::collections::HashMap::new();

    let ingest_gql = |data: &Value, map: &mut std::collections::HashMap<String, LiveChannelItem>| {
        if let Some(items) = data
            .pointer("/data/searchFor/channels/items")
            .and_then(|v| v.as_array())
        {
            for u in items.iter().take(24) {
                if let Some(item) = user_to_item(u) {
                    map.insert(item.login.clone(), item);
                }
            }
        }
        if let Some(edges) = data
            .pointer("/data/searchSuggestions/edges")
            .and_then(|v| v.as_array())
        {
            for edge in edges.iter().take(16) {
                if let Some(u) = edge.pointer("/node/content/user") {
                    if let Some(item) = user_to_item(u) {
                        map.entry(item.login.clone()).or_insert(item);
                    }
                }
            }
        }
    };

    if let Some(handle) = direct_handle.clone() {
        let (s_res, u_res) = tokio::join!(search_fut, twitch_get_channels_status(vec![handle]));
        if let Ok(data) = s_res {
            ingest_gql(&data, &mut by_login);
        }
        if let Ok(list) = u_res {
            for item in list {
                by_login.insert(item.login.clone(), item);
            }
        }
    } else {
        let data = search_fut.await?;
        ingest_gql(&data, &mut by_login);
    }

    // Supplement live streams from global feed if < 12 live matches so grid stays symmetric
    let live_count = by_login.values().filter(|c| c.is_live).count();
    if live_count < 12 {
        let q_low = raw.to_lowercase();
        if let Ok(top) = twitch_get_streams("ALL".into(), Some(48)).await {
            for item in top {
                if item.login.contains(&q_low)
                    || item.author.to_lowercase().contains(&q_low)
                    || item.title.to_lowercase().contains(&q_low)
                {
                    by_login.entry(item.login.clone()).or_insert(item);
                }
            }
        }
    }

    let mut channels: Vec<LiveChannelItem> = by_login.into_values().collect();
    channels.sort_by(|a, b| {
        let a_exact = direct_handle.as_ref().map(|h| a.login == *h).unwrap_or(false);
        let b_exact = direct_handle.as_ref().map(|h| b.login == *h).unwrap_or(false);
        b_exact
            .cmp(&a_exact)
            .then_with(|| b.is_live.cmp(&a.is_live))
            .then_with(|| b.viewers.cmp(&a.viewers))
    });
    let mut streams: Vec<LiveChannelItem> = channels.iter().filter(|c| c.is_live).cloned().collect();
    streams.truncate(12);
    channels.truncate(12);

    Ok(SearchResponse {
        streams,
        channels,
        categories: Vec::new(),
    })
}

#[tauri::command]
pub async fn twitch_resolve_stream(
    login: String,
    quality: Option<String>,
    audio_only: Option<bool>,
) -> Result<ResolvedLiveStream, String> {
    let clean_login = login.trim().trim_start_matches('@').to_lowercase();
    if clean_login.is_empty() {
        return Err("Canal de Twitch inválido.".into());
    }
    let want_audio = audio_only.unwrap_or(false);
    let want_quality = quality.unwrap_or_else(|| "best".to_string());

    // Fetch channel metadata in parallel/prior
    let meta_list = twitch_get_channels_status(vec![clean_login.clone()])
        .await
        .unwrap_or_default();
    let meta = meta_list.into_iter().next();

    let mut tok_val = String::new();
    let mut tok_sig = String::new();
    for player_type in ["embed", "site"] {
        let payload = json!({
            "operationName": "PlaybackAccessToken",
            "extensions": {
                "persistedQuery": {
                    "version": 1,
                    "sha256Hash": TOKEN_PERSISTED_SHA256
                }
            },
            "variables": {
                "isLive": true,
                "login": clean_login,
                "isVod": false,
                "vodID": "",
                "playerType": player_type
            }
        });
        if let Ok(data) = post_gql(payload).await {
            if let Some(cand) = data.pointer("/data/streamPlaybackAccessToken") {
                let v = cand.get("value").and_then(|x| x.as_str()).unwrap_or("");
                let s = cand.get("signature").and_then(|x| x.as_str()).unwrap_or("");
                if !v.is_empty() && !s.is_empty() {
                    tok_val = v.to_string();
                    tok_sig = s.to_string();
                    break;
                }
            }
        }
    }

    if tok_val.is_empty() || tok_sig.is_empty() {
        return Err(format!("No se pudo obtener el acceso de '{clean_login}'."));
    }

    let rand_p = (std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_nanos())
        .unwrap_or(123456)
        % 8_999_999)
        + 100_000;

    let mut usher_url = reqwest::Url::parse(&format!(
        "https://usher.ttvnw.net/api/channel/hls/{clean_login}.m3u8"
    ))
    .map_err(|e| format!("{e}"))?;
    usher_url
        .query_pairs_mut()
        .append_pair("allow_source", "true")
        .append_pair("allow_audio_only", "true")
        .append_pair("fast_bread", "true")
        .append_pair("p", &rand_p.to_string())
        .append_pair("play_session_id", &format!("sp{}", rand_p + 10_000_000))
        .append_pair("player_backend", "mediaplayer")
        .append_pair("playlist_include_framerate", "true")
        .append_pair("sig", &tok_sig)
        .append_pair("supported_codecs", "avc1")
        .append_pair("token", &tok_val);

    let usher_str = usher_url.to_string();
    let resp = shared_http()
        .get(&usher_str)
        .header("Referer", "https://www.twitch.tv/")
        .send()
        .await
        .map_err(|e| format!("Error conectando con Twitch HLS: {e}"))?;

    if resp.status().as_u16() == 404 {
        return Err(format!("El canal '{clean_login}' no está en directo ahora."));
    }
    if !resp.status().is_success() {
        return Err(format!("Twitch HLS HTTP {}", resp.status().as_u16()));
    }
    let m3u8_text = resp
        .text()
        .await
        .map_err(|e| format!("Error leyendo playlist de Twitch: {e}"))?;
    if m3u8_text.trim().is_empty() {
        return Err(format!("El canal '{clean_login}' no está en directo ahora."));
    }

    let raw_variants = parse_hls_master(&m3u8_text, &usher_str);
    let chosen = pick_variant(&raw_variants, want_audio, &want_quality);
    let port = ensure_proxy_started().await?;
    let referer = "https://www.twitch.tv/";

    let proxy_url = chosen
        .as_ref()
        .map(|v| make_proxy_m3u8_url(port, &v.url, referer))
        .unwrap_or_else(|| make_proxy_m3u8_url(port, &usher_str, referer));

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
        platform: "twitch".to_string(),
        login: clean_login.clone(),
        title: meta
            .as_ref()
            .map(|m| m.title.clone())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("{clean_login} en directo")),
        author: meta
            .as_ref()
            .map(|m| m.author.clone())
            .unwrap_or_else(|| clean_login.clone()),
        game: meta
            .as_ref()
            .map(|m| m.game.clone())
            .unwrap_or_else(|| "Twitch".to_string()),
        game_slug: String::new(),
        viewers: meta.as_ref().map(|m| m.viewers).unwrap_or(0),
        thumb_url: meta
            .as_ref()
            .map(|m| m.thumb_url.clone())
            .unwrap_or_else(|| format_thumb("", &clean_login)),
        avatar_url: meta.as_ref().map(|m| m.avatar_url.clone()).unwrap_or_default(),
        chatroom_id: None,
        proxy_url,
        selected_label,
        is_audio_only: want_audio,
        started_at_unix: meta.and_then(|m| m.started_at_unix),
        variants,
    })
}
