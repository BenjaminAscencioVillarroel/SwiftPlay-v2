use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TicketItem {
    pub id: String,
    pub title: String,
    pub description: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub platform: String,
    #[serde(default)]
    pub priority: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub assignee: String,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub resolved_at: String,
    #[serde(default)]
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TicketTombstone {
    pub id: String,
    pub deleted_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TicketStorePayload {
    #[serde(default)]
    pub items: Vec<TicketItem>,
    #[serde(default)]
    pub deleted: Vec<TicketTombstone>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TicketsResponse {
    pub file_path: String,
    pub author_name: String,
    pub remote_synced: bool,
    pub remote_status: String,
    pub items: Vec<TicketItem>,
    #[serde(default)]
    pub contributors: Vec<String>,
}

const JSON_START_MARKER: &str = "<!-- SWIFTPLAY_TICKETS_JSON_START";
const JSON_END_MARKER: &str = "SWIFTPLAY_TICKETS_JSON_END -->";
const TICKETS_BRANCH: &str = "tickets";

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn find_project_root() -> Option<PathBuf> {
    if let Ok(exe) = std::env::current_exe() {
        let mut cur = exe.parent().map(|p| p.to_path_buf());
        for _ in 0..6 {
            if let Some(ref dir) = cur {
                if dir.join("src-tauri").is_dir() || dir.join(".git").exists() {
                    return Some(dir.clone());
                }
                cur = dir.parent().map(|p| p.to_path_buf());
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        if cwd.join("src-tauri").is_dir() || cwd.join(".git").exists() {
            return Some(cwd);
        }
        if cwd.join("SwiftPlay-v2").join("src-tauri").is_dir() {
            return Some(cwd.join("SwiftPlay-v2"));
        }
    }
    None
}

fn backup_tickets_path() -> Option<PathBuf> {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))?;
    Some(base.join("SwiftPlay-v2").join("TICKETS.md"))
}

pub fn primary_tickets_path() -> PathBuf {
    if let Some(root) = find_project_root() {
        return root.join("TICKETS.md");
    }
    backup_tickets_path().unwrap_or_else(|| PathBuf::from("TICKETS.md"))
}

fn run_git_with_stdin(
    repo: &Path,
    args: &[&str],
    stdin_bytes: Option<&[u8]>,
) -> Result<std::process::Output, String> {
    let mut cmd = Command::new("git");
    cmd.args(args)
        .current_dir(repo)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if stdin_bytes.is_some() {
        cmd.stdin(Stdio::piped());
    } else {
        cmd.stdin(Stdio::null());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("No se pudo ejecutar git: {e}"))?;
    if let Some(bytes) = stdin_bytes {
        if let Some(mut sin) = child.stdin.take() {
            let _ = sin.write_all(bytes);
        }
    }
    child
        .wait_with_output()
        .map_err(|e| format!("Error esperando git: {e}"))
}

fn detect_author_name(repo_opt: Option<&Path>) -> String {
    if let Some(repo) = repo_opt {
        if let Ok(out) = run_git_with_stdin(repo, &["config", "user.name"], None) {
            if out.status.success() {
                let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !s.is_empty() {
                    return s;
                }
            }
        }
    }
    std::env::var("USERNAME")
        .or_else(|_| std::env::var("USER"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Equipo".to_string())
}

fn collect_git_contributors(
    repo_opt: Option<&Path>,
    author: &str,
    items: &[TicketItem],
) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut push_name = |raw: &str| {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.to_ascii_lowercase().ends_with("[bot]") {
            return;
        }
        let key = trimmed.to_lowercase();
        if seen.insert(key) {
            out.push(trimmed.to_string());
        }
    };

    if let Some(repo) = repo_opt {
        if let Ok(git_out) = run_git_with_stdin(repo, &["log", "--all", "--format=%an"], None) {
            if git_out.status.success() {
                for line in String::from_utf8_lossy(&git_out.stdout).lines() {
                    push_name(line);
                }
            }
        }
    }

    push_name(author);
    for item in items {
        push_name(&item.author);
        push_name(&item.assignee);
    }

    out.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));
    out
}

fn sanitize_ticket(mut t: TicketItem, fallback_seq: usize, default_author: &str) -> Option<TicketItem> {
    t.title = t.title.trim().to_string();
    t.description = t.description.trim().to_string();
    if t.title.is_empty() && t.description.is_empty() {
        return None;
    }
    if t.title.is_empty() {
        t.title = t
            .description
            .lines()
            .next()
            .unwrap_or("Ticket")
            .chars()
            .take(72)
            .collect();
    }
    t.id = t.id.trim().to_string();
    if t.id.is_empty() {
        t.id = format!("T-{fallback_seq}");
    }
    t.kind = match t.kind.trim().to_ascii_lowercase().as_str() {
        "feature" | "mejora" | "agregar" => "feature".to_string(),
        "optimization" | "optimizacion" | "optimización" | "perf" => "optimization".to_string(),
        _ => "bug".to_string(),
    };
    t.priority = match t.priority.trim().to_ascii_lowercase().as_str() {
        "high" | "alta" => "high".to_string(),
        "low" | "baja" => "low".to_string(),
        _ => "normal".to_string(),
    };
    t.status = match t.status.trim().to_ascii_lowercase().as_str() {
        "resolved" | "resuelto" | "done" => "resolved".to_string(),
        _ => "pending".to_string(),
    };
    t.platform = t.platform.trim().to_string();
    if t.platform.is_empty() {
        t.platform = "General".to_string();
    }
    t.author = t.author.trim().to_string();
    if t.author.is_empty() {
        t.author = default_author.to_string();
    }
    t.assignee = t.assignee.trim().to_string();
    t.created_at = t.created_at.trim().to_string();
    t.resolved_at = t.resolved_at.trim().to_string();
    if t.updated_at_ms == 0 {
        t.updated_at_ms = 1;
    }
    Some(t)
}

fn kind_label(kind: &str) -> &'static str {
    match kind {
        "feature" => "Mejora / Agregar",
        "optimization" => "Optimización",
        _ => "Fallo / Arreglar",
    }
}

fn priority_label(prio: &str) -> &'static str {
    match prio {
        "high" => "Alta",
        "low" => "Baja",
        _ => "Normal",
    }
}

