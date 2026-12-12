//! Opt-in reception of typed XDND drops on an X11 top-level window.

use super::local_uri::uri_paths;
use std::{
    error::Error,
    io,
    path::PathBuf,
    time::{Duration, Instant},
};
use x11rb::{
    connection::Connection,
    errors::ReplyError,
    protocol::{
        xproto::{
            Atom, AtomEnum, ChangeWindowAttributesAux, ClientMessageEvent, ConnectionExt,
            CreateWindowAux, EventMask, GetPropertyReply, PropMode, Property, Timestamp, Window,
            WindowClass,
        },
        Event,
    },
    rust_connection::RustConnection,
    wrapper::ConnectionExt as _,
    COPY_DEPTH_FROM_PARENT, NONE,
};

const MAX_BYTES: usize = 256 * 1024;
const MAX_TYPES: u32 = 64;
const EVENTS_PER_POLL: usize = 128;
const READ_TIMEOUT: Duration = Duration::from_secs(5);
type Result<T> = std::result::Result<T, Box<dyn Error>>;

x11rb::atom_manager! {
    Atoms: AtomsCookie {
        XdndAware, XdndProxy, XdndEnter, XdndLeave, XdndPosition, XdndStatus,
        XdndDrop, XdndFinished, XdndSelection, XdndTypeList, XdndActionCopy,
        UTF8_STRING, INCR,
        plain_text: b"text/plain",
        utf8_text: b"text/plain;charset=utf-8",
        uri_list: b"text/uri-list",
        data: b"_CHROVELLEAF_XDND_DROP_DATA",
    }
}

/// One exact selection target. All three text representations require UTF-8.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DropFormat {
    Files,
    Utf8Text,
    Utf8String,
    PlainText,
}

impl DropFormat {
    fn atom(self, atoms: &Atoms) -> Atom {
        match self {
            Self::Files => atoms.uri_list,
            Self::Utf8Text => atoms.utf8_text,
            Self::Utf8String => atoms.UTF8_STRING,
            Self::PlainText => atoms.plain_text,
        }
    }

    fn decode(self, bytes: Vec<u8>) -> Option<DropPayload> {
        if self != Self::Files {
            return String::from_utf8(bytes).ok().map(DropPayload::Text);
        }
        let paths = uri_paths(&bytes);
        (!paths.is_empty()).then_some(DropPayload::Paths(paths))
    }
}

/// Advertised native representations for the current visit.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct OfferedFormats {
    pub files: bool,
    pub utf8_text: bool,
    pub utf8_string: bool,
    pub plain_text: bool,
}

impl OfferedFormats {
    fn new(types: &[Atom], atoms: &Atoms) -> Self {
        Self {
            files: types.contains(&atoms.uri_list),
            utf8_text: types.contains(&atoms.utf8_text),
            utf8_string: types.contains(&atoms.UTF8_STRING),
            plain_text: types.contains(&atoms.plain_text),
        }
    }

    /// Whether a particular selection target is advertised.
    pub fn supports(self, format: DropFormat) -> bool {
        match format {
            DropFormat::Files => self.files,
            DropFormat::Utf8Text => self.utf8_text,
            DropFormat::Utf8String => self.utf8_string,
            DropFormat::PlainText => self.plain_text,
        }
    }
}

/// The source's pointer in signed physical client pixels and in Slint logical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DropPoint {
    pub physical_x: i16,
    pub physical_y: i16,
    pub logical_x: f32,
    pub logical_y: f32,
}

/// The host's selected zone and exact representation at a point.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct TargetHit {
    pub zone: u32,
    pub format: DropFormat,
}

/// Owned data from the representation selected by the host.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DropPayload {
    Paths(Vec<PathBuf>),
    Text(String),
}

/// Updates for the host's DropZone. Return true from the callback to accept Drop.
#[derive(Clone, Debug, PartialEq)]
pub enum TargetEvent {
    Enter {
        hit: TargetHit,
        point: DropPoint,
    },
    Move {
        hit: TargetHit,
        point: DropPoint,
    },
    Leave {
        hit: TargetHit,
    },
    Drop {
        hit: TargetHit,
        point: DropPoint,
        payload: DropPayload,
    },
}

