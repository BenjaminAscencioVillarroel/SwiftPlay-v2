use tauri::{AppHandle, Manager};

#[cfg(target_os = "windows")]
pub fn ensure_child_zorder(parent_hwnd: isize) {
    if parent_hwnd == 0 {
        return;
    }
    #[repr(C)]
    #[derive(Default)]
    struct RectW {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }
    const GWL_STYLE: i32 = -16;
    const WS_CLIPSIBLINGS: i32 = 0x04000000;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;

    #[link(name = "user32")]
    extern "system" {
        fn FindWindowExW(
            parent: isize,
            child_after: isize,
            class_name: *const u16,
            window_name: *const u16,
        ) -> isize;
        fn GetWindowLongW(hwnd: isize, n_index: i32) -> i32;
        fn SetWindowLongW(hwnd: isize, n_index: i32, dw_new_long: i32) -> i32;
        fn IsWindowVisible(hwnd: isize) -> i32;
        fn GetClientRect(hwnd: isize, rect: *mut RectW) -> i32;
        fn SetWindowPos(
            hwnd: isize,
            insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
    }

    let mut class_utf16: Vec<u16> = "WRY_WEBVIEW".encode_utf16().collect();
    class_utf16.push(0);

    unsafe {
        let mut p_rect = RectW::default();
        GetClientRect(parent_hwnd, &mut p_rect);
        let p_w = p_rect.right - p_rect.left;
        let p_h = p_rect.bottom - p_rect.top;

        let mut cur = FindWindowExW(parent_hwnd, 0, class_utf16.as_ptr(), std::ptr::null());
        let mut child_to_raise: isize = 0;
        while cur != 0 {
            let st = GetWindowLongW(cur, GWL_STYLE);
            if (st & WS_CLIPSIBLINGS) == 0 {
                SetWindowLongW(cur, GWL_STYLE, st | WS_CLIPSIBLINGS);
                SetWindowPos(
                    cur,
                    0,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
            let mut c_rect = RectW::default();
            if IsWindowVisible(cur) != 0 && GetClientRect(cur, &mut c_rect) != 0 {
                let c_w = c_rect.right - c_rect.left;
                let c_h = c_rect.bottom - c_rect.top;
                if c_w < p_w || c_h < p_h {
                    child_to_raise = cur;
                }
            }
            cur = FindWindowExW(parent_hwnd, cur, class_utf16.as_ptr(), std::ptr::null());
        }
        if child_to_raise != 0 {
            SetWindowPos(
                child_to_raise,
                0,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn ensure_child_zorder(_parent_hwnd: isize) {}

pub fn sync_zorder_for_app(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    if let Some(win) = app.get_window("main") {
        if let Ok(hwnd) = win.hwnd() {
            let hwnd_val = hwnd.0 as isize;
            let _ = win.run_on_main_thread(move || {
                ensure_child_zorder(hwnd_val);
            });
        }
    }
}

#[cfg(target_os = "windows")]
pub fn set_webview_memory_low(wv: &tauri::Webview, low: bool) {
    let _ = wv.with_webview(move |pw| {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL,
        };
        use windows_core::Interface;
        unsafe {
            if let Ok(core) = pw.controller().CoreWebView2() {
                if let Ok(wv19) = core.cast::<ICoreWebView2_19>() {
                    let lvl = COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL(if low { 1 } else { 0 });
                    let _ = wv19.SetMemoryUsageTargetLevel(lvl);
                }
            }
        }
    });
}

#[cfg(not(target_os = "windows"))]
pub fn set_webview_memory_low(_wv: &tauri::Webview, _low: bool) {}