pub fn render_tickets_markdown(items: &[TicketItem], deleted: &[TicketTombstone]) -> String {
    let pending: Vec<&TicketItem> = items.iter().filter(|t| t.status != "resolved").collect();
    let resolved: Vec<&TicketItem> = items.iter().filter(|t| t.status == "resolved").collect();

    let mut md = String::with_capacity(2048 + items.len() * 340);
    md.push_str("# 📋 SwiftPlay v2 — Tickets de Equipo para Antigravity\n\n");
    md.push_str("> Este archivo se sincroniza automáticamente con el apartado **Tickets** dentro de SwiftPlay v2 y con la rama `tickets` de GitHub.\n");
    md.push_str("> Cuando el usuario pida revisar los tickets, lee la sección **Tickets Pendientes**, resuelve cada punto sin degradar el rendimiento y marca su casilla como `- [x]` (o cambia `status` a `\"resolved\"`).\n\n");
    md.push_str(&format!(
        "- **Pendientes:** {} · **Resueltos:** {}\n\n",
        pending.len(),
        resolved.len()
    ));

    md.push_str("## 🔴 Tickets Pendientes\n\n");
    if pending.is_empty() {
        md.push_str("*(No hay tickets pendientes en este momento.)*\n\n");
    } else {
        for t in &pending {
            md.push_str(&format!(
                "### - [ ] #{} · [{}] [{}] [Prioridad: {}] — {}\n",
                t.id,
                t.platform,
                kind_label(&t.kind),
                priority_label(&t.priority),
                t.title
            ));
            let mut meta_parts = Vec::new();
            if !t.author.is_empty() {
                meta_parts.push(format!("**Autor:** {}", t.author));
            }
            if !t.assignee.is_empty() {
                meta_parts.push(format!("**Responsable:** {}", t.assignee));
            }
            if !t.created_at.is_empty() {
                meta_parts.push(format!("**Creado:** {}", t.created_at));
            }
            if !meta_parts.is_empty() {
                md.push_str(&format!("- {}\n", meta_parts.join(" · ")));
            }
            if !t.description.is_empty() {
                md.push_str("- **Detalle:**\n");
                for line in t.description.lines() {
                    md.push_str("  ");
                    md.push_str(line.trim_end());
                    md.push('\n');
                }
            }
            md.push('\n');
        }
    }

    md.push_str("---\n\n## ✅ Tickets Resueltos\n\n");
    if resolved.is_empty() {
        md.push_str("*(Sin tickets resueltos todavía.)*\n\n");
    } else {
        for t in &resolved {
            md.push_str(&format!(
                "### - [x] #{} · [{}] [{}] — {}\n",
                t.id,
                t.platform,
                kind_label(&t.kind),
                t.title
            ));
            let mut meta_parts = Vec::new();
            if !t.author.is_empty() {
                meta_parts.push(format!("**Autor:** {}", t.author));
            }
            if !t.assignee.is_empty() {
                meta_parts.push(format!("**Responsable:** {}", t.assignee));
            }
            if !t.resolved_at.is_empty() {
                meta_parts.push(format!("**Resuelto:** {}", t.resolved_at));
            } else if !t.created_at.is_empty() {
                meta_parts.push(format!("**Creado:** {}", t.created_at));
            }
            if !meta_parts.is_empty() {
                md.push_str(&format!("- {}\n", meta_parts.join(" · ")));
            }
            if !t.description.is_empty() {
                md.push_str("- **Detalle:**\n");
                for line in t.description.lines() {
                    md.push_str("  ");
                    md.push_str(line.trim_end());
                    md.push('\n');
                }
            }
            md.push('\n');
        }
    }

    let payload = TicketStorePayload {
        items: items.to_vec(),
        deleted: deleted.to_vec(),
    };
    let json_payload = serde_json::to_string_pretty(&payload).unwrap_or_else(|_| "{}".to_string());
    md.push_str(JSON_START_MARKER);
    md.push('\n');
    md.push_str(&json_payload);
    md.push('\n');
    md.push_str(JSON_END_MARKER);
    md.push('\n');
    md
}