type HitTest<'a> = dyn FnMut(DropPoint, OfferedFormats) -> Option<TargetHit> + 'a;
type Emit<'a> = dyn FnMut(TargetEvent) -> bool + 'a;

#[derive(Clone, Copy)]
struct Peer {
    window: Window,
    version: u8,
    formats: OfferedFormats,
}

#[derive(Default)]
struct Visit {
    peer: Option<Peer>,
    position: Option<(i16, i16)>,
    hover: Option<(TargetHit, DropPoint)>,
}

struct Receive {
    peer: Peer,
    requestor: Window,
    owner: Window,
    time: Timestamp,
    root_point: (i16, i16),
    hit: TargetHit,
    deadline: Instant,
    incremental: Option<Incremental>,
}

struct Incremental {
    minimum: usize,
    bytes: Vec<u8>,
}

/// UI-thread target for one live X11 top-level. Drop it before destroying the host window.
///
/// The proxy handles a conforming peer's XDND 4/5 traffic on its own connection.
/// Clients that send directly to the host retain winit's existing file-only behavior.
pub struct X11DropTarget {
    conn: RustConnection,
    atoms: Atoms,
    host: Window,
    root: Window,
    proxy: Window,
    host_alive: bool,
    visit: Visit,
    receive: Option<Receive>,
}

impl X11DropTarget {
    /// Attach to a live X11 top-level using the same display name as the host.
    /// Pass None to use DISPLAY. An existing target proxy is an error.
    pub fn attach(display: Option<&str>, host: u32) -> Result<Self> {
        let (conn, _) = x11rb::connect(display)?;
        let atoms = Atoms::new(&conn)?.reply()?;
        let root = conn.get_geometry(host)?.reply()?.root;
        let proxy = private_window(&conn, root, EventMask::NO_EVENT)?;
        conn.change_property32(
            PropMode::REPLACE,
            proxy,
            atoms.XdndAware,
            AtomEnum::ATOM,
            &[5],
        )?
        .check()?;
        conn.change_property32(
            PropMode::REPLACE,
            proxy,
            atoms.XdndProxy,
            AtomEnum::WINDOW,
            &[proxy],
        )?
        .check()?;
        conn.change_window_attributes(
            host,
            &ChangeWindowAttributesAux::new().event_mask(EventMask::STRUCTURE_NOTIFY),
        )?
        .check()?;
        // Compare and publish atomically against other X clients. No peer traffic is processed here.
        conn.grab_server()?.check()?;
        let publish = (|| -> Result<()> {
            let property = conn
                .get_property(false, host, atoms.XdndProxy, AtomEnum::ANY, 0, 1)?
                .reply()?;
            if property.type_ != NONE {
                return Err(io::Error::new(
                    io::ErrorKind::AlreadyExists,
                    "host already has an XdndProxy",
                )
                .into());
            }
            conn.change_property32(
                PropMode::REPLACE,
                host,
                atoms.XdndProxy,
                AtomEnum::WINDOW,
                &[proxy],
            )?
            .check()?;
            Ok(())
        })();
        conn.ungrab_server()?.check()?;
        publish?;
        Ok(Self {
            conn,
            atoms,
            host,
            root,
            proxy,
            host_alive: true,
            visit: Visit::default(),
            receive: None,
        })
    }

