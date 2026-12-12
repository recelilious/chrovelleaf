//! Incoming text and local-file copies on a host Wayland surface.

use std::{
    collections::{HashMap, HashSet},
    error::Error,
    ffi::{c_void, OsString},
    io::{self, Read},
    net::Shutdown,
    os::{
        fd::AsFd,
        unix::{ffi::OsStringExt, net::UnixStream},
    },
    path::PathBuf,
    ptr::NonNull,
    task::Poll,
    time::{Duration, Instant},
};
use wayland_client::{
    backend::{Backend, ObjectId, WaylandError},
    globals::{registry_queue_init, GlobalListContents},
    protocol::{
        wl_data_device,
        wl_data_device_manager::{self, DndAction},
        wl_data_offer, wl_registry, wl_seat,
    },
    Connection, Dispatch, EventQueue, Proxy, QueueHandle, WEnum,
};

const URI_LIST: &str = "text/uri-list";
const UTF8_TEXT: &str = "text/plain;charset=utf-8";
const PLAIN_TEXT: &str = "text/plain";
const MAX_BYTES: usize = 256 * 1024;
const READ_TIMEOUT: Duration = Duration::from_secs(5);

/// Logical coordinates relative to the receiving Wayland surface.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Position {
    pub x: f64,
    pub y: f64,
}

/// Hover events and a complete batch of native paths. The negotiated operation is Copy.
#[derive(Debug, PartialEq)]
pub enum FileDropEvent {
    Enter(Position),
    Move(Position),
    Leave,
    Drop {
        position: Position,
        paths: Vec<PathBuf>,
    },
}

/// Supported representations advertised for the current drag.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct OfferedFormats {
    pub files: bool,
    pub utf8_text: bool,
    pub plain_text: bool,
}

impl OfferedFormats {
    fn contains(self, format: DropFormat) -> bool {
        match format {
            DropFormat::Files => self.files,
            DropFormat::Utf8Text => self.utf8_text,
            DropFormat::PlainText => self.plain_text,
        }
    }
}

/// The representation chosen by the host for one target.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DropFormat {
    Files,
    Utf8Text,
    PlainText,
}

impl DropFormat {
    /// Exact Wayland MIME name requested from the source.
    pub const fn mime_type(self) -> &'static str {
        match self {
            Self::Files => URI_LIST,
            Self::Utf8Text => UTF8_TEXT,
            Self::PlainText => PLAIN_TEXT,
        }
    }

    fn decode(self, bytes: Vec<u8>) -> Option<DropPayload> {
        match self {
            Self::Files => {
                let paths = uri_paths(&bytes);
                (!paths.is_empty()).then_some(DropPayload::Paths(paths))
            }
            Self::Utf8Text | Self::PlainText => {
                String::from_utf8(bytes).ok().map(DropPayload::Text)
            }
        }
    }
}

/// The host's zone identity and selected representation at a point.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct TargetHit {
    pub zone: u32,
    pub format: DropFormat,
}

/// Data owned by the receiver. An advertised text stream can contain an empty string.
#[derive(Debug, PartialEq)]
pub enum DropPayload {
    Paths(Vec<PathBuf>),
    Text(String),
}

/// Hover and delivery events for a native Copy offer.
#[derive(Debug, PartialEq)]
pub enum TargetEvent {
    Enter {
        target: TargetHit,
        position: Position,
    },
    Move {
        target: TargetHit,
        position: Position,
    },
    Leave {
        target: TargetHit,
    },
    Drop {
        target: TargetHit,
        position: Position,
        payload: DropPayload,
    },
}

/// A recipient for one host surface on the initial Wayland seat.
pub struct WaylandFileDrop {
    target: WaylandDropTarget,
}

