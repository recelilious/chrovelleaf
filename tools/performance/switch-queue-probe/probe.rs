use std::cell::Cell;
use std::fs::File;
use std::io::{self, BufWriter, Write};
use std::path::Path;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicUsize, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Duration;

const MAX_TICKS: usize = 360;
const CAPACITY: usize = 16_384;
const STATUS_INFO_LENGTH_MISMATCH: i32 = 0xc0000004_u32 as i32;
static ENABLED: AtomicBool = AtomicBool::new(false);
static STOP: AtomicBool = AtomicBool::new(false);
static FREQUENCY: AtomicI64 = AtomicI64::new(0);
static POSTED: [AtomicI64; MAX_TICKS + 1] = [const { AtomicI64::new(0) }; MAX_TICKS + 1];
static CALLBACK: AtomicUsize = AtomicUsize::new(0);
static COMMITTED: AtomicUsize = AtomicUsize::new(0);
static RECORDS: Mutex<Vec<Sample>> = Mutex::new(Vec::new());
static DROPPED: AtomicUsize = AtomicUsize::new(0);
thread_local! { static TAG: Cell<usize> = const { Cell::new(0) }; }

#[link(name = "kernel32")]
unsafe extern "system" {
    fn QueryPerformanceCounter(value: *mut i64) -> i32;
    fn QueryPerformanceFrequency(value: *mut i64) -> i32;
    fn GetCurrentProcessId() -> u32;
    fn GetCurrentThreadId() -> u32;
    fn GetCurrentThread() -> isize;
    fn OpenThread(access: u32, inherit: i32, thread: u32) -> isize;
    fn CloseHandle(handle: isize) -> i32;
    fn QueryThreadCycleTime(thread: isize, cycles: *mut u64) -> i32;
}

#[link(name = "ntdll")]
unsafe extern "system" {
    fn NtQuerySystemInformation(class: u32, buffer: *mut u8, size: u32, used: *mut u32) -> i32;
}

fn qpc() -> i64 {
    let mut value = 0;
    assert_ne!(unsafe { QueryPerformanceCounter(&mut value) }, 0);
    value
}

fn cycles(thread: isize) -> u64 {
    let mut value = 0;
    // Zero is treated as unavailable. The caller never converts cycles to elapsed time.
    unsafe { QueryThreadCycleTime(thread, &mut value) };
    value
}

struct Sample {
    stage: &'static str,
    tick: usize,
    tid: u32,
    from: i64,
    to: i64,
    first_cycle: u64,
    last_cycle: u64,
    detail: i64,
    extra: i64,
}

fn record(sample: Sample) {
    let mut rows = RECORDS.lock().unwrap();
    if rows.len() == CAPACITY {
        DROPPED.fetch_add(1, Ordering::Relaxed);
    } else {
        rows.push(sample);
    }
}

pub fn start() -> io::Result<Option<JoinHandle<()>>> {
    if std::env::var_os("CHROVELLEAF_SWITCH_QUEUE_TRACE").is_none() {
        return Ok(None);
    }
    let mut frequency = 0;
    if unsafe { QueryPerformanceFrequency(&mut frequency) } == 0 {
        return Err(io::Error::last_os_error());
    }
    FREQUENCY.store(frequency, Ordering::Relaxed);
    RECORDS.lock().unwrap().reserve_exact(CAPACITY);
    let pid = unsafe { GetCurrentProcessId() };
    let ui = unsafe { GetCurrentThreadId() };
    ENABLED.store(true, Ordering::Release);
    mark("header", 0, i64::from(pid), frequency);
    thread::Builder::new()
        .name("switch-ui-sampler".into())
        .spawn(move || sample_ui(pid, ui))
        .map(Some)
}

