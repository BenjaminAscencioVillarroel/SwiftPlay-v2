use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct YtResumePos {
    pub position_sec: f64,
    pub duration_sec: f64,
    pub pct: u8,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct YtFavoriteChannel {
    pub id: String,
    pub name: String,
    pub avatar_url: String,
    pub last_video_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct WebBookmark {
    pub title: String,
    pub url: String,
    pub added_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct WebHistoryEntry {
    pub title: String,
    pub url: String,
    pub visited_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct WatchPartyFriend {
    pub code: String,
    pub name: String,
}

fn default_true() -> bool {
    true
}

fn default_anim_scale() -> f64 {
    1.33
}

fn default_anim_scale_music() -> f64 {
    0.80
}

fn wp_entropy_u64() -> u64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0x5A17_9E37_79B9_7F4A);
    let pid = std::process::id() as u64;
    let stack_addr = (&nanos as *const u64) as u64;
    let mut x = nanos ^ pid.rotate_left(17) ^ stack_addr.rotate_right(11);
    x ^= x >> 12;
    x ^= x << 25;
    x ^= x >> 27;
    x.wrapping_mul(0x2545_F491_4F6C_DD1D)
}

pub fn generate_wp_code() -> String {
    const ALPH: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut v = wp_entropy_u64();
    let mut suf = String::with_capacity(4);
    for _ in 0..4 {
        suf.push(ALPH[(v as usize) % ALPH.len()] as char);
        v = v.rotate_right(7) ^ 0x9E37_79B9_7F4A_7C15;
    }
    let prefix = std::env::var("USERNAME")
        .ok()
        .unwrap_or_default()
        .trim()
        .to_uppercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(5)
        .collect::<String>();
    if prefix.len() >= 2 {
        format!("{prefix}-{suf}")
    } else {
        format!("SP-{suf}")
    }
}

pub fn generate_wp_secret() -> String {
    let a = wp_entropy_u64();
    let b = wp_entropy_u64().rotate_left(13) ^ a.wrapping_mul(0x9E37_79B9_7F4A_7C15);
    format!("{a:016x}{b:016x}")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct LastMediaState {
    pub kind: String,
    pub id: String,
    pub login: String,
    pub title: String,
    pub author: String,
    pub meta: String,
    pub thumb_url: String,
    pub dur: String,
    pub progress: u32,
}

impl Default for LastMediaState {
    fn default() -> Self {
        Self {
            kind: String::new(),
            id: String::new(),
            login: String::new(),
            title: String::new(),
            author: String::new(),
            meta: String::new(),
            thumb_url: String::new(),
            dur: String::new(),
            progress: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct MusicSavedTrack {
    pub video_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: String,
    pub duration_sec: u64,
    pub artwork: String,
    pub playlist_id: Option<String>,
    pub browse_id: Option<String>,
    pub artist_id: Option<String>,
}

impl Default for MusicSavedTrack {
    fn default() -> Self {
        Self {
            video_id: String::new(),
            title: String::new(),
            artist: String::new(),
            album: String::new(),
            duration: String::new(),
            duration_sec: 0,
            artwork: String::new(),
            playlist_id: None,
            browse_id: None,
            artist_id: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct GlobalHotkeysConfig {
    pub discord_mute: String,
    pub discord_deafen: String,
    pub music_toggle: String,
    pub music_next: String,
    pub music_prev: String,
    pub vol_up: String,
    pub vol_down: String,
}

impl Default for GlobalHotkeysConfig {
    fn default() -> Self {
        Self {
            discord_mute: "Alt+1".to_string(),
            discord_deafen: "Alt+2".to_string(),
            music_toggle: "Alt+3".to_string(),
            music_next: "Alt+Mouse5".to_string(),
            music_prev: "Alt+Mouse4".to_string(),
            vol_up: "Alt+WheelUp".to_string(),
            vol_down: "Alt+WheelDown".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct PersistedState {
    pub theme_idx: usize,
    pub follow_system_theme: bool,
    pub use_custom_theme: bool,
    pub custom_base: String,
    pub custom_accent: String,
    #[serde(default = "default_anim_scale")]
    pub anim_scale: f64,
    #[serde(default = "default_anim_scale_music")]
    pub anim_scale_music: f64,
    pub volume: u8,
    pub muted: bool,
    pub music_volume: u8,
    pub music_muted: bool,
    pub default_quality: String,
    pub notify_fav_live: bool,
    pub notify_sound_enabled: bool,
    pub notify_sound_volume: u8,
    pub twitch_favorites: Vec<String>,
    pub kick_favorites: Vec<String>,
    pub youtube_favorites: Vec<YtFavoriteChannel>,
    pub music_saved: Vec<MusicSavedTrack>,
    pub music_history: Vec<MusicSavedTrack>,
    pub pip_corner: String,
    pub pip_width: u32,
    pub last_media: Option<LastMediaState>,
    pub yt_history: Vec<LastMediaState>,
    pub yt_progress: HashMap<String, YtResumePos>,
    pub global_hotkeys: GlobalHotkeysConfig,
    pub discord_auto_connect: bool,
    pub discord_notify_mode: String,
    pub discord_allowed_channels: Vec<String>,
    pub disabled_services: Vec<String>,
    pub web_bookmarks: Vec<WebBookmark>,
    pub web_history: Vec<WebHistoryEntry>,
    pub watchparty_relay_url: String,
    pub watchparty_code: String,
    pub watchparty_secret: String,
    pub watchparty_display_name: String,
    pub watchparty_username: String,
    pub watchparty_token: String,
    #[serde(default = "default_true")]
    pub watchparty_allow_guest_control: bool,
    pub watchparty_friends: Vec<WatchPartyFriend>,
}

impl Default for PersistedState {
    fn default() -> Self {
        Self {
            theme_idx: 0,
            follow_system_theme: false,
            use_custom_theme: false,
            custom_base: "#0E1015".to_string(),
            custom_accent: "#38B593".to_string(),
            anim_scale: default_anim_scale(),
            anim_scale_music: default_anim_scale_music(),
            volume: 75,
            muted: false,
            music_volume: 75,
            music_muted: false,
            default_quality: "best".to_string(),
            notify_fav_live: true,
            notify_sound_enabled: true,
            notify_sound_volume: 45,
            twitch_favorites: Vec::new(),
            kick_favorites: Vec::new(),
            youtube_favorites: Vec::new(),
            music_saved: Vec::new(),
            music_history: Vec::new(),
            pip_corner: "br".to_string(),
            pip_width: 296,
            last_media: None,
            yt_history: Vec::new(),
            yt_progress: HashMap::new(),
            global_hotkeys: GlobalHotkeysConfig::default(),
            discord_auto_connect: true,
            discord_notify_mode: "all".to_string(),
            discord_allowed_channels: Vec::new(),
            disabled_services: Vec::new(),
            web_bookmarks: Vec::new(),
            web_history: Vec::new(),
            watchparty_relay_url: String::new(),
            watchparty_code: String::new(),
            watchparty_secret: String::new(),
            watchparty_display_name: String::new(),
            watchparty_username: String::new(),
            watchparty_token: String::new(),
            watchparty_allow_guest_control: true,
            watchparty_friends: Vec::new(),
        }
    }
}

pub fn state_file_path() -> Result<PathBuf, String> {
    if let Some(dir) = crate::active_profile_dir() {
        return Ok(dir.join("state.json"));
    }
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
        .ok_or_else(|| "No se encontró %LOCALAPPDATA% para guardar la configuración".to_string())?;
    Ok(base.join("SwiftPlay-v2").join("state.json"))
}

fn sanitize_state(mut st: PersistedState) -> PersistedState {
    if !st.anim_scale.is_finite() {
        st.anim_scale = default_anim_scale();
    }
    st.anim_scale = st.anim_scale.clamp(0.0, 3.5);
    if !st.anim_scale_music.is_finite() {
        st.anim_scale_music = default_anim_scale_music();
    }
    st.anim_scale_music = st.anim_scale_music.clamp(0.0, 3.5);
    st.volume = st.volume.min(100);
    st.notify_sound_volume = st.notify_sound_volume.min(100);
    st.pip_width = st.pip_width.clamp(220, 1400);
    if !matches!(st.pip_corner.as_str(), "tl" | "tr" | "bl" | "br") {
        st.pip_corner = "br".to_string();
    }
    st.twitch_favorites = dedup_clean(st.twitch_favorites);
    st.kick_favorites = dedup_clean(st.kick_favorites);
    let mut yt_seen = std::collections::HashSet::new();
    st.youtube_favorites.retain(|c| {
        let id = c.id.trim();
        !id.is_empty() && yt_seen.insert(id.to_string())
    });
    if st.custom_base.trim().is_empty() {
        st.custom_base = "#0E1015".to_string();
    }
    if st.custom_accent.trim().is_empty() {
        st.custom_accent = "#38B593".to_string();
    }
    if st.default_quality.trim().is_empty() {
        st.default_quality = "best".to_string();
    }
    st.music_volume = st.music_volume.min(100);
    st.music_saved.retain(|t| !t.video_id.trim().is_empty());
    if st.music_saved.len() > 120 {
        st.music_saved.truncate(120);
    }
    st.music_history.retain(|t| !t.video_id.trim().is_empty());
    if st.music_history.len() > 50 {
        st.music_history.truncate(50);
    }
    if st.yt_history.len() > 36 {
        st.yt_history.truncate(36);
    }
    let mut wb_seen = std::collections::HashSet::new();
    st.web_bookmarks.retain(|b| {
        let u = b.url.trim();
        !u.is_empty() && wb_seen.insert(u.to_string())
    });
    if st.web_bookmarks.len() > 40 {
        st.web_bookmarks.truncate(40);
    }
    let mut wh_seen = std::collections::HashSet::new();
    st.web_history.retain(|h| {
        let u = h.url.trim();
        !u.is_empty() && wh_seen.insert(u.to_string())
    });
    if st.web_history.len() > 15 {
        st.web_history.truncate(15);
    }
    if st.yt_progress.len() > 200 {
        let mut entries: Vec<(String, YtResumePos)> = st.yt_progress.into_iter().collect();
        entries.sort_by(|a, b| b.1.updated_at.cmp(&a.1.updated_at));
        entries.truncate(200);
        st.yt_progress = entries.into_iter().collect();
    }
    if !matches!(
        st.discord_notify_mode.as_str(),
        "all" | "dms" | "dms_and_channels" | "off"
    ) {
        st.discord_notify_mode = "all".to_string();
    }
    st.watchparty_relay_url = st.watchparty_relay_url.trim().to_string();
    st.watchparty_code = st
        .watchparty_code
        .trim()
        .to_uppercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(24)
        .collect();
    if st.watchparty_code.len() < 4 {
        st.watchparty_code = generate_wp_code();
    }
    st.watchparty_secret = st.watchparty_secret.trim().to_string();
    if st.watchparty_secret.len() < 16 {
        st.watchparty_secret = generate_wp_secret();
    }
    st.watchparty_display_name = st.watchparty_display_name.trim().chars().take(64).collect();
    st.watchparty_username = st
        .watchparty_username
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(20)
        .collect();
    st.watchparty_token = st.watchparty_token.trim().chars().take(128).collect();
    let mut wp_seen = std::collections::HashSet::new();
    let own_code = st.watchparty_code.clone();
    st.watchparty_friends.retain_mut(|f| {
        f.code = f
            .code
            .trim()
            .to_uppercase()
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .take(24)
            .collect();
        f.name = f.name.trim().chars().take(64).collect();
        f.code.len() >= 3 && f.code != own_code && wp_seen.insert(f.code.clone())
    });
    if st.watchparty_friends.len() > 80 {
        st.watchparty_friends.truncate(80);
    }
    let mut ch_out = Vec::with_capacity(st.discord_allowed_channels.len());
    for raw in st.discord_allowed_channels {
        let c = raw.trim().to_string();
        if !c.is_empty() && !ch_out.iter().any(|x: &String| x.eq_ignore_ascii_case(&c)) {
            ch_out.push(c);
        }
    }
    st.discord_allowed_channels = ch_out;
    const VALID_SVCS: &[&str] = &[
        "youtube",
        "ytmusic",
        "twitch",
        "kick",
        "discord",
        "gemini",
        "watchparty",
    ];
    let mut dis_out = Vec::with_capacity(st.disabled_services.len());
    for raw in st.disabled_services {
        let s = raw.trim().to_ascii_lowercase();
        if VALID_SVCS.contains(&s.as_str()) && !dis_out.iter().any(|x| x == &s) {
            dis_out.push(s);
        }
    }
    if dis_out.len() >= VALID_SVCS.len() {
        dis_out.retain(|s| s != "youtube");
    }
    st.disabled_services = dis_out;
    st
}

fn dedup_clean(items: Vec<String>) -> Vec<String> {
    let mut out = Vec::with_capacity(items.len());
    for raw in items {
        let clean = raw.trim().trim_start_matches('@').to_lowercase();
        if !clean.is_empty() && !out.iter().any(|x| x == &clean) {
            out.push(clean);
        }
    }
    out
}

pub fn load_state_from_path(path: &std::path::Path) -> Result<PersistedState, String> {
    if !path.exists() {
        return Ok(PersistedState::default());
    }
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Error al leer state.json: {e}"))?;
    let parsed: PersistedState = serde_json::from_str(&raw).unwrap_or_default();
    Ok(sanitize_state(parsed))
}

pub fn save_state_to_path(path: &std::path::Path, state: PersistedState) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("No se pudo crear carpeta de datos locales: {e}"))?;
    }
    let clean = sanitize_state(state);
    let json = serde_json::to_string_pretty(&clean)
        .map_err(|e| format!("Error al serializar estado: {e}"))?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json.as_bytes())
        .map_err(|e| format!("Error al escribir temporal state.json: {e}"))?;
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(path);
        fs::rename(&tmp, path).map_err(|_| format!("Error al reemplazar state.json: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn load_app_state() -> Result<PersistedState, String> {
    let path = state_file_path()?;
    load_state_from_path(&path)
}

#[tauri::command]
pub fn save_app_state(state: PersistedState) -> Result<(), String> {
    let path = state_file_path()?;
    save_state_to_path(&path, state)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_disabled_services() {
        let mut st = PersistedState::default();
        st.disabled_services = vec![
            " Twitch ".to_string(),
            "kick".to_string(),
            "KICK".to_string(),
            "invalid_plat".to_string(),
        ];
        let clean = sanitize_state(st);
        assert_eq!(clean.disabled_services, vec!["twitch", "kick"]);

        let mut all_off = PersistedState::default();
        all_off.disabled_services = vec![
            "youtube",
            "ytmusic",
            "twitch",
            "kick",
            "discord",
            "gemini",
            "watchparty",
        ]
        .into_iter()
        .map(String::from)
        .collect();
        let kept = sanitize_state(all_off);
        assert!(!kept.disabled_services.contains(&"youtube".to_string()));
        assert_eq!(kept.disabled_services.len(), 6);
    }
}