impl WaylandFileDrop {
    /// Bind a file recipient on the toolkit's Wayland connection.
    ///
    /// # Safety
    /// `display` is a live `wl_display *` and `surface` is a live `wl_surface *` on it.
    /// The host must retain both until this adapter is dropped. Attach once per display and
    /// poll on the host UI thread. The host continues reading from its display as usual.
    pub unsafe fn attach(
        display: NonNull<c_void>,
        surface: NonNull<c_void>,
    ) -> Result<Self, Box<dyn Error>> {
        Ok(Self {
            target: unsafe { WaylandDropTarget::attach(display, surface)? },
        })
    }

    /// Drain this recipient's queue without dispatching the toolkit queue or waiting for file data.
    /// `enabled_at` maps surface-local coordinates to an enabled Copy destination.
    pub fn poll(
        &mut self,
        mut enabled_at: impl FnMut(Position) -> bool,
    ) -> Result<Vec<FileDropEvent>, Box<dyn Error>> {
        let mut result = Vec::new();
        self.target.poll(
            |position, formats| {
                (formats.files && enabled_at(position)).then_some(TargetHit {
                    zone: 0,
                    format: DropFormat::Files,
                })
            },
            |event| {
                result.push(match event {
                    TargetEvent::Enter { position, .. } => FileDropEvent::Enter(position),
                    TargetEvent::Move { position, .. } => FileDropEvent::Move(position),
                    TargetEvent::Leave { .. } => FileDropEvent::Leave,
                    TargetEvent::Drop {
                        position,
                        payload: DropPayload::Paths(paths),
                        ..
                    } => FileDropEvent::Drop { position, paths },
                    TargetEvent::Drop {
                        payload: DropPayload::Text(_),
                        ..
                    } => return false,
                });
                true
            },
        )?;
        Ok(result)
    }
}

/// A recipient for one host surface that supports UTF-8 text and file paths.
pub struct WaylandDropTarget {
    conn: Connection,
    queue: EventQueue<WireState>,
    state: WireState,
    seat: wl_seat::WlSeat,
    device: wl_data_device::WlDataDevice,
    hover: Option<Hover>,
    reading: Option<Reading>,
}

impl WaylandDropTarget {
    /// Bind an incoming version 3 data device on the toolkit's Wayland connection.
    ///
    /// # Safety
    /// `display` is a live `wl_display *` and `surface` is a live `wl_surface *` on it.
    /// The host must retain both until this adapter is dropped. Attach once per display and
    /// poll on the host UI thread. The host continues reading from its display as usual.
    pub unsafe fn attach(
        display: NonNull<c_void>,
        surface: NonNull<c_void>,
    ) -> Result<Self, Box<dyn Error>> {
        // SAFETY: The caller owns the live libwayland display and keeps it alive for this wrapper.
        let conn = Connection::from_backend(unsafe {
            Backend::from_foreign_display(display.as_ptr().cast())
        });
        let (globals, mut queue) = registry_queue_init(&conn)?;
        let handle = queue.handle();
        let manager: wl_data_device_manager::WlDataDeviceManager =
            globals.bind(&handle, 3..=3, ())?;
        let seat: wl_seat::WlSeat = globals.bind(&handle, 1..=7, ())?;
        let device = manager.get_data_device(&seat, &handle, ());
        let mut state = WireState {
            surface,
            offers: HashMap::new(),
            events: Vec::new(),
        };
        queue.roundtrip(&mut state)?;
        Ok(Self {
            conn,
            queue,
            state,
            seat,
            device,
            hover: None,
            reading: None,
        })
    }