pub fn finish(worker: Option<JoinHandle<()>>, app_report: &Path) -> io::Result<()> {
    let Some(worker) = worker else { return Ok(()) };
    STOP.store(true, Ordering::Release);
    worker
        .join()
        .map_err(|_| io::Error::other("UI sampler panicked"))?;
    mark("dropped", 0, DROPPED.load(Ordering::Relaxed) as i64, 0);
    let mut output = BufWriter::new(File::create(app_report.with_extension("queue.tsv"))?);
    writeln!(
        output,
        "stage\ttick\ttid\tfrom\tto\tfirst_cycle\tlast_cycle\tdetail\textra"
    )?;
    for row in RECORDS.lock().unwrap().iter() {
        writeln!(
            output,
            "{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}",
            row.stage,
            row.tick,
            row.tid,
            row.from,
            row.to,
            row.first_cycle,
            row.last_cycle,
            row.detail,
            row.extra
        )?;
    }
    output.flush()
}

pub fn mark(stage: &'static str, tick: usize, detail: i64, extra: i64) {
    if ENABLED.load(Ordering::Acquire) {
        let now = qpc();
        record(Sample {
            stage,
            tick,
            tid: unsafe { GetCurrentThreadId() },
            from: now,
            to: now,
            first_cycle: 0,
            last_cycle: 0,
            detail,
            extra,
        });
    }
}

pub fn before_post(tick: usize, start: i64) {
    if ENABLED.load(Ordering::Acquire) {
        TAG.set(tick);
        POSTED[tick].store(start, Ordering::Release);
    }
}

pub fn tag() -> usize {
    TAG.get()
}

pub fn after_post(tick: usize) {
    if tag() == tick {
        mark("post_return", tick, 0, 0);
        TAG.set(0);
    }
}

pub fn callback(tick: usize) {
    if ENABLED.load(Ordering::Acquire) {
        CALLBACK.store(tick, Ordering::Release);
    }
}

pub fn committed(tick: usize) {
    if ENABLED.load(Ordering::Acquire) {
        COMMITTED.store(tick, Ordering::Relaxed);
    }
}

pub struct Span(Option<Sample>);

pub fn span(stage: &'static str, detail: i64) -> Span {
    Span(ENABLED.load(Ordering::Acquire).then(|| Sample {
        stage,
        tick: COMMITTED.load(Ordering::Relaxed),
        tid: unsafe { GetCurrentThreadId() },
        from: qpc(),
        to: 0,
        first_cycle: cycles(unsafe { GetCurrentThread() }),
        last_cycle: 0,
        detail,
        extra: 0,
    }))
}

impl Drop for Span {
    fn drop(&mut self) {
        if let Some(mut row) = self.0.take() {
            row.last_cycle = cycles(unsafe { GetCurrentThread() });
            row.to = qpc();
            record(row);
        }
    }
}

fn sample_ui(pid: u32, tid: u32) {
    const THREAD_QUERY_LIMITED_INFORMATION: u32 = 0x0800;
    let handle = unsafe { OpenThread(THREAD_QUERY_LIMITED_INFORMATION, 0, tid) };
    if handle == 0 {
        mark(
            "sample_error",
            0,
            i64::from(io::Error::last_os_error().raw_os_error().unwrap_or(-1)),
            0,
        );
        return;
    }
    let mut buffer = Vec::new();
    let threshold = FREQUENCY.load(Ordering::Relaxed) * 12 / 1000;
    while !STOP.load(Ordering::Acquire) {
        let next = CALLBACK.load(Ordering::Acquire) + 1;
        if let Some(posted) = POSTED
            .get(next)
            .map(|value| value.load(Ordering::Acquire))
            .filter(|n| *n > 0)
        {
            let from = qpc();
            let first_cycle = cycles(handle);
            let (detail, extra) = if from - posted >= threshold {
                match thread_state(&mut buffer, pid as usize, tid as usize) {
                    Ok((state, wait)) => (i64::from(state), i64::from(wait)),
                    Err(status) => (-2, i64::from(status)),
                }
            } else {
                (-1, 0)
            };
            let last_cycle = cycles(handle);
            let to = qpc();
            record(Sample {
                stage: "sample",
                tick: next,
                tid,
                from,
                to,
                first_cycle,
                last_cycle,
                detail,
                extra,
            });
        }
        thread::sleep(Duration::from_millis(2));
    }
    unsafe { CloseHandle(handle) };
}

