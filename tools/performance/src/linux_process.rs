use std::fs;
use std::io;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};

#[derive(Serialize)]
pub(super) struct ProcessSnapshot {
    cpu_ticks: u64,
    resident_bytes: u64,
    virtual_bytes: u64,
}

fn positive_sysconf(parameter: libc::c_int) -> io::Result<u64> {
    // sysconf reads a kernel configuration value identified by the supplied constant.
    let value = unsafe { libc::sysconf(parameter) };
    if value > 0 {
        Ok(value as u64)
    } else {
        Err(io::Error::other("sysconf returned no positive value"))
    }
}

impl ProcessSnapshot {
    pub fn read() -> io::Result<Self> {
        let page_size = positive_sysconf(libc::_SC_PAGESIZE)?;
        let stat = fs::read_to_string("/proc/self/stat")?;
        Self::parse(&stat, page_size)
    }

    fn parse(stat: &str, page_size: u64) -> io::Result<Self> {
        // Field 2 is a parenthesized process name which can contain both
        // spaces and parentheses. Field 3 starts after its final parenthesis.
        let tail = stat.rsplit_once(')').map_or("", |(_, tail)| tail);
        let fields: Vec<_> = tail.split_whitespace().take(22).collect();
        let number = |field: usize| {
            fields
                .get(field - 3)
                .and_then(|value| value.parse::<u64>().ok())
                .ok_or_else(|| io::Error::other(format!("invalid /proc/self/stat field {field}")))
        };
        Ok(Self {
            cpu_ticks: number(14)? + number(15)?,
            resident_bytes: number(24)? * page_size,
            virtual_bytes: number(23)?,
        })
    }

    pub fn report(self, elapsed: Duration) -> io::Result<Value> {
        let end = Self::read()?;
        let tick_rate = positive_sysconf(libc::_SC_CLK_TCK)?;
        let cpu_seconds = (end.cpu_ticks - self.cpu_ticks) as f64 / tick_rate as f64;
        Ok(json!({
            "status": "ok",
            "start": self,
            "end": end,
            "cpu_ticks_per_second": tick_rate,
            "cpu_seconds": cpu_seconds,
            "cpu_percent_of_one_logical_cpu": 100.0 * cpu_seconds / elapsed.as_secs_f64(),
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::ProcessSnapshot;

    #[test]
    fn parse_stat_with_spaces_and_parentheses_in_the_process_name() {
        let mut fields = vec!["0"; 22];
        fields[0] = "S";
        fields[11] = "21";
        fields[12] = "11";
        fields[20] = "16000";
        fields[21] = "3";
        let stat = format!("7 (sample ) name) {}", fields.join(" "));
        let parsed = ProcessSnapshot::parse(&stat, 4096).unwrap();
        assert_eq!(parsed.cpu_ticks, 32);
        assert_eq!(parsed.resident_bytes, 12288);
        assert_eq!(parsed.virtual_bytes, 16000);
    }
}
