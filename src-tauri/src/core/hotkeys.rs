use crate::core::storage::GlobalHotkeysConfig;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedHotkey {
    pub mods: u32,
    pub vk: u32,
    pub mouse_btn: u8,
}

const MOD_ALT: u32 = 0x0001;
const MOD_CONTROL: u32 = 0x0002;
const MOD_SHIFT: u32 = 0x0004;
const MOD_WIN: u32 = 0x0008;
const MOD_NOREPEAT: u32 = 0x4000;

pub fn parse_hotkey(spec: &str) -> Option<ParsedHotkey> {
    let trimmed = spec.trim();
    if trimmed.is_empty() {
        return None;
    }

    let mut mods: u32 = 0;
    let mut vk: u32 = 0;
    let mut mouse_btn: u8 = 0;

    for raw_part in trimmed.split('+') {
        let p = raw_part.trim().to_ascii_lowercase();
        if p.is_empty() {
            continue;
        }
        match p.as_str() {
            "ctrl" | "control" => mods |= MOD_CONTROL,
            "alt" => mods |= MOD_ALT,
            "shift" => mods |= MOD_SHIFT,
            "win" | "meta" | "super" => mods |= MOD_WIN,
            "mouse3" | "mbutton" => mouse_btn = 3,
            "mouse4" | "xbutton1" => mouse_btn = 4,
            "mouse5" | "xbutton2" => mouse_btn = 5,
            "wheelup" | "mwheelup" | "scrollup" => mouse_btn = 6,
            "wheeldown" | "mwheeldown" | "scrolldown" => mouse_btn = 7,
            "space" | "espacio" => vk = 0x20,
            "tab" => vk = 0x09,
            "enter" | "return" => vk = 0x0D,
            "esc" | "escape" => vk = 0x1B,
            "backspace" => vk = 0x08,
            "insert" | "ins" => vk = 0x2D,
            "delete" | "del" | "supr" => vk = 0x2E,
            "home" | "inicio" => vk = 0x24,
            "end" | "fin" => vk = 0x23,
            "pageup" | "pgup" => vk = 0x21,
            "pagedown" | "pgdn" => vk = 0x22,
            "pause" | "pausa" => vk = 0x13,
            "capslock" => vk = 0x14,
            "up" | "arrowup" => vk = 0x26,
            "down" | "arrowdown" => vk = 0x28,
            "left" | "arrowleft" => vk = 0x25,
            "right" | "arrowright" => vk = 0x27,
            "mediaplaypause" => vk = 0xB3,
            "medianext" | "mediatracknext" => vk = 0xB0,
            "mediaprev" | "mediaprevious" | "mediatrackprevious" => vk = 0xB1,
            "mediastop" => vk = 0xB2,
            ";" | "semicolon" => vk = 0xBA,
            "=" | "equal" => vk = 0xBB,
            "," | "comma" => vk = 0xBC,
            "-" | "minus" => vk = 0xBD,
            "." | "period" => vk = 0xBE,
            "/" | "slash" => vk = 0xBF,
            "`" | "backquote" => vk = 0xC0,
            "[" | "bracketleft" => vk = 0xDB,
            "\\" | "backslash" => vk = 0xDC,
            "]" | "bracketright" => vk = 0xDD,
            "'" | "quote" => vk = 0xDE,
            _ => {
                if let Some(num) = p.strip_prefix("numpad") {
                    if let Ok(n) = num.parse::<u32>() {
                        if n <= 9 {
                            vk = 0x60 + n;
                        }
                    }
                } else if let Some(fnum) = p.strip_prefix('f') {
                    if let Ok(n) = fnum.parse::<u32>() {
                        if (1..=24).contains(&n) {
                            vk = 0x70 + (n - 1);
                        }
                    }
                } else if p.len() == 1 {
                    let b = p.as_bytes()[0];
                    if b.is_ascii_digit() {
                        vk = b as u32;
                    } else if b.is_ascii_lowercase() {
                        vk = b.to_ascii_uppercase() as u32;
                    }
                }
            }
        }
    }

    if mouse_btn == 0 && vk == 0 {
        return None;
    }

    Some(ParsedHotkey {
        mods,
        vk,
        mouse_btn,
    })
}

fn dispatch_action(app: &AppHandle, action: &'static str) {
    match action {
        "discord_mute" => crate::webviews::discord::toggle_discord_mute(app),
        "discord_deafen" => crate::webviews::discord::toggle_discord_deafen(app),
        "music_toggle" | "music_next" | "music_prev" | "vol_up" | "vol_down" => {
            let _ = app.emit(
                "global-hotkey",
                serde_json::json!({ "action": action }),
            );
        }
        _ => {}
    }
}