    /// Drain the recipient queue without blocking on payload data or dispatching the toolkit queue.
    /// `hit_test` selects an advertised format at an enabled Copy destination. A `true` return
    /// from the `Drop` callback acknowledges the offer and consumes its hover. A `false` return
    /// clears it with `Leave` and no finish request. Other events ignore the callback's return.
    pub fn poll(
        &mut self,
        mut hit_test: impl FnMut(Position, OfferedFormats) -> Option<TargetHit>,
        mut emit: impl FnMut(TargetEvent) -> bool,
    ) -> Result<(), Box<dyn Error>> {
        self.queue.dispatch_pending(&mut self.state)?;
        for event in std::mem::take(&mut self.state.events) {
            match event {
                WireEvent::Enter {
                    offer,
                    serial,
                    position,
                } => {
                    self.leave(&mut emit);
                    let formats = self.state.offers.remove(&offer.id()).unwrap_or_default();
                    self.hover = Some(Hover {
                        offer,
                        serial,
                        position,
                        formats,
                        requested: None,
                        copy: false,
                        shown: None,
                    });
                }
                WireEvent::Move(position) => {
                    if let Some(hover) = &mut self.hover {
                        hover.position = position;
                    }
                }
                WireEvent::Action { id, copy } => {
                    if let Some(hover) = &mut self.hover {
                        if hover.offer.id() == id {
                            hover.copy = copy;
                        }
                    }
                }
                WireEvent::Leave => self.leave(&mut emit),
                WireEvent::Drop => {
                    self.update(&mut hit_test, &mut emit);
                    self.begin_read(&mut emit);
                }
            }
            self.update(&mut hit_test, &mut emit);
        }

        if let Some(Poll::Ready(bytes)) = self.reading.as_mut().map(|reading| reading.stream.read())
        {
            let reading = self.reading.take().unwrap();
            let Reading {
                target,
                position,
                formats,
                ..
            } = reading;
            let accepted = bytes
                .and_then(|data| target.format.decode(data))
                .is_some_and(|payload| {
                    hit_test(position, formats) == Some(target)
                        && emit(TargetEvent::Drop {
                            target,
                            position,
                            payload,
                        })
                });
            if accepted {
                reading.offer.finish();
            } else {
                emit(TargetEvent::Leave { target });
            }
        }
        self.update(&mut hit_test, &mut emit);
        match self.conn.flush() {
            Ok(()) => Ok(()),
            Err(WaylandError::Io(error)) if error.kind() == io::ErrorKind::WouldBlock => Ok(()),
            Err(error) => Err(error.into()),
        }
    }

    fn update(
        &mut self,
        hit_test: &mut impl FnMut(Position, OfferedFormats) -> Option<TargetHit>,
        emit: &mut impl FnMut(TargetEvent) -> bool,
    ) {
        let Some(hover) = &mut self.hover else { return };
        let candidate = if self.reading.is_none() && hover.formats != OfferedFormats::default() {
            hit_test(hover.position, hover.formats)
                .filter(|target| hover.formats.contains(target.format))
        } else {
            None
        };
        let format = candidate.map(|target| target.format);
        if hover.requested != Some(format) {
            let actions = if format.is_some() {
                DndAction::Copy
            } else {
                DndAction::empty()
            };
            hover.offer.accept(
                hover.serial,
                format.map(|format| format.mime_type().to_owned()),
            );
            hover.offer.set_actions(actions, actions);
            hover.requested = Some(format);
        }
        let visible = candidate
            .filter(|_| hover.copy)
            .map(|target| (target, hover.position));
        let old = std::mem::replace(&mut hover.shown, visible);
        if let Some((target, _)) = old {
            if visible.is_none_or(|(next, _)| next != target) {
                emit(TargetEvent::Leave { target });
            }
        }
        if let Some((target, position)) = visible {
            if old.is_none_or(|(previous, _)| previous != target) {
                emit(TargetEvent::Enter { target, position });
            } else if old != visible {
                emit(TargetEvent::Move { target, position });
            }
        }
    }

    fn leave(&mut self, emit: &mut impl FnMut(TargetEvent) -> bool) {
        if let Some(hover) = self.hover.take() {
            hover.offer.destroy();
            if let Some((target, _)) = hover.shown {
                emit(TargetEvent::Leave { target });
            }
        }
    }

