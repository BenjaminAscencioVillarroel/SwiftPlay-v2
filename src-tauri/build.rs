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

fn main() {
    let sha = run_trimmed("git", &["rev-parse", "--short", "HEAD"]).unwrap_or_else(|| "dev".to_string());
    let branch = run_trimmed("git", &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap_or_else(|| "local".to_string());
    let hhmm = current_hhmm();
    let pkg_ver = env!("CARGO_PKG_VERSION");
    let build_tag = format!("v{pkg_ver} · {sha} · {hhmm}");

    println!("cargo:rustc-env=SP_BUILD_TAG={build_tag}");
    println!("cargo:rustc-env=SP_GIT_BRANCH={branch}");
    println!("cargo:rerun-if-changed=src");
    println!("cargo:rerun-if-changed=../ui");
    println!("cargo:rerun-if-changed=../.git/HEAD");

    tauri_build::build()
}