pub fn parse_tickets_markdown(content: &str, default_author: &str) -> (TicketStorePayload, bool) {
    let mut checked_ids: HashSet<String> = HashSet::new();
    let mut unchecked_ids: HashSet<String> = HashSet::new();

    let md_part = content.split(JSON_START_MARKER).next().unwrap_or(content);

    for raw_line in md_part.lines() {
        let line = raw_line.trim().trim_start_matches('#').trim();
        let (is_checked, rest_opt) = if let Some(r) = line
            .strip_prefix("- [x]")
            .or_else(|| line.strip_prefix("- [X]"))
        {
            (true, Some(r.trim()))
        } else if let Some(r) = line.strip_prefix("- [ ]") {
            (false, Some(r.trim()))
        } else {
            (false, None)
        };
        if let Some(rest) = rest_opt {
            if let Some(after_hash) = rest.strip_prefix('#') {
                let id_tok: String = after_hash
                    .chars()
                    .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
                    .collect();
                if !id_tok.is_empty() {
                    if is_checked {
                        checked_ids.insert(id_tok);
                    } else {
                        unchecked_ids.insert(id_tok);
                    }
                }
            }
        }
    }

    let mut raw_payload = TicketStorePayload::default();
    if let Some(start_idx) = content.find(JSON_START_MARKER) {
        let after_start = &content[start_idx + JSON_START_MARKER.len()..];
        if let Some(end_idx) = after_start.find(JSON_END_MARKER) {
            let json_str = after_start[..end_idx].trim();
            if let Ok(obj) = serde_json::from_str::<TicketStorePayload>(json_str) {
                raw_payload = obj;
            } else if let Ok(arr) = serde_json::from_str::<Vec<TicketItem>>(json_str) {
                raw_payload.items = arr;
            }
        }
    }

    let mut changed_by_md = false;
    let mut out_items = Vec::with_capacity(raw_payload.items.len());
    let mut seen = HashSet::new();
    let bump_ms = now_unix_ms();

    for (idx, raw) in raw_payload.items.into_iter().enumerate() {
        if let Some(mut clean) = sanitize_ticket(raw, idx + 1, default_author) {
            if checked_ids.contains(&clean.id) && clean.status != "resolved" {
                clean.status = "resolved".to_string();
                clean.updated_at_ms = bump_ms.max(clean.updated_at_ms + 1);
                changed_by_md = true;
            } else if unchecked_ids.contains(&clean.id) && clean.status == "resolved" {
                clean.status = "pending".to_string();
                clean.resolved_at.clear();
                clean.updated_at_ms = bump_ms.max(clean.updated_at_ms + 1);
                changed_by_md = true;
            }
            if seen.insert(clean.id.clone()) {
                out_items.push(clean);
            }
        }
    }

    let mut del_map: HashMap<String, u64> = HashMap::new();
    for d in raw_payload.deleted {
        let id = d.id.trim().to_string();
        if !id.is_empty() {
            let cur = del_map.entry(id).or_insert(0);
            *cur = (*cur).max(d.deleted_at_ms);
        }
    }
    let mut deleted: Vec<TicketTombstone> = del_map
        .into_iter()
        .map(|(id, deleted_at_ms)| TicketTombstone { id, deleted_at_ms })
        .collect();
    deleted.sort_by(|a, b| b.deleted_at_ms.cmp(&a.deleted_at_ms));
    deleted.truncate(100);

    (
        TicketStorePayload {
            items: out_items,
            deleted,
        },
        changed_by_md,
    )
}