    fn begin_read(&mut self, emit: &mut impl FnMut(TargetEvent) -> bool) {
        let Some(hover) = self.hover.take() else {
            return;
        };
        let Some((target, position)) = hover.shown else {
            hover.offer.destroy();
            return;
        };
        let (stream, writer) = match ReadStream::open() {
            Ok(pair) => pair,
            Err(_) => {
                hover.offer.destroy();
                emit(TargetEvent::Leave { target });
                return;
            }
        };
        hover
            .offer
            .receive(target.format.mime_type().to_owned(), writer.as_fd());
        self.reading = Some(Reading {
            offer: hover.offer,
            stream,
            target,
            formats: hover.formats,
            position,
        });
    }
}

impl Drop for WaylandDropTarget {
    fn drop(&mut self) {
        if let Some(hover) = self.hover.take() {
            hover.offer.destroy();
        }
        drop(self.reading.take());
        self.device.release();
        if self.seat.version() >= 5 {
            self.seat.release();
        }
        let _ = self.conn.flush();
    }
}

struct Hover {
    offer: wl_data_offer::WlDataOffer,
    serial: u32,
    position: Position,
    formats: OfferedFormats,
    requested: Option<Option<DropFormat>>,
    copy: bool,
    shown: Option<(TargetHit, Position)>,
}

struct Reading {
    offer: wl_data_offer::WlDataOffer,
    stream: ReadStream,
    target: TargetHit,
    formats: OfferedFormats,
    position: Position,
}

impl Drop for Reading {
    fn drop(&mut self) {
        self.offer.destroy();
    }
}

struct ReadStream {
    reader: UnixStream,
    bytes: Vec<u8>,
    started: Instant,
}

impl ReadStream {
    fn open() -> io::Result<(Self, UnixStream)> {
        let (reader, writer) = UnixStream::pair()?;
        reader.set_nonblocking(true)?;
        reader.shutdown(Shutdown::Write)?;
        writer.shutdown(Shutdown::Read)?;
        Ok((
            Self {
                reader,
                bytes: Vec::new(),
                started: Instant::now(),
            },
            writer,
        ))
    }

    fn read(&mut self) -> Poll<Option<Vec<u8>>> {
        if self.started.elapsed() >= READ_TIMEOUT {
            return Poll::Ready(None);
        }
        let mut buffer = [0u8; 8192];
        loop {
            match self.reader.read(&mut buffer) {
                Ok(0) => return Poll::Ready(Some(std::mem::take(&mut self.bytes))),
                Ok(n) if self.bytes.len() + n <= MAX_BYTES => {
                    self.bytes.extend_from_slice(&buffer[..n])
                }
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => return Poll::Pending,
                _ => return Poll::Ready(None),
            }
        }
    }
}

enum WireEvent {
    Enter {
        offer: wl_data_offer::WlDataOffer,
        serial: u32,
        position: Position,
    },
    Move(Position),
    Action {
        id: ObjectId,
        copy: bool,
    },
    Leave,
    Drop,
}

struct WireState {
    surface: NonNull<c_void>,
    offers: HashMap<ObjectId, OfferedFormats>,
    events: Vec<WireEvent>,
}

impl Dispatch<wl_registry::WlRegistry, GlobalListContents> for WireState {
    fn event(
        _: &mut Self,
        _: &wl_registry::WlRegistry,
        _: wl_registry::Event,
        _: &GlobalListContents,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}
wayland_client::delegate_noop!(WireState: ignore wl_data_device_manager::WlDataDeviceManager);
wayland_client::delegate_noop!(WireState: ignore wl_seat::WlSeat);

impl Dispatch<wl_data_device::WlDataDevice, ()> for WireState {
    wayland_client::event_created_child!(WireState, wl_data_device::WlDataDevice, [
        wl_data_device::EVT_DATA_OFFER_OPCODE => (wl_data_offer::WlDataOffer, ())
    ]);

