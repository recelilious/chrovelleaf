// SPDX-License-Identifier: Apache-2.0
use flate2::{Compression, GzBuilder};
use std::fs::File;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use tar::{Builder, EntryType, Header};

fn write_archive<W: Write>(root: &Path, names: &[String], output: W) -> io::Result<()> {
    let gzip = GzBuilder::new()
        .mtime(0)
        .operating_system(255)
        .write(output, Compression::best());
    let mut tar = Builder::new(gzip);
    for name in names {
        let mut source = File::open(root.join(name))?;
        let mut header = Header::new_ustar();
        header.set_entry_type(EntryType::Regular);
        header.set_mode(0o644);
        header.set_uid(0);
        header.set_gid(0);
        header.set_mtime(0);
        header.set_size(source.metadata()?.len());
        tar.append_data(&mut header, name, &mut source)?;
    }
    tar.into_inner()?.finish()?.flush()
}

fn main() -> io::Result<()> {
    let mut args = std::env::args_os().skip(1);
    let usage = || io::Error::other("Expected source directory, output file and archive members");
    let root = PathBuf::from(args.next().ok_or_else(usage)?);
    let output = PathBuf::from(args.next().ok_or_else(usage)?);
    let mut names: Vec<String> = args
        .map(|arg| arg.into_string().map_err(|_| usage()))
        .collect::<Result<_, _>>()?;
    if names.is_empty() {
        return Err(usage());
    }
    names.sort_unstable();
    if names.windows(2).any(|pair| pair[0] == pair[1]) {
        return Err(io::Error::other("Duplicate bundle member"));
    }
    write_archive(&root, &names, File::create_new(output)?)
}
