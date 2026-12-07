use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct AppMetricsSnapshot {
    pub cpu_pct: f32,
    pub gpu_pct: f32,
    pub ram_real_mb: f32,
    pub ram_commit_mb: f32,
    pub proc_count: usize,
}

#[cfg(target_os = "windows")]
mod win_impl {
    use super::AppMetricsSnapshot;
    use std::collections::{HashMap, HashSet};
    use std::ffi::c_void;
    use std::mem::{size_of, zeroed};
    use std::sync::{Mutex, OnceLock};
    use std::time::Instant;

    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const PROCESS_SET_QUOTA: u32 = 0x0100;
    const PDH_FMT_DOUBLE: u32 = 0x0000_0200;
    const PDH_MORE_DATA: i32 = -2147481646i32; // 0x800007D2

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; 260],
    }

    #[repr(C)]
    struct ProcessMemoryCountersEx {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
        private_usage: usize,
    }

    #[repr(C)]
    struct SystemInfo {
        oem_id: u32,
        dw_page_size: u32,
        lp_min_addr: *mut c_void,
        lp_max_addr: *mut c_void,
        dw_active_proc_mask: usize,
        dw_number_of_processors: u32,
        dw_processor_type: u32,
        dw_allocation_granularity: u32,
        w_processor_level: u16,
        w_processor_revision: u16,
    }

    #[repr(C)]
    union PdhFmtValueUnion {
        long_value: i32,
        double_value: f64,
        large_value: i64,
    }

    #[repr(C)]
    struct PdhFmtCounterValue {
        c_status: u32,
        value: PdhFmtValueUnion,
    }

    #[repr(C)]
    struct PdhFmtCounterValueItemW {
        sz_name: *const u16,
        fmt_value: PdhFmtCounterValue,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcessId() -> u32;
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> isize;
        fn Process32FirstW(h_snapshot: isize, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: isize, lppe: *mut ProcessEntry32W) -> i32;
        fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> isize;
        fn CloseHandle(h_object: isize) -> i32;
        fn GetProcessTimes(
            h_process: isize,
            lp_creation_time: *mut u64,
            lp_exit_time: *mut u64,
            lp_kernel_time: *mut u64,
            lp_user_time: *mut u64,
        ) -> i32;
        fn GetSystemInfo(lp_system_info: *mut SystemInfo);
        fn K32GetProcessMemoryInfo(
            h_process: isize,
            ppsmem_counters: *mut ProcessMemoryCountersEx,
            cb: u32,
        ) -> i32;
        fn K32EmptyWorkingSet(h_process: isize) -> i32;
        fn LoadLibraryA(lp_lib_file_name: *const u8) -> isize;
        fn GetProcAddress(h_module: isize, lp_proc_name: *const u8) -> *const c_void;
    }

    type FnPdhOpenQueryW = unsafe extern "system" fn(*const u16, usize, *mut isize) -> i32;
    type FnPdhAddEnglishCounterW =
        unsafe extern "system" fn(isize, *const u16, usize, *mut isize) -> i32;
    type FnPdhCollectQueryData = unsafe extern "system" fn(isize) -> i32;
    type FnPdhGetFormattedCounterArrayW =
        unsafe extern "system" fn(isize, u32, *mut u32, *mut u32, *mut u8) -> i32;

    struct PdhState {
        query: isize,
        gpu_counter: isize,
        proc_id_counter: isize,
        proc_priv_ws_counter: isize,
        collect: FnPdhCollectQueryData,
        get_array: FnPdhGetFormattedCounterArrayW,
    }

    struct CpuState {
        last_time: Instant,
        per_pid_ticks: HashMap<u32, u64>,
        num_cpus: f64,
    }

    static CPU_TRACK: OnceLock<Mutex<CpuState>> = OnceLock::new();
    static PDH_TRACK: OnceLock<Mutex<Option<PdhState>>> = OnceLock::new();

    fn init_pdh() -> Option<PdhState> {
        unsafe {
            let hmod = LoadLibraryA(b"pdh.dll\0".as_ptr());
            if hmod == 0 {
                return None;
            }
            let p_open = GetProcAddress(hmod, b"PdhOpenQueryW\0".as_ptr());
            let p_add = GetProcAddress(hmod, b"PdhAddEnglishCounterW\0".as_ptr());
            let p_col = GetProcAddress(hmod, b"PdhCollectQueryData\0".as_ptr());
            let p_arr = GetProcAddress(hmod, b"PdhGetFormattedCounterArrayW\0".as_ptr());
            if p_open.is_null() || p_add.is_null() || p_col.is_null() || p_arr.is_null() {
                return None;
            }
            let open_q: FnPdhOpenQueryW = std::mem::transmute(p_open);
            let add_c: FnPdhAddEnglishCounterW = std::mem::transmute(p_add);
            let collect: FnPdhCollectQueryData = std::mem::transmute(p_col);
            let get_array: FnPdhGetFormattedCounterArrayW = std::mem::transmute(p_arr);

            let mut query: isize = 0;
            if open_q(std::ptr::null(), 0, &mut query) != 0 {
                return None;
            }
            let add_counter = |path: &str| -> isize {
                let mut path_w: Vec<u16> = path.encode_utf16().collect();
                path_w.push(0);
                let mut c: isize = 0;
                if add_c(query, path_w.as_ptr(), 0, &mut c) == 0 {
                    c
                } else {
                    0
                }
            };
            let gpu_counter = add_counter("\\GPU Engine(*)\\Utilization Percentage");
            let proc_id_counter = add_counter("\\Process(*)\\ID Process");
            let proc_priv_ws_counter = add_counter("\\Process(*)\\Working Set - Private");
            let _ = collect(query);
            Some(PdhState {
                query,
                gpu_counter,
                proc_id_counter,
                proc_priv_ws_counter,
                collect,
                get_array,
            })
        }
    }

    fn collect_app_pids() -> Vec<u32> {
        let root_pid = unsafe { GetCurrentProcessId() };
        let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if snap == -1 {
            return vec![root_pid];
        }
        let mut children_map: HashMap<u32, Vec<u32>> = HashMap::new();
        unsafe {
            let mut entry: ProcessEntry32W = zeroed();
            entry.dw_size = size_of::<ProcessEntry32W>() as u32;
            if Process32FirstW(snap, &mut entry) != 0 {
                loop {
                    children_map
                        .entry(entry.th32_parent_process_id)
                        .or_default()
                        .push(entry.th32_process_id);
                    if Process32NextW(snap, &mut entry) == 0 {
                        break;
                    }
                }
            }
            CloseHandle(snap);
        }

        let mut pids = Vec::new();
        let mut seen = HashSet::new();
        let mut stack = vec![root_pid];
        while let Some(pid) = stack.pop() {
            if !seen.insert(pid) {
                continue;
            }
            pids.push(pid);
            if let Some(ch) = children_map.get(&pid) {
                for &c in ch {
                    if c != 0 && !seen.contains(&c) {
                        stack.push(c);
                    }
                }
            }
        }
        pids
    }

    unsafe fn read_pdh_array<F>(
        pdh: &PdhState,
        counter: isize,
        min_val: f64,
        mut on_item: F,
    ) where
        F: FnMut(&[u16], f64),
    {
        if counter == 0 {
            return;
        }
        let mut buf_size: u32 = 0;
        let mut item_count: u32 = 0;
        let res = (pdh.get_array)(
            counter,
            PDH_FMT_DOUBLE,
            &mut buf_size,
            &mut item_count,
            std::ptr::null_mut(),
        );
        if (res != PDH_MORE_DATA && res != 0) || buf_size == 0 {
            return;
        }
        let mut buf = vec![0u8; buf_size as usize];
        if (pdh.get_array)(
            counter,
            PDH_FMT_DOUBLE,
            &mut buf_size,
            &mut item_count,
            buf.as_mut_ptr(),
        ) != 0
        {
            return;
        }
        let items = std::slice::from_raw_parts(
            buf.as_ptr() as *const PdhFmtCounterValueItemW,
            item_count as usize,
        );
        for item in items {
            if item.fmt_value.c_status != 0 && item.fmt_value.c_status != 1 {
                continue;
            }
            let v = item.fmt_value.value.double_value;
            if !v.is_finite() || v < min_val || item.sz_name.is_null() {
                continue;
            }
            let mut len = 0usize;
            while *item.sz_name.add(len) != 0 && len < 512 {
                len += 1;
            }
            on_item(std::slice::from_raw_parts(item.sz_name, len), v);
        }
    }

    fn utf16_starts_with_ascii_ci(slice: &[u16], prefix: &[u8]) -> bool {
        if slice.len() < prefix.len() {
            return false;
        }
        slice[..prefix.len()]
            .iter()
            .zip(prefix.iter())
            .all(|(&w, &b)| (w <= 0x7F) && (w as u8).to_ascii_lowercase() == b)
    }

    fn is_app_proc_instance(name_w: &[u16]) -> bool {
        utf16_starts_with_ascii_ci(name_w, b"swiftplay")
            || utf16_starts_with_ascii_ci(name_w, b"msedgewebview2")
            || utf16_starts_with_ascii_ci(name_w, b"python")
            || utf16_starts_with_ascii_ci(name_w, b"qjs")
    }

    fn sample_pdh_metrics(pids: &[u32]) -> (f32, Option<usize>) {
        let lock = PDH_TRACK.get_or_init(|| Mutex::new(init_pdh()));
        let Ok(guard) = lock.lock() else {
            return (0.0, None);
        };
        let Some(ref pdh) = *guard else {
            return (0.0, None);
        };

        let pid_set: HashSet<u32> = pids.iter().copied().collect();
        let needles: Vec<String> = pids.iter().map(|p| format!("pid_{p}_")).collect();

        unsafe {
            if (pdh.collect)(pdh.query) != 0 {
                return (0.0, None);
            }
            let mut engine_totals: HashMap<String, f64> = HashMap::new();
            read_pdh_array(pdh, pdh.gpu_counter, 0.01, |name_w, v| {
                let name = String::from_utf16_lossy(name_w);
                if needles.iter().any(|n| name.contains(n)) {
                    let eng_key = name
                        .find("_luid_")
                        .map(|idx| &name[idx..])
                        .unwrap_or(name.as_str())
                        .to_string();
                    *engine_totals.entry(eng_key).or_insert(0.0) += v;
                }
            });
            let gpu_max = engine_totals.values().copied().fold(0.0f64, f64::max);

            let mut inst_to_pid: HashMap<String, u32> = HashMap::with_capacity(pids.len() * 2);
            read_pdh_array(pdh, pdh.proc_id_counter, 1.0, |name_w, v| {
                if !is_app_proc_instance(name_w) {
                    return;
                }
                let pid = v.round() as u32;
                if pid_set.contains(&pid) {
                    inst_to_pid.insert(String::from_utf16_lossy(name_w), pid);
                }
            });

            let mut priv_ws_bytes = 0usize;
            let mut found_ws = false;
            if !inst_to_pid.is_empty() {
                read_pdh_array(pdh, pdh.proc_priv_ws_counter, 0.0, |name_w, v| {
                    if !is_app_proc_instance(name_w) {
                        return;
                    }
                    let name = String::from_utf16_lossy(name_w);
                    if inst_to_pid.contains_key(&name) {
                        found_ws = true;
                        priv_ws_bytes = priv_ws_bytes.saturating_add(v as usize);
                    }
                });
            }

            (
                gpu_max.min(100.0) as f32,
                if found_ws { Some(priv_ws_bytes) } else { None },
            )
        }
    }

    pub fn collect_metrics() -> AppMetricsSnapshot {
        let pids = collect_app_pids();
        let mut total_ws: usize = 0;
        let mut total_priv: usize = 0;
        let mut cur_ticks: HashMap<u32, u64> = HashMap::new();

        for &pid in &pids {
            unsafe {
                let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                if h == 0 {
                    continue;
                }
                let mut mem: ProcessMemoryCountersEx = zeroed();
                mem.cb = size_of::<ProcessMemoryCountersEx>() as u32;
                if K32GetProcessMemoryInfo(h, &mut mem, mem.cb) != 0 {
                    total_ws = total_ws.saturating_add(mem.working_set_size);
                    total_priv = total_priv.saturating_add(mem.private_usage);
                }
                let (mut ct, mut et, mut kt, mut ut) = (0u64, 0u64, 0u64, 0u64);
                if GetProcessTimes(h, &mut ct, &mut et, &mut kt, &mut ut) != 0 {
                    cur_ticks.insert(pid, kt.saturating_add(ut));
                }
                CloseHandle(h);
            }
        }

        let cpu_lock = CPU_TRACK.get_or_init(|| {
            let mut si: SystemInfo = unsafe { zeroed() };
            unsafe { GetSystemInfo(&mut si) };
            Mutex::new(CpuState {
                last_time: Instant::now(),
                per_pid_ticks: HashMap::new(),
                num_cpus: si.dw_number_of_processors.max(1) as f64,
            })
        });

        let cpu_pct = {
            let mut guard = cpu_lock.lock().unwrap();
            let now = Instant::now();
            let dt = now.duration_since(guard.last_time).as_secs_f64();
            let mut delta_ticks: u64 = 0;
            for (&pid, &ticks) in &cur_ticks {
                if let Some(&prev) = guard.per_pid_ticks.get(&pid) {
                    if ticks >= prev {
                        delta_ticks = delta_ticks.saturating_add(ticks - prev);
                    }
                }
            }
            guard.last_time = now;
            guard.per_pid_ticks = cur_ticks;
            if dt > 0.05 {
                let pct = (delta_ticks as f64 / (dt * 10_000_000.0 * guard.num_cpus)) * 100.0;
                pct.clamp(0.0, 100.0) as f32
            } else {
                0.0
            }
        };

        let (gpu_pct, pdh_priv_ws) = sample_pdh_metrics(&pids);
        let real_ws_bytes = pdh_priv_ws.unwrap_or(total_ws);
        let mb = 1024.0 * 1024.0;
        AppMetricsSnapshot {
            cpu_pct,
            gpu_pct,
            ram_real_mb: (real_ws_bytes as f64 / mb) as f32,
            ram_commit_mb: (total_priv as f64 / mb) as f32,
            proc_count: pids.len(),
        }
    }

    pub fn trim_process_tree_memory() {
        use std::sync::atomic::{AtomicU64, Ordering};
        static LAST_TRIM_MS: AtomicU64 = AtomicU64::new(0);
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let prev = LAST_TRIM_MS.load(Ordering::Relaxed);
        if now_ms.saturating_sub(prev) < 10_000 {
            return;
        }
        if LAST_TRIM_MS
            .compare_exchange(prev, now_ms, Ordering::SeqCst, Ordering::Relaxed)
            .is_err()
        {
            return;
        }
        let pids = collect_app_pids();
        for pid in pids {
            unsafe {
                let h = OpenProcess(PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                if h != 0 {
                    let _ = K32EmptyWorkingSet(h);
                    CloseHandle(h);
                }
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod win_impl {
    use super::AppMetricsSnapshot;
    pub fn collect_metrics() -> AppMetricsSnapshot {
        AppMetricsSnapshot {
            cpu_pct: 0.0,
            gpu_pct: 0.0,
            ram_real_mb: 0.0,
            ram_commit_mb: 0.0,
            proc_count: 1,
        }
    }
    pub fn trim_process_tree_memory() {}
}

pub fn collect_metrics() -> AppMetricsSnapshot {
    win_impl::collect_metrics()
}

pub fn trim_process_tree_memory() {
    win_impl::trim_process_tree_memory();
}

pub fn schedule_trim_memory_delayed(delay_ms: u64) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(delay_ms));
        trim_process_tree_memory();
    });
}