pub fn merge_ticket_stores(
    local: TicketStorePayload,
    remote: TicketStorePayload,
) -> TicketStorePayload {
    let mut del_map: HashMap<String, u64> = HashMap::new();
    for d in local.deleted.into_iter().chain(remote.deleted.into_iter()) {
        let cur = del_map.entry(d.id).or_insert(0);
        *cur = (*cur).max(d.deleted_at_ms);
    }

    let mut items_map: HashMap<String, TicketItem> = HashMap::new();
    for item in remote.items.into_iter().chain(local.items.into_iter()) {
        match items_map.get(&item.id) {
            Some(existing) if existing.updated_at_ms > item.updated_at_ms => {}
            Some(existing)
                if existing.updated_at_ms == item.updated_at_ms
                    && existing.status == "resolved"
                    && item.status != "resolved" => {}
            _ => {
                items_map.insert(item.id.clone(), item);
            }
        }
    }

    items_map.retain(|id, item| {
        del_map
            .get(id)
            .map(|&del_ms| item.updated_at_ms > del_ms)
            .unwrap_or(true)
    });

    let mut items: Vec<TicketItem> = items_map.into_values().collect();
    items.sort_by(|a, b| {
        let a_res = a.status == "resolved";
        let b_res = b.status == "resolved";
        a_res
            .cmp(&b_res)
            .then_with(|| b.updated_at_ms.cmp(&a.updated_at_ms))
            .then_with(|| b.id.cmp(&a.id))
    });
    items.truncate(300);

    let mut deleted: Vec<TicketTombstone> = del_map
        .into_iter()
        .map(|(id, deleted_at_ms)| TicketTombstone { id, deleted_at_ms })
        .collect();
    deleted.sort_by(|a, b| b.deleted_at_ms.cmp(&a.deleted_at_ms));
    deleted.truncate(100);

    TicketStorePayload { items, deleted }
}

fn write_tickets_files(path: &PathBuf, store: &TicketStorePayload) -> Result<String, String> {
    let md = render_tickets_markdown(&store.items, &store.deleted);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("No se pudo crear carpeta de tickets: {e}"))?;
        }
    }
    let tmp = path.with_extension("md.tmp");
    fs::write(&tmp, md.as_bytes()).map_err(|e| format!("No se pudo escribir TICKETS.md: {e}"))?;
    fs::rename(&tmp, path)
        .or_else(|_| {
            let res = fs::write(path, md.as_bytes());
            let _ = fs::remove_file(&tmp);
            res
        })
        .map_err(|e| format!("No se pudo guardar TICKETS.md: {e}"))?;

    if let Some(bak) = backup_tickets_path() {
        if bak != *path {
            if let Some(p) = bak.parent() {
                let _ = fs::create_dir_all(p);
            }
            let _ = fs::write(&bak, md.as_bytes());
        }
    }
    Ok(md)
}

fn read_local_store(primary: &PathBuf, author: &str) -> (TicketStorePayload, bool) {
    let content_opt = if primary.exists() {
        fs::read_to_string(primary).ok()
    } else if let Some(bak) = backup_tickets_path().filter(|p| p.exists()) {
        fs::read_to_string(bak).ok()
    } else {
        None
    };
    match content_opt {
        Some(text) => parse_tickets_markdown(&text, author),
        None => (TicketStorePayload::default(), false),
    }
}

