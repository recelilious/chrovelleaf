use std::{collections::HashSet, ffi::OsString, os::unix::ffi::OsStringExt, path::PathBuf};

pub(super) fn uri_paths(data: &[u8]) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    data.split(|b| *b == b'\n')
        .filter_map(|line| file_uri(line.strip_suffix(b"\r").unwrap_or(line)))
        .filter(|path| seen.insert(path.clone()))
        .collect()
}

fn file_uri(line: &[u8]) -> Option<PathBuf> {
    if !line.get(..5)?.eq_ignore_ascii_case(b"file:") {
        return None;
    }
    let mut path = &line[5..];
    if let Some(authority_and_path) = path.strip_prefix(b"//") {
        let boundary = authority_and_path.iter().position(|b| *b == b'/')?;
        let authority = &authority_and_path[..boundary];
        if !authority.is_empty() && !authority.eq_ignore_ascii_case(b"localhost") {
            return None;
        }
        path = &authority_and_path[boundary..];
    }
    if !path.starts_with(b"/")
        || path
            .iter()
            .any(|b| matches!(*b, b'?' | b'#') || !b.is_ascii_graphic())
    {
        return None;
    }
    let mut bytes = Vec::with_capacity(path.len());
    let mut path = path.iter().copied();
    while let Some(byte) = path.next() {
        let byte = if byte == b'%' {
            let hi = (path.next()? as char).to_digit(16)? as u8;
            let lo = (path.next()? as char).to_digit(16)? as u8;
            hi * 16 + lo
        } else {
            byte
        };
        if byte == 0 {
            return None;
        }
        bytes.push(byte);
    }
    Some(PathBuf::from(OsString::from_vec(bytes)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_local_uri_order_unique_paths_and_native_bytes() {
        let input = b"# comment\r\nfile:///tmp/A%20file\r\nfile://localhost/tmp/A%20file\nfile:/tmp/%FF\r\nfile://remote/tmp/no\nhttps://example.test/file\nfile:///tmp/%00\nfile:///tmp/%Q1\nfile:relative\nfile:///tmp/raw#fragment\n";
        assert_eq!(
            uri_paths(input),
            [
                PathBuf::from("/tmp/A file"),
                PathBuf::from(OsString::from_vec(b"/tmp/\xFF".to_vec()))
            ]
        );
    }
}