    /// Service queued X11 events. The host calls this periodically on its UI thread.
    /// A hit test is required at Position, Drop and immediately before delivery.
    pub fn poll(
        &mut self,
        scale: f32,
        mut hit_test: impl FnMut(DropPoint, OfferedFormats) -> Option<TargetHit>,
        mut emit: impl FnMut(TargetEvent) -> bool,
    ) -> Result<()> {
        for _ in 0..EVENTS_PER_POLL {
            if self
                .receive
                .as_ref()
                .is_some_and(|r| Instant::now() >= r.deadline)
            {
                self.complete(false, &mut emit)?;
            }
            let Some(event) = self.conn.poll_for_event()? else {
                break;
            };
            match event {
                Event::ClientMessage(event)
                    if event.window == self.host && event.format == 32 && self.host_alive =>
                {
                    self.message(event, scale, &mut hit_test, &mut emit)?;
                }
                Event::SelectionNotify(event)
                    if self.receive.as_ref().is_some_and(|r| {
                        event.requestor == r.requestor
                            && event.selection == self.atoms.XdndSelection
                            && event.target == r.hit.format.atom(&self.atoms)
                            && event.time == r.time
                            && r.incremental.is_none()
                    }) =>
                {
                    if event.property == self.atoms.data {
                        self.read_data(true, scale, &mut hit_test, &mut emit)?;
                    } else {
                        self.complete(false, &mut emit)?;
                    }
                }
                Event::PropertyNotify(event)
                    if event.atom == self.atoms.data
                        && event.state == Property::NEW_VALUE
                        && self.receive.as_ref().is_some_and(|r| {
                            r.requestor == event.window && r.incremental.is_some()
                        }) =>
                {
                    self.read_data(false, scale, &mut hit_test, &mut emit)?;
                }
                Event::DestroyNotify(event) if event.window == self.host => {
                    self.host_alive = false;
                    self.complete(false, &mut emit)?;
                    self.clear_visit(&mut emit);
                }
                _ => {}
            }
        }
        self.conn.flush()?;
        Ok(())
    }

    fn message(
        &mut self,
        event: ClientMessageEvent,
        scale: f32,
        hit_test: &mut HitTest<'_>,
        emit: &mut Emit<'_>,
    ) -> Result<()> {
        let [source, flags, data2, data3, data4] = event.data.as_data32();
        if source == NONE || source == self.host || source == self.proxy {
            return Ok(());
        }
        if event.type_ == self.atoms.XdndEnter && self.receive.is_none() {
            self.clear_visit(emit);
            let version = (flags >> 24) as u8;
            if matches!(version, 4 | 5) {
                let types = if flags & 1 == 0 {
                    vec![data2, data3, data4]
                } else {
                    let property = self
                        .conn
                        .get_property(
                            false,
                            source,
                            self.atoms.XdndTypeList,
                            AtomEnum::ATOM,
                            0,
                            MAX_TYPES,
                        )?
                        .reply();
                    property
                        .ok()
                        .filter(|p| p.bytes_after == 0)
                        .and_then(|p| p.value32().map(|values| values.collect()))
                        .unwrap_or_default()
                };
                self.visit.peer = Some(Peer {
                    window: source,
                    version,
                    formats: OfferedFormats::new(&types, &self.atoms),
                });
            }
            return Ok(());
        }
        let peer = self.visit.peer.filter(|peer| peer.window == source);
        if event.type_ == self.atoms.XdndPosition {
            let root_point = ((data2 >> 16) as i16, data2 as i16);
            let route = peer
                .filter(|_| data4 == self.atoms.XdndActionCopy)
                .and_then(|peer| self.hit(root_point, scale, peer, hit_test));
            if peer.is_some() {
                self.visit.position = Some(root_point);
                self.update_hover(route, emit);
            }
            let action = if route.is_some() {
                self.atoms.XdndActionCopy
            } else {
                NONE
            };
            self.send(
                source,
                self.atoms.XdndStatus,
                [self.host, u32::from(route.is_some()), 0, 0, action],
            )?;
        } else if let Some(peer) = peer {
            if event.type_ == self.atoms.XdndLeave {
                self.clear_visit(emit);
            } else if event.type_ == self.atoms.XdndDrop {
                self.release(peer, data2, scale, hit_test, emit)?;
            }
        }
        Ok(())
    }

    fn hit(
        &self,
        root_point: (i16, i16),
        scale: f32,
        peer: Peer,
        hit_test: &mut HitTest<'_>,
    ) -> Option<(TargetHit, DropPoint)> {
        if !scale.is_finite() || scale <= 0.0 {
            return None;
        }
        let physical = self
            .conn
            .translate_coordinates(self.root, self.host, root_point.0, root_point.1)
            .ok()?
            .reply()
            .ok()?;
        if !physical.same_screen {
            return None;
        }
        let point = DropPoint {
            physical_x: physical.dst_x,
            physical_y: physical.dst_y,
            logical_x: f32::from(physical.dst_x) / scale,
            logical_y: f32::from(physical.dst_y) / scale,
        };
        hit_test(point, peer.formats)
            .filter(|hit| peer.formats.supports(hit.format))
            .map(|hit| (hit, point))
    }