fn fetch_remote_tickets(repo: &Path, author: &str) -> Result<(Option<String>, TicketStorePayload, String), String> {
    let fetch_out = run_git_with_stdin(repo, &["fetch", "origin", TICKETS_BRANCH, "--quiet"], None)?;
    if !fetch_out.status.success() {
        let err_txt = String::from_utf8_lossy(&fetch_out.stderr).trim().to_string();
        let low = err_txt.to_ascii_lowercase();
        if low.contains("couldn't find remote ref") || low.contains("no such ref") {
            return Ok((None, TicketStorePayload::default(), String::new()));
        }
        return Err(if err_txt.is_empty() {
            "No se pudo conectar con GitHub para leer tickets.".to_string()
        } else {
            err_txt
        });
    }

    let rev_out = run_git_with_stdin(repo, &["rev-parse", "FETCH_HEAD"], None)?;
    if !rev_out.status.success() {
        return Ok((None, TicketStorePayload::default(), String::new()));
    }
    let parent_sha = String::from_utf8_lossy(&rev_out.stdout).trim().to_string();
    if parent_sha.is_empty() {
        return Ok((None, TicketStorePayload::default(), String::new()));
    }

    let show_out = run_git_with_stdin(
        repo,
        &["show", &format!("{parent_sha}:TICKETS.md")],
        None,
    )?;
    if !show_out.status.success() {
        return Ok((Some(parent_sha), TicketStorePayload::default(), String::new()));
    }
    let remote_text = String::from_utf8_lossy(&show_out.stdout).to_string();
    let (parsed, _) = parse_tickets_markdown(&remote_text, author);
    Ok((Some(parent_sha), parsed, remote_text))
}

fn push_tickets_commit(
    repo: &Path,
    parent_sha: Option<&str>,
    md_content: &str,
    author: &str,
) -> Result<(), String> {
    let hash_out = run_git_with_stdin(
        repo,
        &["hash-object", "-w", "--stdin"],
        Some(md_content.as_bytes()),
    )?;
    if !hash_out.status.success() {
        return Err(String::from_utf8_lossy(&hash_out.stderr).trim().to_string());
    }
    let blob_sha = String::from_utf8_lossy(&hash_out.stdout).trim().to_string();

    let tree_entry = format!("100644 blob {blob_sha}\tTICKETS.md\n");
    let tree_out = run_git_with_stdin(repo, &["mktree"], Some(tree_entry.as_bytes()))?;
    if !tree_out.status.success() {
        return Err(String::from_utf8_lossy(&tree_out.stderr).trim().to_string());
    }
    let tree_sha = String::from_utf8_lossy(&tree_out.stdout).trim().to_string();

    let msg = format!("tickets: sync ({author})");
    let mut commit_args = vec!["commit-tree", &tree_sha];
    if let Some(p) = parent_sha {
        commit_args.push("-p");
        commit_args.push(p);
    }
    commit_args.push("-m");
    commit_args.push(&msg);

    let commit_out = run_git_with_stdin(repo, &commit_args, None)?;
    if !commit_out.status.success() {
        return Err(String::from_utf8_lossy(&commit_out.stderr).trim().to_string());
    }
    let commit_sha = String::from_utf8_lossy(&commit_out.stdout).trim().to_string();

    let refspec = format!("{commit_sha}:refs/heads/{TICKETS_BRANCH}");
    let push_out = run_git_with_stdin(repo, &["push", "origin", &refspec, "--quiet"], None)?;
    if !push_out.status.success() {
        let err = String::from_utf8_lossy(&push_out.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "No se pudo subir tickets a GitHub.".to_string()
        } else {
            err
        });
    }
    Ok(())
}

fn sync_with_github(primary: &PathBuf, author: &str) -> (TicketStorePayload, bool, String) {
    let Some(repo) = find_project_root().filter(|r| r.join(".git").exists()) else {
        let (local, _) = read_local_store(primary, author);
        return (
            local,
            false,
            "Solo local (no se detectó repositorio GitHub)".to_string(),
        );
    };

    for attempt in 0..2 {
        let (local, _) = read_local_store(primary, author);
        let (parent_sha, remote, remote_raw) = match fetch_remote_tickets(&repo, author) {
            Ok(v) => v,
            Err(err) => {
                return (
                    local,
                    false,
                    format!("Modo local (sin conexión a GitHub: {err})"),
                );
            }
        };

        let merged = merge_ticket_stores(local, remote);
        let Ok(merged_md) = write_tickets_files(primary, &merged) else {
            return (merged, false, "Error escribiendo TICKETS.md".to_string());
        };

        if parent_sha.is_some() && remote_raw == merged_md {
            return (
                merged,
                true,
                "Sincronizado con GitHub (rama tickets)".to_string(),
            );
        }

        match push_tickets_commit(&repo, parent_sha.as_deref(), &merged_md, author) {
            Ok(()) => {
                return (
                    merged,
                    true,
                    "Sincronizado con GitHub (rama tickets)".to_string(),
                );
            }
            Err(err) => {
                if attempt == 0 {
                    continue;
                }
                return (
                    merged,
                    false,
                    format!("Guardado local; error al subir a GitHub: {err}"),
                );
            }
        }
    }

    let (local, _) = read_local_store(primary, author);
    (local, false, "Sincronización pendiente".to_string())
}

