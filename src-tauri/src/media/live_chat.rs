use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{HashSet, VecDeque};
use std::sync::Mutex;
use std::time::Duration;
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter};
use tokio_tungstenite::{
    connect_async,
    tungstenite::{client::IntoClientRequest, Message},
};

static CHAT_HANDLE: Mutex<Option<JoinHandle<()>>> = Mutex::new(None);

#[derive(Debug, Clone, Serialize)]
pub struct ChatSegment {
    pub kind: String, // "text" | "emote"
    pub text: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LiveChatMessage {
    pub id: String,
    pub author: String,
    pub color: String,
    pub segments: Vec<ChatSegment>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LiveChatStatus {
    pub platform: String,
    pub channel: String,
    pub status: String,
    pub detail: String,
}

fn stop_existing() {
    if let Ok(mut guard) = CHAT_HANDLE.lock() {
        if let Some(h) = guard.take() {
            h.abort();
        }
    }
}

#[tauri::command]
pub fn close_live_chat() -> Result<(), String> {
    stop_existing();
    Ok(())
}

#[tauri::command]
pub async fn open_live_chat(
    app: AppHandle,
    platform: String,
    channel: String,
    chatroom_id: Option<u64>,
) -> Result<(), String> {
    stop_existing();
    let plat = platform.trim().to_lowercase();
    let ch = channel.trim().trim_start_matches('@').to_lowercase();
    if ch.is_empty() {
        return Err("Canal vacío para chat".into());
    }

    let handle = if plat == "twitch" {
        tauri::async_runtime::spawn(run_twitch_chat(app, ch))
    } else if plat == "kick" {
        tauri::async_runtime::spawn(run_kick_chat(app, ch, chatroom_id))
    } else {
        return Err("Chat solo disponible para Twitch y Kick".into());
    };

    if let Ok(mut guard) = CHAT_HANDLE.lock() {
        *guard = Some(handle);
    }
    Ok(())
}

async fn run_twitch_chat(app: AppHandle, channel: String) {
    let _ = app.emit(
        "live-chat-status",
        LiveChatStatus {
            platform: "twitch".into(),
            channel: channel.clone(),
            status: "connecting".into(),
            detail: "Conectando al chat...".into(),
        },
    );

    let mut msg_seq: u64 = 0;

    // Fetch recent messages + connect IRC WebSocket simultaneously for zero waiting
    let hist_url = format!(
        "https://recent-messages.robotty.de/api/v2/recent-messages/{channel}?limit=20"
    );
    let hist_fut = async {
        let Ok(resp) = crate::media::hls_proxy::shared_http()
            .get(&hist_url)
            .timeout(Duration::from_millis(1800))
            .send()
            .await
        else {
            return Vec::new();
        };
        if !resp.status().is_success() {
            return Vec::new();
        }
        resp.json::<Value>()
            .await
            .ok()
            .and_then(|v| v.get("messages").and_then(|m| m.as_array()).cloned())
            .unwrap_or_default()
    };

    let (hist_lines, ws_res) = tokio::join!(hist_fut, connect_async("wss://irc-ws.chat.twitch.tv:443"));

    for raw_line_val in hist_lines {
        if let Some(raw_line) = raw_line_val.as_str() {
            if let Some(parsed) = parse_twitch_privmsg(raw_line, &mut msg_seq) {
                let _ = app.emit("live-chat-msg", parsed);
            }
        }
    }

    let (mut ws, _) = match ws_res {
        Ok(pair) => pair,
        Err(e) => {
            let _ = app.emit(
                "live-chat-status",
                LiveChatStatus {
                    platform: "twitch".into(),
                    channel,
                    status: "error".into(),
                    detail: format!("No se pudo conectar al chat: {e}"),
                },
            );
            return;
        }
    };

    let nick_num = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_nanos() % 89999 + 10000)
        .unwrap_or(42190);
    let init_cmds = [
        "CAP REQ :twitch.tv/tags twitch.tv/commands".to_string(),
        "PASS SCHMOOPIIE".to_string(),
        format!("NICK justinfan{nick_num}"),
        format!("JOIN #{channel}"),
    ];
    for cmd in init_cmds {
        if ws.send(Message::Text(cmd.into())).await.is_err() {
            return;
        }
    }

    let _ = app.emit(
        "live-chat-status",
        LiveChatStatus {
            platform: "twitch".into(),
            channel: channel.clone(),
            status: "connected".into(),
            detail: format!("En directo · #{channel}"),
        },
    );

    while let Some(frame) = ws.next().await {
        let Ok(msg) = frame else { break };
        let Message::Text(raw) = msg else { continue };
        for line in raw.lines() {
            if line.starts_with("PING") {
                let _ = ws.send(Message::Text("PONG :tmi.twitch.tv".into())).await;
                continue;
            }
            if let Some(parsed) = parse_twitch_privmsg(line, &mut msg_seq) {
                let _ = app.emit("live-chat-msg", parsed);
            }
        }
    }
}

fn parse_twitch_privmsg(line: &str, seq: &mut u64) -> Option<LiveChatMessage> {
    if !line.contains(" PRIVMSG ") {
        return None;
    }
    let (tags_part, rest) = if let Some(after_at) = line.strip_prefix('@') {
        let idx = after_at.find(' ')?;
        (&after_at[..idx], &after_at[idx + 1..])
    } else {
        ("", line)
    };

    let priv_idx = rest.find(" PRIVMSG ")?;
    let after_priv = &rest[priv_idx + 9..];
    let colon_idx = after_priv.find(" :")?;
    let text = after_priv[colon_idx + 2..].trim_end_matches(['\r', '\n']);
    if text.trim().is_empty() {
        return None;
    }

    let mut author = String::new();
    let mut color = "#A78BFA".to_string();
    let mut emotes_tag = "";
    for tag in tags_part.split(';') {
        if let Some(val) = tag.strip_prefix("display-name=") {
            if !val.trim().is_empty() {
                author = val.replace("\\s", " ");
            }
        } else if let Some(val) = tag.strip_prefix("color=") {
            if val.starts_with('#') && val.len() == 7 {
                color = val.to_string();
            }
        } else if let Some(val) = tag.strip_prefix("emotes=") {
            emotes_tag = val;
        }
    }
    if author.is_empty() {
        if let Some(bang) = rest.find('!') {
            author = rest[1..bang].to_string();
        } else {
            author = "Usuario".to_string();
        }
    }
    *seq += 1;
    let segments = parse_twitch_segments(text, emotes_tag);
    Some(LiveChatMessage {
        id: format!("tw-{}", *seq),
        author,
        color,
        segments,
    })
}

fn parse_twitch_segments(text: &str, emotes_tag: &str) -> Vec<ChatSegment> {
    if emotes_tag.trim().is_empty() {
        return vec![ChatSegment {
            kind: "text".into(),
            text: text.to_string(),
            url: String::new(),
        }];
    }
    let chars: Vec<char> = text.chars().collect();
    let mut spans: Vec<(usize, usize, String)> = Vec::new();
    for group in emotes_tag.split('/') {
        let Some((id, ranges)) = group.split_once(':') else {
            continue;
        };
        if id.is_empty() {
            continue;
        }
        for pair in ranges.split(',') {
            let Some((s_str, e_str)) = pair.split_once('-') else {
                continue;
            };
            if let (Ok(s), Ok(e)) = (s_str.parse::<usize>(), e_str.parse::<usize>()) {
                if s <= e && e < chars.len() {
                    spans.push((s, e, id.to_string()));
                }
            }
        }
    }
    if spans.is_empty() {
        return vec![ChatSegment {
            kind: "text".into(),
            text: text.to_string(),
            url: String::new(),
        }];
    }
    spans.sort_by_key(|x| x.0);

    let mut out = Vec::new();
    let mut cursor = 0;
    for (s, e, id) in spans {
        if s < cursor {
            continue;
        }
        if s > cursor {
            let slice: String = chars[cursor..s].iter().collect();
            if !slice.is_empty() {
                out.push(ChatSegment {
                    kind: "text".into(),
                    text: slice,
                    url: String::new(),
                });
            }
        }
        let emote_word: String = chars[s..=e].iter().collect();
        out.push(ChatSegment {
            kind: "emote".into(),
            text: emote_word,
            url: format!("https://static-cdn.jtvnw.net/emoticons/v2/{id}/default/dark/1.0"),
        });
        cursor = e + 1;
    }
    if cursor < chars.len() {
        let tail: String = chars[cursor..].iter().collect();
        if !tail.is_empty() {
            out.push(ChatSegment {
                kind: "text".into(),
                text: tail,
                url: String::new(),
            });
        }
    }
    out
}

pub fn parse_kick_segments(input: &str) -> Vec<ChatSegment> {
    let mut out = Vec::new();
    let mut rest = input;
    while let Some(start) = rest.find("[emote:") {
        if start > 0 {
            out.push(ChatSegment {
                kind: "text".into(),
                text: rest[..start].to_string(),
                url: String::new(),
            });
        }
        let after = &rest[start + 7..];
        if let Some(end) = after.find(']') {
            let inside = &after[..end];
            if let Some((eid, ename)) = inside.split_once(':') {
                let clean_id = eid.trim();
                let clean_name = ename.trim();
                if !clean_id.is_empty() {
                    out.push(ChatSegment {
                        kind: "emote".into(),
                        text: format!(":{clean_name}:"),
                        url: format!("https://files.kick.com/emotes/{clean_id}/fullsize"),
                    });
                }
            }
            rest = &after[end + 1..];
        } else {
            out.push(ChatSegment {
                kind: "text".into(),
                text: rest[start..].to_string(),
                url: String::new(),
            });
            rest = "";
            break;
        }
    }
    if !rest.is_empty() {
        out.push(ChatSegment {
            kind: "text".into(),
            text: rest.to_string(),
            url: String::new(),
        });
    }
    out
}

fn push_seen(seen_ids: &mut HashSet<String>, seen_order: &mut VecDeque<String>, id: &str) -> bool {
    if id.is_empty() || seen_ids.contains(id) {
        return false;
    }
    seen_ids.insert(id.to_string());
    seen_order.push_back(id.to_string());
    while seen_order.len() > 350 {
        if let Some(old) = seen_order.pop_front() {
            seen_ids.remove(&old);
        }
    }
    true
}

fn emit_kick_msg_obj(
    app: &AppHandle,
    m: &Value,
    seen_ids: &mut HashSet<String>,
    seen_order: &mut VecDeque<String>,
) {
    let msg_id = m
        .get("id")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    if !push_seen(seen_ids, seen_order, &msg_id) {
        return;
    }
    let author = m
        .pointer("/sender/username")
        .and_then(|x| x.as_str())
        .unwrap_or("Usuario")
        .to_string();
    let color = m
        .pointer("/sender/identity/color")
        .and_then(|x| x.as_str())
        .filter(|s| s.starts_with('#'))
        .unwrap_or("#53FC18")
        .to_string();
    let raw_text = m.get("content").and_then(|x| x.as_str()).unwrap_or("").trim();
    if raw_text.is_empty() {
        return;
    }
    let segments = parse_kick_segments(raw_text);
    if segments.is_empty() {
        return;
    }
    let _ = app.emit(
        "live-chat-msg",
        LiveChatMessage {
            id: msg_id,
            author,
            color,
            segments,
        },
    );
}

async fn run_kick_chat(app: AppHandle, channel: String, chatroom_opt: Option<u64>) {
    let _ = app.emit(
        "live-chat-status",
        LiveChatStatus {
            platform: "kick".into(),
            channel: channel.clone(),
            status: "connecting".into(),
            detail: "Conectando al chat...".into(),
        },
    );

    let ch_url = format!("https://kick.com/api/v2/channels/{channel}");
    let ch_json = match crate::platforms::kick::fetch_kick_json(&ch_url).await {
        Ok(v) => v,
        Err(e) => {
            let _ = app.emit(
                "live-chat-status",
                LiveChatStatus {
                    platform: "kick".into(),
                    channel,
                    status: "error".into(),
                    detail: format!("Error abriendo chat: {e}"),
                },
            );
            return;
        }
    };

    let Some(channel_id) = ch_json.get("id").and_then(|v| v.as_u64()) else {
        let _ = app.emit(
            "live-chat-status",
            LiveChatStatus {
                platform: "kick".into(),
                channel,
                status: "error".into(),
                detail: "No se encontró el canal en Kick.".into(),
            },
        );
        return;
    };
    let chatroom_id = chatroom_opt
        .or_else(|| ch_json.pointer("/chatroom/id").and_then(|v| v.as_u64()))
        .unwrap_or(channel_id);

    let mut seen_ids: HashSet<String> = HashSet::new();
    let mut seen_order: VecDeque<String> = VecDeque::with_capacity(400);

    // 1. Seed initial recent messages immediately
    let hist_url = format!("https://kick.com/api/v2/channels/{channel_id}/messages");
    if let Ok(hist) = crate::platforms::kick::fetch_kick_json(&hist_url).await {
        if let Some(arr) = hist.pointer("/data/messages").and_then(|v| v.as_array()) {
            for m in arr.iter().rev() {
                emit_kick_msg_obj(&app, m, &mut seen_ids, &mut seen_order);
            }
        }
    }

    // 2. Negotiate Centrifugo real-time WebSocket + anonymous token
    let client_id = format!(
        "sp2-{:08x}-{:04x}-4{:03x}-8{:03x}-{:012x}",
        channel_id as u32,
        (chatroom_id & 0xffff) as u16,
        0x5a3u16,
        0x219u16,
        channel_id
    );
    let auth_res = crate::platforms::kick::post_kick_json(
        "https://web.kick.com/api/v1/realtime/auth/connection",
        json!({ "client_id": client_id }),
    )
    .await;

    let conn_res = crate::platforms::kick::post_kick_json(
        &format!("https://web.kick.com/api/v1/realtime/channels/{channel_id}/chat/connection"),
        json!({
            "client": { "id": client_id, "type": "web" },
            "capabilities": { "accepted_providers": [{ "provider": "centrifugo" }] }
        }),
    )
    .await;

    let token = auth_res
        .ok()
        .and_then(|v| v.pointer("/data/token").and_then(|t| t.as_str()).map(|s| s.to_string()))
        .unwrap_or_default();

    let ws_url = conn_res
        .ok()
        .and_then(|v| {
            v.pointer("/data/connections/0/credentials/url")
                .and_then(|u| u.as_str())
                .map(|s| s.to_string())
        })
        .unwrap_or_else(|| "wss://realtime.us-west-2.platform.kick.com/connection/websocket".into());

    if !token.is_empty() {
        if let Ok(mut req) = ws_url.into_client_request() {
            if let Ok(origin_hv) = "https://kick.com".parse() {
                req.headers_mut().insert("Origin", origin_hv);
            }
            if let Ok((mut ws, _)) = connect_async(req).await {
                let connect_cmd = json!({
                    "id": 1,
                    "connect": { "token": token, "name": "js" }
                });
                let sub_cmd = json!({
                    "id": 2,
                    "subscribe": { "channel": format!("chatrooms.{chatroom_id}.v2") }
                });

                if ws.send(Message::Text(connect_cmd.to_string().into())).await.is_ok()
                    && ws.send(Message::Text(sub_cmd.to_string().into())).await.is_ok()
                {
                    let _ = app.emit(
                        "live-chat-status",
                        LiveChatStatus {
                            platform: "kick".into(),
                            channel: channel.clone(),
                            status: "connected".into(),
                            detail: format!("En directo (tiempo real) · {channel}"),
                        },
                    );

                    while let Some(frame) = ws.next().await {
                        let Ok(msg) = frame else { break };
                        let Message::Text(raw) = msg else { continue };
                        for line in raw.lines() {
                            let trimmed = line.trim();
                            if trimmed.is_empty() {
                                continue;
                            }
                            if trimmed == "{}" {
                                let _ = ws.send(Message::Text("{}".into())).await;
                                continue;
                            }
                            let Ok(v) = serde_json::from_str::<Value>(trimmed) else {
                                continue;
                            };
                            let ev = v
                                .pointer("/push/pub/data/event")
                                .and_then(|x| x.as_str())
                                .unwrap_or("");
                            if ev.contains("ChatMessageEvent") {
                                let data_val: Value = match v.pointer("/push/pub/data/data") {
                                    Some(Value::String(s)) => serde_json::from_str(s).unwrap_or(Value::Null),
                                    Some(other) => other.clone(),
                                    None => Value::Null,
                                };
                                if data_val.is_object() {
                                    emit_kick_msg_obj(&app, &data_val, &mut seen_ids, &mut seen_order);
                                }
                            }
                        }
                    }
                    return;
                }
            }
        }
    }

    // Fallback poll if Centrifugo fails
    let _ = app.emit(
        "live-chat-status",
        LiveChatStatus {
            platform: "kick".into(),
            channel: channel.clone(),
            status: "connected".into(),
            detail: format!("Chat en vivo · {channel}"),
        },
    );
    loop {
        if let Ok(resp) = crate::platforms::kick::fetch_kick_json(&hist_url).await {
            if let Some(arr) = resp.pointer("/data/messages").and_then(|v| v.as_array()) {
                for m in arr.iter().rev() {
                    emit_kick_msg_obj(&app, m, &mut seen_ids, &mut seen_order);
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(1600)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_chat_emote_parsers() {
        let kk = parse_kick_segments("hola [emote:4148074:HYPERCLAP] gg");
        assert_eq!(kk.len(), 3);
        assert_eq!(kk[1].kind, "emote");
        assert_eq!(kk[1].url, "https://files.kick.com/emotes/4148074/fullsize");

        let tw = parse_twitch_segments("Kappa hola", "25:0-4");
        assert_eq!(tw.len(), 2);
        assert_eq!(tw[0].kind, "emote");
        assert_eq!(tw[0].url, "https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/1.0");
        assert_eq!(tw[1].kind, "text");
    }
}