    fn update_hover(&mut self, route: Option<(TargetHit, DropPoint)>, emit: &mut Emit<'_>) {
        let before = self.visit.hover;
        if before == route {
            return;
        }
        self.visit.hover = route;
        match (before, route) {
            (Some((previous, _)), Some((hit, point))) if previous == hit => {
                emit(TargetEvent::Move { hit, point });
            }
            (before, after) => {
                if let Some((hit, _)) = before {
                    emit(TargetEvent::Leave { hit });
                }
                if let Some((hit, point)) = after {
                    emit(TargetEvent::Enter { hit, point });
                }
            }
        }
    }

    fn clear_visit(&mut self, emit: &mut Emit<'_>) {
        self.update_hover(None, emit);
        self.visit = Visit::default();
    }

    fn release(
        &mut self,
        peer: Peer,
        time: Timestamp,
        scale: f32,
        hit_test: &mut HitTest<'_>,
        emit: &mut Emit<'_>,
    ) -> Result<()> {
        self.visit.peer = None;
        let accepted =
            self.visit
                .position
                .take()
                .zip(self.visit.hover)
                .filter(|(root_point, (hit, _))| {
                    self.hit(*root_point, scale, peer, hit_test)
                        .is_some_and(|(current, _)| current == *hit)
                });
        if let Some((root_point, (hit, _))) = accepted {
            if self.start_receive(peer, time, root_point, hit)? {
                return Ok(());
            }
        }
        self.clear_visit(emit);
        self.finished(peer, false)
    }

    fn start_receive(
        &mut self,
        peer: Peer,
        time: Timestamp,
        root_point: (i16, i16),
        hit: TargetHit,
    ) -> Result<bool> {
        if time == 0 {
            return Ok(false);
        }
        let owner = self
            .conn
            .get_selection_owner(self.atoms.XdndSelection)?
            .reply()?
            .owner;
        if owner == NONE {
            return Ok(false);
        }
        let requestor = private_window(&self.conn, self.root, EventMask::PROPERTY_CHANGE)?;
        self.receive = Some(Receive {
            peer,
            requestor,
            owner,
            time,
            root_point,
            hit,
            deadline: Instant::now() + READ_TIMEOUT,
            incremental: None,
        });
        self.conn.convert_selection(
            requestor,
            self.atoms.XdndSelection,
            hit.format.atom(&self.atoms),
            self.atoms.data,
            time,
        )?;
        Ok(true)
    }

    fn read_data(
        &mut self,
        initial: bool,
        scale: f32,
        hit_test: &mut HitTest<'_>,
        emit: &mut Emit<'_>,
    ) -> Result<()> {
        let transfer = self.receive.as_mut().unwrap();
        let target = transfer.hit.format.atom(&self.atoms);
        let property = self
            .conn
            .get_property(
                true,
                transfer.requestor,
                self.atoms.data,
                AtomEnum::ANY,
                0,
                (MAX_BYTES / 4) as u32,
            )?
            .reply();
        let property = match property {
            Ok(property) => property,
            Err(ReplyError::X11Error(_)) => return self.complete(false, emit),
            Err(error) => return Err(error.into()),
        };
        let data = if initial && property.type_ == self.atoms.INCR {
            if let Some(minimum) = incr_minimum(&property) {
                transfer.incremental = Some(Incremental {
                    minimum,
                    bytes: Vec::new(),
                });
                return Ok(());
            }
            None
        } else if property.type_ != target || property.format != 8 || property.bytes_after != 0 {
            None
        } else if let Some(incremental) = &mut transfer.incremental {
            if property.value.is_empty() {
                (incremental.bytes.len() >= incremental.minimum)
                    .then(|| std::mem::take(&mut incremental.bytes))
            } else if property.value.len() <= MAX_BYTES - incremental.bytes.len() {
                incremental.bytes.extend(property.value);
                return Ok(());
            } else {
                None
            }
        } else {
            Some(property.value)
        };
        let (peer, hit, root_point, owner, deadline) = (
            transfer.peer,
            transfer.hit,
            transfer.root_point,
            transfer.owner,
            transfer.deadline,
        );
        let payload = data.and_then(|bytes| hit.format.decode(bytes));
        let mut accepted = false;
        if let Some(payload) = payload {
            if let Some((current, point)) = self.hit(root_point, scale, peer, hit_test) {
                if current == hit
                    && Instant::now() < deadline
                    && self
                        .conn
                        .get_selection_owner(self.atoms.XdndSelection)?
                        .reply()?
                        .owner
                        == owner
                {
                    accepted = emit(TargetEvent::Drop {
                        hit,
                        point,
                        payload,
                    });
                }
            }
        }
        self.complete(accepted, emit)
    }