// The Windows SDK winternl.h layout for the 64-bit process and thread records.
// Parse only the fields used here, in owned storage bounded by the returned length.
fn thread_state(buffer: &mut Vec<u64>, pid: usize, tid: usize) -> Result<(u32, u32), i32> {
    const PROCESS_SIZE: usize = 256;
    const THREAD_SIZE: usize = 80;
    if buffer.is_empty() {
        buffer.resize(2 * 1024 * 1024 / 8, 0);
    }
    let used = loop {
        let mut used = 0_u32;
        // SystemProcessInformation writes at most the supplied buffer length.
        let size = buffer.len() * 8;
        let status = unsafe {
            NtQuerySystemInformation(5, buffer.as_mut_ptr().cast(), size as u32, &mut used)
        };
        if status == STATUS_INFO_LENGTH_MISMATCH && size < 32 * 1024 * 1024 {
            buffer.resize(
                (buffer.len() * 2)
                    .max((used as usize).div_ceil(8))
                    .min(32 * 1024 * 1024 / 8),
                0,
            );
        } else if status < 0 {
            return Err(status);
        } else {
            break used as usize;
        }
    };
    if used > buffer.len() * 8 {
        return Err(-1);
    }
    // The buffer contains initialized, aligned storage and remains alive for the byte view.
    let mut process = unsafe { std::slice::from_raw_parts(buffer.as_ptr().cast::<u8>(), used) };
    let u32_at =
        |row: &[u8], offset| u32::from_ne_bytes(row[offset..offset + 4].try_into().unwrap());
    let id_at =
        |row: &[u8], offset| usize::from_ne_bytes(row[offset..offset + 8].try_into().unwrap());
    while process.len() >= PROCESS_SIZE {
        let next = u32_at(process, 0) as usize;
        if id_at(process, 80) == pid {
            let end = if next == 0 { process.len() } else { next };
            let threads = process.get(PROCESS_SIZE..end).ok_or(-1)?;
            return threads
                .chunks_exact(THREAD_SIZE)
                .take(u32_at(process, 4) as usize)
                .find(|row| id_at(row, 48) == tid)
                .map(|row| (u32_at(row, 68), u32_at(row, 72)))
                .ok_or(-1);
        }
        if next < PROCESS_SIZE {
            break;
        }
        process = process.get(next..).ok_or(-1)?;
    }
    Err(-1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn own_thread_has_a_visible_system_state_and_cycle_counter() {
        let (arrived, ready) = std::sync::mpsc::channel();
        let (release, wait) = std::sync::mpsc::channel();
        let worker = thread::spawn(move || {
            let tid = unsafe { GetCurrentThreadId() };
            let current = unsafe { GetCurrentThread() };
            let begin = cycles(current);
            let start = std::time::Instant::now();
            while start.elapsed() < Duration::from_millis(10) {
                std::hint::spin_loop();
            }
            arrived.send((tid, begin, cycles(current))).unwrap();
            wait.recv().unwrap();
        });
        let (tid, start, end) = ready.recv().unwrap();
        assert!(end > start);
        let mut buffer = Vec::new();
        let pid = unsafe { GetCurrentProcessId() };
        let waiting = (0..20).any(|_| {
            thread::sleep(Duration::from_millis(2));
            thread_state(&mut buffer, pid as usize, tid as usize)
                .unwrap()
                .0
                == 5
        });
        release.send(()).unwrap();
        worker.join().unwrap();
        assert!(waiting, "the waiting test thread was never sampled");
    }
}