#[derive(Clone)]
struct MouseBinding {
    mods: u32,
    mouse_btn: u8,
    action: &'static str,
}

static HOOK_THREAD_ID: AtomicU32 = AtomicU32::new(0);
static ACTIVE_CFG: OnceLock<Mutex<GlobalHotkeysConfig>> = OnceLock::new();
static MOUSE_BINDINGS: OnceLock<Mutex<Vec<MouseBinding>>> = OnceLock::new();
static DISPATCH_TX: OnceLock<Mutex<Option<Sender<&'static str>>>> = OnceLock::new();

fn active_cfg_lock() -> &'static Mutex<GlobalHotkeysConfig> {
    ACTIVE_CFG.get_or_init(|| Mutex::new(GlobalHotkeysConfig::default()))
}

fn mouse_bindings_lock() -> &'static Mutex<Vec<MouseBinding>> {
    MOUSE_BINDINGS.get_or_init(|| Mutex::new(Vec::new()))
}

fn dispatch_tx_lock() -> &'static Mutex<Option<Sender<&'static str>>> {
    DISPATCH_TX.get_or_init(|| Mutex::new(None))
}

#[cfg(target_os = "windows")]
mod win_hk {
    use super::*;

    pub const WM_APP_RELOAD: u32 = 0x8001;
    pub const WM_QUIT: u32 = 0x0012;
    const WM_HOTKEY: u32 = 0x0312;
    const WH_MOUSE_LL: i32 = 14;
    const WM_MOUSEWHEEL: usize = 0x020A;
    const WM_MBUTTONDOWN: usize = 0x0207;
    const WM_XBUTTONDOWN: usize = 0x020B;

    #[repr(C)]
    #[derive(Default)]
    pub struct Point {
        pub x: i32,
        pub y: i32,
    }

    #[repr(C)]
    #[derive(Default)]
    pub struct Msg {
        pub hwnd: isize,
        pub message: u32,
        pub w_param: usize,
        pub l_param: isize,
        pub time: u32,
        pub pt: Point,
    }

    #[repr(C)]
    pub struct MsllHookStruct {
        pub pt: Point,
        pub mouse_data: u32,
        pub flags: u32,
        pub time: u32,
        pub dw_extra_info: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentThreadId() -> u32;
    }

    #[link(name = "user32")]
    extern "system" {
        fn RegisterHotKey(hwnd: isize, id: i32, fs_modifiers: u32, vk: u32) -> i32;
        fn UnregisterHotKey(hwnd: isize, id: i32) -> i32;
        fn GetMessageW(lp_msg: *mut Msg, hwnd: isize, min: u32, max: u32) -> i32;
        fn PostThreadMessageW(id_thread: u32, msg: u32, w_param: usize, l_param: isize) -> i32;
        fn SetWindowsHookExW(
            id_hook: i32,
            lpfn: Option<unsafe extern "system" fn(i32, usize, isize) -> isize>,
            hmod: isize,
            dw_thread_id: u32,
        ) -> isize;
        fn UnhookWindowsHookEx(hhk: isize) -> i32;
        fn CallNextHookEx(hhk: isize, n_code: i32, w_param: usize, l_param: isize) -> isize;
        fn GetAsyncKeyState(v_key: i32) -> i16;
    }

    fn current_mod_mask() -> u32 {
        let mut m = 0u32;
        unsafe {
            if (GetAsyncKeyState(0x12) as u16 & 0x8000) != 0 {
                m |= MOD_ALT;
            }
            if (GetAsyncKeyState(0x11) as u16 & 0x8000) != 0 {
                m |= MOD_CONTROL;
            }
            if (GetAsyncKeyState(0x10) as u16 & 0x8000) != 0 {
                m |= MOD_SHIFT;
            }
            if ((GetAsyncKeyState(0x5B) as u16 & 0x8000) != 0)
                || ((GetAsyncKeyState(0x5C) as u16 & 0x8000) != 0)
            {
                m |= MOD_WIN;
            }
        }
        m
    }

