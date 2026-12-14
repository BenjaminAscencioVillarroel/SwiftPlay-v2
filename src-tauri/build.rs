use std::process::Command;

fn run_trimmed(cmd: &str, args: &[&str]) -> Option<String> {
    let out = Command::new(cmd).args(args).output().ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

fn current_hhmm() -> String {
    #[cfg(target_os = "windows")]
    if let Some(t) = run_trimmed("powershell.exe", &["-NoProfile", "-Command", "Get-Date -Format 'HH:mm'"]) {
        return t;
    }
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mins_today = (secs / 60) % 1440;
    format!("{:02}:{:02}", mins_today / 60, mins_today % 60)
}

fn fnv1a_update(mut h: u64, bytes: &[u8]) -> u64 {
    const PRIME: u64 = 0x0000_0100_0000_01b3;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(PRIME);
    }
    h
}

fn collect_hash_files(root: &std::path::Path, dir: &std::path::Path, out: &mut Vec<(String, std::path::PathBuf)>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for ent in entries.flatten() {
        let p = ent.path();
        if p.is_dir() {
            collect_hash_files(root, &p, out);
        } else if p.is_file() {
            if let Ok(rel) = p.strip_prefix(root) {
                let norm = rel.to_string_lossy().replace('\\', "/");
                out.push((norm, p));
            }
        }
    }
}

fn compute_source_tree_hash(repo_root: &std::path::Path) -> String {
    let mut files: Vec<(String, std::path::PathBuf)> = Vec::new();
    collect_hash_files(repo_root, &repo_root.join("ui"), &mut files);
    collect_hash_files(repo_root, &repo_root.join("src-tauri").join("src"), &mut files);
    for rel in [
        "src-tauri/Cargo.toml",
        "src-tauri/tauri.conf.json",
        "src-tauri/build.rs",
    ] {
        let p = repo_root.join(rel);
        if p.is_file() {
            files.push((rel.to_string(), p));
        }
    }
    files.sort_by(|a, b| a.0.cmp(&b.0));
    files.dedup_by(|a, b| a.0 == b.0);

    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for (rel, path) in files {
        h = fnv1a_update(h, rel.as_bytes());
        h = fnv1a_update(h, &[0]);
        if let Ok(bytes) = std::fs::read(&path) {
            h = fnv1a_update(h, &bytes);
        }
        h = fnv1a_update(h, &[0xff]);
    }
    format!("{h:016x}")
}

fn main() {
    let sha = run_trimmed("git", &["rev-parse", "--short", "HEAD"]).unwrap_or_else(|| "dev".to_string());
    let branch = run_trimmed("git", &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap_or_else(|| "local".to_string());
    let hhmm = current_hhmm();
    let pkg_ver = env!("CARGO_PKG_VERSION");
    let build_tag = format!("v{pkg_ver} · {sha} · {hhmm}");
    let src_hash = compute_source_tree_hash(std::path::Path::new(".."));

    println!("cargo:rustc-env=SP_GIT_SHA={sha}");
    println!("cargo:rustc-env=SP_BUILD_TAG={build_tag}");
    println!("cargo:rustc-env=SP_GIT_BRANCH={branch}");
    println!("cargo:rustc-env=SP_SOURCE_HASH={src_hash}");
    println!("cargo:rerun-if-changed=src");
    println!("cargo:rerun-if-changed=../ui");
    println!("cargo:rerun-if-changed=Cargo.toml");
    println!("cargo:rerun-if-changed=tauri.conf.json");
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=../.git/HEAD");
    if std::path::Path::new("../.git/packed-refs").exists() {
        println!("cargo:rerun-if-changed=../.git/packed-refs");
    }
    if branch != "local" && branch != "HEAD" {
        let ref_rel = format!("../.git/refs/heads/{branch}");
        if std::path::Path::new(&ref_rel).exists() {
            println!("cargo:rerun-if-changed={ref_rel}");
        }
    }

    tauri_build::build()
}
