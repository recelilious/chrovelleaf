//! Incoming local-file copies on a host Wayland surface.

use std::{
    collections::HashSet,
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

/// A recipient for one host surface on the initial Wayland seat.
pub struct WaylandFileDrop {
    conn: Connection,
    queue: EventQueue<WireState>,
    state: WireState,
    seat: wl_seat::WlSeat,
    device: wl_data_device::WlDataDevice,
    hover: Option<Hover>,
    reading: Option<Reading>,
}

impl WaylandFileDrop {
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
            uri_offers: HashSet::new(),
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

    /// Drain this recipient's queue without dispatching the toolkit queue or waiting for file data.
    /// `enabled_at` maps surface-local coordinates to an enabled Copy destination.
    pub fn poll(
        &mut self,
        mut enabled_at: impl FnMut(Position) -> bool,
    ) -> Result<Vec<FileDropEvent>, Box<dyn Error>> {
        self.queue.dispatch_pending(&mut self.state)?;
        let mut result = Vec::new();
        for event in std::mem::take(&mut self.state.events) {
            match event {
                WireEvent::Enter {
                    offer,
                    serial,
                    position,
                } => {
                    self.leave(&mut result);
                    let uri = self.state.uri_offers.remove(&offer.id());
                    self.hover = Some(Hover {
                        offer,
                        serial,
                        position,
                        uri,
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
                WireEvent::Leave => self.leave(&mut result),
                WireEvent::Drop => {
                    self.update(&mut enabled_at, &mut result);
                    self.begin_read(&mut result);
                }
            }
            self.update(&mut enabled_at, &mut result);
        }

        if let Some(reading) = &mut self.reading {
            if let Poll::Ready(paths) = reading.read() {
                let reading = self.reading.take().unwrap();
                if let Some(paths) =
                    paths.filter(|paths| !paths.is_empty() && enabled_at(reading.position))
                {
                    reading.offer.finish();
                    result.push(FileDropEvent::Drop {
                        position: reading.position,
                        paths,
                    });
                } else {
                    result.push(FileDropEvent::Leave);
                }
                reading.offer.destroy();
            }
        }
        self.update(&mut enabled_at, &mut result);
        match self.conn.flush() {
            Ok(()) => Ok(result),
            Err(WaylandError::Io(error)) if error.kind() == io::ErrorKind::WouldBlock => Ok(result),
            Err(error) => Err(error.into()),
        }
    }

    fn update(
        &mut self,
        enabled_at: &mut impl FnMut(Position) -> bool,
        result: &mut Vec<FileDropEvent>,
    ) {
        let Some(hover) = &mut self.hover else { return };
        let accept = hover.uri && self.reading.is_none() && enabled_at(hover.position);
        if hover.requested != Some(accept) {
            let actions = if accept {
                DndAction::Copy
            } else {
                DndAction::empty()
            };
            hover
                .offer
                .accept(hover.serial, accept.then(|| URI_LIST.to_owned()));
            hover.offer.set_actions(actions, actions);
            hover.requested = Some(accept);
        }
        let visible = (accept && hover.copy).then_some(hover.position);
        match (hover.shown, visible) {
            (None, Some(position)) => result.push(FileDropEvent::Enter(position)),
            (Some(old), Some(position)) if old != position => {
                result.push(FileDropEvent::Move(position))
            }
            (Some(_), None) => result.push(FileDropEvent::Leave),
            _ => {}
        }
        hover.shown = visible;
    }

    fn leave(&mut self, result: &mut Vec<FileDropEvent>) {
        if let Some(hover) = self.hover.take() {
            hover.offer.destroy();
            if hover.shown.is_some() {
                result.push(FileDropEvent::Leave);
            }
        }
    }

    fn begin_read(&mut self, result: &mut Vec<FileDropEvent>) {
        let Some(hover) = self.hover.take() else {
            return;
        };
        let Some(position) = hover.shown else {
            hover.offer.destroy();
            return;
        };
        let pair = (|| -> io::Result<_> {
            let (reader, writer) = UnixStream::pair()?;
            reader.set_nonblocking(true)?;
            reader.shutdown(Shutdown::Write)?;
            writer.shutdown(Shutdown::Read)?;
            Ok((reader, writer))
        })();
        let (reader, writer) = match pair {
            Ok(pair) => pair,
            Err(_) => {
                hover.offer.destroy();
                result.push(FileDropEvent::Leave);
                return;
            }
        };
        hover.offer.receive(URI_LIST.to_owned(), writer.as_fd());
        self.reading = Some(Reading {
            offer: hover.offer,
            reader,
            bytes: Vec::new(),
            position,
            started: Instant::now(),
        });
    }
}

impl Drop for WaylandFileDrop {
    fn drop(&mut self) {
        if let Some(hover) = self.hover.take() {
            hover.offer.destroy();
        }
        if let Some(reading) = self.reading.take() {
            reading.offer.destroy();
        }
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
    uri: bool,
    requested: Option<bool>,
    copy: bool,
    shown: Option<Position>,
}

struct Reading {
    offer: wl_data_offer::WlDataOffer,
    reader: UnixStream,
    bytes: Vec<u8>,
    position: Position,
    started: Instant,
}

impl Reading {
    fn read(&mut self) -> Poll<Option<Vec<PathBuf>>> {
        if self.started.elapsed() >= READ_TIMEOUT {
            return Poll::Ready(None);
        }
        let mut buffer = [0u8; 8192];
        loop {
            match self.reader.read(&mut buffer) {
                Ok(0) => return Poll::Ready(Some(uri_paths(&self.bytes))),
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
    uri_offers: HashSet<ObjectId>,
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
                    state.uri_offers.remove(&offer.id());
                    offer.destroy();
                }
                state.events.push(WireEvent::Leave);
            }
            Event::Selection { id: Some(offer) } => {
                state.uri_offers.remove(&offer.id());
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
            Event::Offer { mime_type } if mime_type == URI_LIST => {
                state.uri_offers.insert(offer.id());
            }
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
