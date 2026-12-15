// SPDX-License-Identifier: Apache-2.0
use std::io::{self, Write};

fn main() -> io::Result<()> {
    io::stdout()
        .lock()
        .write_all(include_bytes!(env!("CHROVELLEAF_INTER_FONT")))
}