    fn event(
        state: &mut Self,
        _: &wl_data_device::WlDataDevice,
        event: wl_data_device::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        use wl_data_device::Event;
        match event {
            Event::Enter {
                serial,
                surface,
                x,
                y,
                id: Some(offer),
            } if surface.id().as_ptr().cast::<c_void>() == state.surface.as_ptr() => {
                state.events.push(WireEvent::Enter {
                    offer,
                    serial,
                    position: Position { x, y },
                });
            }
            Event::Enter { id, .. } => {
                if let Some(offer) = id {
                    state.offers.remove(&offer.id());
                    offer.destroy();
                }
                state.events.push(WireEvent::Leave);
            }
            Event::Selection { id: Some(offer) } => {
                state.offers.remove(&offer.id());
                offer.destroy();
            }
            Event::Motion { x, y, .. } => state.events.push(WireEvent::Move(Position { x, y })),
            Event::Leave => state.events.push(WireEvent::Leave),
            Event::Drop => state.events.push(WireEvent::Drop),
            _ => {}
        }
    }
}

impl Dispatch<wl_data_offer::WlDataOffer, ()> for WireState {
    fn event(
        state: &mut Self,
        offer: &wl_data_offer::WlDataOffer,
        event: wl_data_offer::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        use wl_data_offer::Event;
        match event {
            Event::Offer { mime_type } => match mime_type.as_str() {
                URI_LIST => state.offers.entry(offer.id()).or_default().files = true,
                UTF8_TEXT => state.offers.entry(offer.id()).or_default().utf8_text = true,
                PLAIN_TEXT => state.offers.entry(offer.id()).or_default().plain_text = true,
                _ => {}
            },
            Event::Action { dnd_action } => state.events.push(WireEvent::Action {
                id: offer.id(),
                copy: dnd_action == WEnum::Value(DndAction::Copy),
            }),
            _ => {}
        }
    }
}

fn uri_paths(data: &[u8]) -> Vec<PathBuf> {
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
    use std::io::Write;

    #[test]
    fn both_text_formats_preserve_exact_utf8_and_reject_invalid_bytes() {
        let text = "文 🧪 e\u{301}\r\nnext\n\0";
        for format in [DropFormat::PlainText, DropFormat::Utf8Text] {
            assert_eq!(
                format.decode(text.as_bytes().to_vec()),
                Some(DropPayload::Text(text.into()))
            );
            assert_eq!(
                format.decode(Vec::new()),
                Some(DropPayload::Text(String::new()))
            );
            assert_eq!(format.decode(vec![32]), Some(DropPayload::Text(" ".into())));
            assert_eq!(format.decode(vec![0xf0, 0x9f]), None);
            assert_eq!(format.decode(vec![0xed, 0xa0, 0x80]), None);
        }
        assert_eq!(DropFormat::Files.decode(Vec::new()), None);
    }

    #[test]
    fn empty_stream_needs_eof_and_an_open_writer_times_out() {
        let (mut stream, writer) = ReadStream::open().unwrap();
        assert_eq!(stream.read(), Poll::Pending);
        drop(writer);
        assert_eq!(stream.read(), Poll::Ready(Some(Vec::new())));

        let (mut stream, _writer) = ReadStream::open().unwrap();
        stream.started -= READ_TIMEOUT;
        assert_eq!(stream.read(), Poll::Ready(None));
    }

    #[test]
    fn reads_through_the_exact_limit_and_rejects_the_first_excess_byte() {
        let chunk = [b'a'; 8192];
        for overflow in [false, true] {
            let (mut stream, mut writer) = ReadStream::open().unwrap();
            for _ in 0..MAX_BYTES / chunk.len() {
                writer.write_all(&chunk).unwrap();
                assert_eq!(stream.read(), Poll::Pending);
            }
            if overflow {
                writer.write_all(b"b").unwrap();
                assert_eq!(stream.read(), Poll::Ready(None));
            } else {
                drop(writer);
                assert_eq!(stream.read(), Poll::Ready(Some(vec![b'a'; MAX_BYTES])));
            }
        }
    }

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