    fn complete(&mut self, accepted: bool, emit: &mut Emit<'_>) -> Result<()> {
        let Some(transfer) = self.receive.take() else {
            return Ok(());
        };
        if accepted {
            self.visit = Visit::default();
        } else {
            self.clear_visit(emit);
        }
        self.conn.destroy_window(transfer.requestor)?;
        self.finished(transfer.peer, accepted)
    }

    fn finished(&self, peer: Peer, accepted: bool) -> Result<()> {
        let success = peer.version == 5 && accepted;
        let action = if success {
            self.atoms.XdndActionCopy
        } else {
            NONE
        };
        self.send(
            peer.window,
            self.atoms.XdndFinished,
            [self.host, u32::from(success), action, 0, 0],
        )
    }

    fn send(&self, destination: Window, type_: Atom, data: [u32; 5]) -> Result<()> {
        self.conn.send_event(
            false,
            destination,
            EventMask::NO_EVENT,
            ClientMessageEvent::new(32, destination, type_, data),
        )?;
        Ok(())
    }
}

impl Drop for X11DropTarget {
    fn drop(&mut self) {
        if let Some(transfer) = self.receive.take() {
            let _ = self.conn.destroy_window(transfer.requestor);
            let _ = self.finished(transfer.peer, false);
        }
        if self.host_alive
            && self
                .conn
                .grab_server()
                .and_then(|cookie| {
                    cookie.ignore_error();
                    self.conn.flush()
                })
                .is_ok()
        {
            if let Ok(cookie) = self.conn.get_property(
                false,
                self.host,
                self.atoms.XdndProxy,
                AtomEnum::WINDOW,
                0,
                1,
            ) {
                if cookie.reply().is_ok_and(|value| {
                    value.bytes_after == 0
                        && value.value32().and_then(|mut values| values.next()) == Some(self.proxy)
                }) {
                    let _ = self.conn.delete_property(self.host, self.atoms.XdndProxy);
                }
            }
            let _ = self.conn.ungrab_server();
        }
        let _ = self.conn.destroy_window(self.proxy);
        let _ = self.conn.flush();
    }
}

fn private_window(conn: &RustConnection, root: Window, mask: EventMask) -> Result<Window> {
    let window = conn.generate_id()?;
    conn.create_window(
        COPY_DEPTH_FROM_PARENT,
        window,
        root,
        0,
        0,
        1,
        1,
        0,
        WindowClass::INPUT_ONLY,
        0,
        &CreateWindowAux::new().event_mask(mask),
    )?
    .check()?;
    Ok(window)
}

fn incr_minimum(property: &GetPropertyReply) -> Option<usize> {
    if property.bytes_after == 0 && property.value_len == 1 {
        let bytes = property.value32()?.next()? as usize;
        return (bytes <= MAX_BYTES).then_some(bytes);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_is_strict_utf8_and_keeps_empty_and_exact_strings() {
        let text = "🧪 e\u{301}\r\n文\0";
        for format in [
            DropFormat::Utf8Text,
            DropFormat::Utf8String,
            DropFormat::PlainText,
        ] {
            assert_eq!(
                format.decode(text.as_bytes().into()),
                Some(DropPayload::Text(text.into()))
            );
            assert_eq!(
                format.decode(Vec::new()),
                Some(DropPayload::Text(String::new()))
            );
            assert_eq!(format.decode(vec![0xf0, 0x9f]), None);
        }
        assert_eq!(DropFormat::Files.decode(Vec::new()), None);
    }
}