    unsafe extern "system" fn mouse_ll_proc(
        n_code: i32,
        w_param: usize,
        l_param: isize,
    ) -> isize {
        if n_code < 0
            || (w_param != WM_XBUTTONDOWN
                && w_param != WM_MBUTTONDOWN
                && w_param != WM_MOUSEWHEEL)
        {
            return CallNextHookEx(0, n_code, w_param, l_param);
        }

        let btn = if w_param == WM_MBUTTONDOWN {
            3u8
        } else if w_param == WM_MOUSEWHEEL {
            let info = &*(l_param as *const MsllHookStruct);
            let delta = ((info.mouse_data >> 16) as u16) as i16;
            if delta > 0 {
                6u8
            } else if delta < 0 {
                7u8
            } else {
                0u8
            }
        } else {
            let info = &*(l_param as *const MsllHookStruct);
            let xbtn = (info.mouse_data >> 16) & 0xffff;
            if xbtn == 1 {
                4u8
            } else if xbtn == 2 {
                5u8
            } else {
                0u8
            }
        };

        if btn != 0 {
            let cur_mods = current_mod_mask();
            let mut matched_action: Option<(&'static str, u32)> = None;
            if let Ok(guard) = mouse_bindings_lock().try_lock() {
                for b in guard.iter() {
                    if b.mouse_btn == btn && b.mods == cur_mods {
                        matched_action = Some((b.action, b.mods));
                        break;
                    }
                }
            }
            if let Some((act, b_mods)) = matched_action {
                if let Ok(tx_g) = dispatch_tx_lock().try_lock() {
                    if let Some(ref tx) = *tx_g {
                        let _ = tx.send(act);
                    }
                }
                if b_mods != 0 {
                    return 1;
                }
            }
        }

        CallNextHookEx(0, n_code, w_param, l_param)
    }

    fn apply_config(
        cfg: &GlobalHotkeysConfig,
        active_kb_ids: &mut Vec<(i32, &'static str)>,
        mouse_hook: &mut isize,
    ) {
        unsafe {
            for &(id, _) in active_kb_ids.iter() {
                UnregisterHotKey(0, id);
            }
            active_kb_ids.clear();

            if *mouse_hook != 0 {
                UnhookWindowsHookEx(*mouse_hook);
                *mouse_hook = 0;
            }
        }

        let specs: [(i32, &'static str, &str); 7] = [
            (1, "discord_mute", &cfg.discord_mute),
            (2, "discord_deafen", &cfg.discord_deafen),
            (3, "music_toggle", &cfg.music_toggle),
            (4, "music_next", &cfg.music_next),
            (5, "music_prev", &cfg.music_prev),
            (6, "vol_up", &cfg.vol_up),
            (7, "vol_down", &cfg.vol_down),
        ];

        let mut new_mouse = Vec::new();
        for (id, act, raw_spec) in specs {
            let Some(parsed) = parse_hotkey(raw_spec) else {
                continue;
            };
            if parsed.mouse_btn != 0 {
                new_mouse.push(MouseBinding {
                    mods: parsed.mods,
                    mouse_btn: parsed.mouse_btn,
                    action: act,
                });
            } else if parsed.vk != 0 {
                let ok = unsafe {
                    RegisterHotKey(0, id, parsed.mods | MOD_NOREPEAT, parsed.vk)
                };
                if ok != 0 {
                    active_kb_ids.push((id, act));
                } else {
                    eprintln!("[HOTKEY] No se pudo registrar {} ({})", raw_spec, act);
                }
            }
        }

        let need_mouse_hook = !new_mouse.is_empty();
        if let Ok(mut g) = mouse_bindings_lock().lock() {
            *g = new_mouse;
        }
        if need_mouse_hook {
            *mouse_hook = unsafe { SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_ll_proc), 0, 0) };
        }
    }

    pub fn spawn(app: AppHandle, initial: GlobalHotkeysConfig) {
        if HOOK_THREAD_ID.load(Ordering::Relaxed) != 0 {
            return;
        }
        if let Ok(mut g) = active_cfg_lock().lock() {
            *g = initial;
        }

        let (tx, rx) = mpsc::channel::<&'static str>();
        if let Ok(mut tg) = dispatch_tx_lock().lock() {
            *tg = Some(tx.clone());
        }

        let app_disp = app.clone();
        std::thread::Builder::new()
            .name("sp-hotkey-dispatch".to_string())
            .spawn(move || {
                while let Ok(action) = rx.recv() {
                    dispatch_action(&app_disp, action);
                }
            })
            .ok();

        std::thread::Builder::new()
            .name("sp-hotkey-loop".to_string())
            .spawn(move || {
                let tid = unsafe { GetCurrentThreadId() };
                HOOK_THREAD_ID.store(tid, Ordering::SeqCst);

                let mut active_kb: Vec<(i32, &'static str)> = Vec::new();
                let mut mouse_hook: isize = 0;

                let init_cfg = active_cfg_lock()
                    .lock()
                    .map(|g| g.clone())
                    .unwrap_or_default();
                apply_config(&init_cfg, &mut active_kb, &mut mouse_hook);

                let mut msg = Msg::default();
                loop {
                    let ret = unsafe { GetMessageW(&mut msg, 0, 0, 0) };
                    if ret <= 0 {
                        break;
                    }
                    if msg.message == WM_HOTKEY {
                        let id = msg.w_param as i32;
                        if let Some(&(_, act)) = active_kb.iter().find(|&&(kid, _)| kid == id) {
                            let _ = tx.send(act);
                        }
                    } else if msg.message == WM_APP_RELOAD {
                        let cfg = active_cfg_lock()
                            .lock()
                            .map(|g| g.clone())
                            .unwrap_or_default();
                        apply_config(&cfg, &mut active_kb, &mut mouse_hook);
                    }
                }

                unsafe {
                    for &(id, _) in active_kb.iter() {
                        UnregisterHotKey(0, id);
                    }
                    if mouse_hook != 0 {
                        UnhookWindowsHookEx(mouse_hook);
                    }
                }
                HOOK_THREAD_ID.store(0, Ordering::SeqCst);
            })
            .ok();
    }

    pub fn notify_reload() {
        let tid = HOOK_THREAD_ID.load(Ordering::SeqCst);
        if tid != 0 {
            unsafe {
                PostThreadMessageW(tid, WM_APP_RELOAD, 0, 0);
            }
        }
    }

    pub fn shutdown() {
        let tid = HOOK_THREAD_ID.load(Ordering::SeqCst);
        if tid != 0 {
            unsafe {
                PostThreadMessageW(tid, WM_QUIT, 0, 0);
            }
        }
    }
}

pub fn start_hotkeys(app: AppHandle, initial: GlobalHotkeysConfig) {
    #[cfg(target_os = "windows")]
    win_hk::spawn(app, initial);
    #[cfg(not(target_os = "windows"))]
    let _ = (app, initial);
}

pub fn shutdown_hotkeys() {
    #[cfg(target_os = "windows")]
    win_hk::shutdown();
}

#[tauri::command]
pub fn update_global_hotkeys(cfg: GlobalHotkeysConfig) -> Result<(), String> {
    if let Ok(mut g) = active_cfg_lock().lock() {
        *g = cfg;
    }
    #[cfg(target_os = "windows")]
    win_hk::notify_reload();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_hotkey_specs() {
        assert_eq!(
            parse_hotkey("Alt+1"),
            Some(ParsedHotkey {
                mods: MOD_ALT,
                vk: b'1' as u32,
                mouse_btn: 0
            })
        );
        assert_eq!(
            parse_hotkey("Alt+2"),
            Some(ParsedHotkey {
                mods: MOD_ALT,
                vk: b'2' as u32,
                mouse_btn: 0
            })
        );
        assert_eq!(
            parse_hotkey("Alt+3"),
            Some(ParsedHotkey {
                mods: MOD_ALT,
                vk: b'3' as u32,
                mouse_btn: 0
            })
        );
        assert_eq!(
            parse_hotkey("Alt+Mouse5"),
            Some(ParsedHotkey {
                mods: MOD_ALT,
                vk: 0,
                mouse_btn: 5
            })
        );
        assert_eq!(
            parse_hotkey("Alt+Mouse4"),
            Some(ParsedHotkey {
                mods: MOD_ALT,
                vk: 0,
                mouse_btn: 4
            })
        );
        assert_eq!(
            parse_hotkey("Alt+WheelUp"),
            Some(ParsedHotkey {
                mods: MOD_ALT,
                vk: 0,
                mouse_btn: 6
            })
        );
        assert_eq!(
            parse_hotkey("Alt+WheelDown"),
            Some(ParsedHotkey {
                mods: MOD_ALT,
                vk: 0,
                mouse_btn: 7
            })
        );
        assert_eq!(
            parse_hotkey("Ctrl+Shift+M"),
            Some(ParsedHotkey {
                mods: MOD_CONTROL | MOD_SHIFT,
                vk: b'M' as u32,
                mouse_btn: 0
            })
        );
        assert_eq!(
            parse_hotkey("F9"),
            Some(ParsedHotkey {
                mods: 0,
                vk: 0x78,
                mouse_btn: 0
            })
        );
        assert_eq!(parse_hotkey(""), None);
    }
}