#[tauri::command]
pub fn tickets_list() -> Result<TicketsResponse, String> {
    let primary = primary_tickets_path();
    let repo_opt = find_project_root().filter(|r| r.join(".git").exists());
    let author = detect_author_name(repo_opt.as_deref());
    let (mut store, changed_by_md) = read_local_store(&primary, &author);
    store.items.sort_by(|a, b| {
        let a_res = a.status == "resolved";
        let b_res = b.status == "resolved";
        a_res
            .cmp(&b_res)
            .then_with(|| b.updated_at_ms.cmp(&a.updated_at_ms))
    });
    if changed_by_md || !primary.exists() {
        let _ = write_tickets_files(&primary, &store);
    }
    let contributors = collect_git_contributors(repo_opt.as_deref(), &author, &store.items);
    Ok(TicketsResponse {
        file_path: primary.to_string_lossy().to_string(),
        author_name: author,
        remote_synced: false,
        remote_status: "Listo · pulsa Sincronizar para traer tickets del equipo".to_string(),
        items: store.items,
        contributors,
    })
}

#[tauri::command]
pub async fn tickets_sync() -> Result<TicketsResponse, String> {
    tokio::task::spawn_blocking(|| {
        let primary = primary_tickets_path();
        let repo_opt = find_project_root().filter(|r| r.join(".git").exists());
        let author = detect_author_name(repo_opt.as_deref());
        let (merged, synced, status_msg) = sync_with_github(&primary, &author);
        let contributors = collect_git_contributors(repo_opt.as_deref(), &author, &merged.items);
        Ok(TicketsResponse {
            file_path: primary.to_string_lossy().to_string(),
            author_name: author,
            remote_synced: synced,
            remote_status: status_msg,
            items: merged.items,
            contributors,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn tickets_save(
    items: Vec<TicketItem>,
    deleted_ids: Option<Vec<String>>,
) -> Result<TicketsResponse, String> {
    tokio::task::spawn_blocking(move || {
        let primary = primary_tickets_path();
        let repo_opt = find_project_root().filter(|r| r.join(".git").exists());
        let author = detect_author_name(repo_opt.as_deref());
        let (existing_local, _) = read_local_store(&primary, &author);
        let now_ms = now_unix_ms();

        let mut clean_list = Vec::with_capacity(items.len().min(300));
        let mut seen = HashSet::new();
        for (idx, mut raw) in items.into_iter().take(300).enumerate() {
            if raw.updated_at_ms == 0 {
                raw.updated_at_ms = now_ms;
            }
            if let Some(clean) = sanitize_ticket(raw, idx + 1, &author) {
                if seen.insert(clean.id.clone()) {
                    clean_list.push(clean);
                }
            }
        }

        let mut del_map: HashMap<String, u64> = existing_local
            .deleted
            .into_iter()
            .map(|d| (d.id, d.deleted_at_ms))
            .collect();
        if let Some(del_list) = deleted_ids {
            for id in del_list {
                let clean_id = id.trim().to_string();
                if !clean_id.is_empty() {
                    del_map.insert(clean_id, now_ms);
                }
            }
        }
        let deleted: Vec<TicketTombstone> = del_map
            .into_iter()
            .map(|(id, deleted_at_ms)| TicketTombstone { id, deleted_at_ms })
            .collect();

        let local_store = TicketStorePayload {
            items: clean_list,
            deleted,
        };
        let _ = write_tickets_files(&primary, &local_store);
        let (merged, synced, status_msg) = sync_with_github(&primary, &author);
        let contributors = collect_git_contributors(repo_opt.as_deref(), &author, &merged.items);
        Ok(TicketsResponse {
            file_path: primary.to_string_lossy().to_string(),
            author_name: author,
            remote_synced: synced,
            remote_status: status_msg,
            items: merged.items,
            contributors,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_tickets_markdown_roundtrip_and_checkbox_sync() {
        let sample = vec![
            TicketItem {
                id: "T-1".into(),
                title: "Directos de YouTube no cargaban".into(),
                description: "Al abrir un stream en vivo quedaba cargando.".into(),
                kind: "bug".into(),
                platform: "YouTube".into(),
                priority: "high".into(),
                status: "pending".into(),
                author: "Pablo".into(),
                assignee: "Pablo Carrasco".into(),
                created_at: "2026-12-10 01:05".into(),
                resolved_at: String::new(),
                updated_at_ms: 1000,
            },
            TicketItem {
                id: "T-2".into(),
                title: "Agregar barra de tiempo en directos".into(),
                description: "Mostrar duración y DVR en streams.".into(),
                kind: "feature".into(),
                platform: "General".into(),
                priority: "normal".into(),
                status: "resolved".into(),
                author: "Benjamin".into(),
                assignee: String::new(),
                created_at: "2026-12-10 01:06".into(),
                resolved_at: "2026-12-10 01:10".into(),
                updated_at_ms: 2000,
            },
        ];

        let md = render_tickets_markdown(&sample, &[]);
        assert!(md.contains("### - [ ] #T-1"));
        assert!(md.contains("### - [x] #T-2"));
        assert!(md.contains("**Autor:** Pablo"));
        assert!(md.contains("**Responsable:** Pablo Carrasco"));
        assert!(md.contains("**Autor:** Benjamin"));

        let (parsed, changed) = parse_tickets_markdown(&md, "Equipo");
        assert!(!changed);
        assert_eq!(parsed.items.len(), 2);
        assert_eq!(parsed.items[0].status, "pending");
        assert_eq!(parsed.items[0].assignee, "Pablo Carrasco");
        assert_eq!(parsed.items[1].status, "resolved");

        // Simulate Antigravity checking off #T-1 in Markdown directly
        let edited_md = md.replace("### - [ ] #T-1", "### - [x] #T-1");
        let (synced, changed2) = parse_tickets_markdown(&edited_md, "Equipo");
        assert!(changed2);
        assert_eq!(synced.items[0].status, "resolved");
    }

    #[test]
    fn test_tickets_team_merge_and_tombstone() {
        let local = TicketStorePayload {
            items: vec![
                TicketItem {
                    id: "T-PABLO-1".into(),
                    title: "Bug de Pablo".into(),
                    description: String::new(),
                    kind: "bug".into(),
                    platform: "Kick".into(),
                    priority: "high".into(),
                    status: "pending".into(),
                    author: "Pablo".into(),
                    assignee: String::new(),
                    created_at: "2026-12-10 01:20".into(),
                    resolved_at: String::new(),
                    updated_at_ms: 5000,
                },
                TicketItem {
                    id: "T-OLD".into(),
                    title: "Viejo".into(),
                    description: String::new(),
                    kind: "bug".into(),
                    platform: "General".into(),
                    priority: "low".into(),
                    status: "pending".into(),
                    author: "Pablo".into(),
                    assignee: String::new(),
                    created_at: "2026-12-10 01:00".into(),
                    resolved_at: String::new(),
                    updated_at_ms: 1000,
                },
            ],
            deleted: vec![],
        };
        let remote = TicketStorePayload {
            items: vec![TicketItem {
                id: "T-BENJA-1".into(),
                title: "Mejora de Benjamin".into(),
                description: String::new(),
                kind: "feature".into(),
                platform: "YouTube".into(),
                priority: "normal".into(),
                status: "pending".into(),
                author: "Benjamin".into(),
                assignee: String::new(),
                created_at: "2026-12-10 01:21".into(),
                resolved_at: String::new(),
                updated_at_ms: 6000,
            }],
            deleted: vec![TicketTombstone {
                id: "T-OLD".into(),
                deleted_at_ms: 4000,
            }],
        };

        let merged = merge_ticket_stores(local, remote);
        assert_eq!(merged.items.len(), 2);
        assert!(merged.items.iter().any(|t| t.id == "T-PABLO-1"));
        assert!(merged.items.iter().any(|t| t.id == "T-BENJA-1"));
        assert!(!merged.items.iter().any(|t| t.id == "T-OLD"));
    }
}
