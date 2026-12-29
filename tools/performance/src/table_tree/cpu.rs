// SPDX-License-Identifier: Apache-2.0
//! Aligned counters for the window thread and the in-process DXGI sampler.
use super::presentation::CaptureJob;
use serde_json::{json, Value};
use std::{io, os::windows::io::AsRawHandle};
use windows_sys::Win32::{
    Foundation::{FILETIME, HANDLE},
    System::{
        Threading::{GetCurrentProcess, GetCurrentThread, GetThreadTimes},
        WindowsProgramming::{QueryProcessCycleTime, QueryThreadCycleTime},
    },
};

#[derive(Default)]
struct ThreadCpu {
    ticks: u64,
    cycles: u64,
}

impl ThreadCpu {
    fn read(worker: Option<&dyn AsRawHandle>) -> io::Result<Self> {
        let mut created = FILETIME::default();
        let mut exited = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        let mut cycles = 0;
        // SAFETY: the caller retains the join handle during both calls. The UI
        // path uses its own pseudo-handle. All output pointers remain valid.
        unsafe {
            let handle: HANDLE = match worker {
                Some(thread) => thread.as_raw_handle(),
                None => GetCurrentThread(),
            };
            if GetThreadTimes(handle, &mut created, &mut exited, &mut kernel, &mut user) == 0
                || QueryThreadCycleTime(handle, &mut cycles) == 0
            {
                return Err(io::Error::last_os_error());
            }
        }
        let ticks =
            |time: FILETIME| (u64::from(time.dwHighDateTime) << 32) | u64::from(time.dwLowDateTime);
        Ok(Self {
            ticks: ticks(kernel) + ticks(user),
            cycles,
        })
    }
}

pub(super) struct Start {
    ui: ThreadCpu,
    process_cycles: u64,
}

impl Start {
    pub(super) fn read() -> io::Result<Self> {
        let mut process_cycles = 0;
        // SAFETY: the pseudo-handle identifies this process and the counter is writable.
        if unsafe { QueryProcessCycleTime(GetCurrentProcess(), &mut process_cycles) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(Self {
            ui: ThreadCpu::read(None)?,
            process_cycles,
        })
    }

    pub(super) fn report(self, job: Option<&CaptureJob>) -> io::Result<Value> {
        let end = Self::read()?;
        // The worker was spawned after the start snapshot. Read its lifetime
        // counters here, before waiting for the extra DXGI collection tail.
        let sampler = match job {
            Some(Ok(worker)) => ThreadCpu::read(Some(worker))?,
            _ => ThreadCpu::default(),
        };
        Ok(json!({
            "status": "ok",
            "process_cycles": end.process_cycles - self.process_cycles,
            "ui_cycles": end.ui.cycles - self.ui.cycles,
            "ui_100ns": end.ui.ticks - self.ui.ticks,
            "sampler_cycles": sampler.cycles,
            "sampler_100ns": sampler.ticks,
        }))
    }
}
