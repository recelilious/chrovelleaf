//! Outgoing text and local file offers on an X11 display.

use super::{Data, Offer, Operation};
use std::{
    collections::{HashMap, HashSet},
    error::Error as StdError,
    ffi::OsStr,
    io,
    os::unix::ffi::OsStrExt,
    time::{Duration, Instant},
};
use x11rb::{
    connection::{Connection, RequestConnection},
    errors::ReplyError,
    protocol::{
        xproto::{
            Atom, AtomEnum, ClientMessageEvent, ConnectionExt, CreateWindowAux, EventMask,
            KeyButMask, PropMode, SelectionNotifyEvent, SelectionRequestEvent, Timestamp, Window,
            WindowClass, SELECTION_NOTIFY_EVENT,
        },
        ErrorKind, Event,
    },
    rust_connection::RustConnection,
    wrapper::ConnectionExt as _,
    COPY_DEPTH_FROM_PARENT, CURRENT_TIME, NONE,
};

const PAYLOAD_LIMIT: usize = 65_536;
const STATUS_WAIT: Duration = Duration::from_secs(1);
const FINISH_WAIT: Duration = Duration::from_secs(5);
type Result<T> = std::result::Result<T, Box<dyn StdError>>;

x11rb::atom_manager! {
    Atoms: AtomsCookie {
        XdndAware, XdndProxy, XdndEnter, XdndLeave, XdndPosition, XdndStatus,
        XdndDrop, XdndFinished, XdndSelection, XdndTypeList, XdndActionList,
        XdndActionCopy, XdndActionMove, XdndActionLink,
        UTF8_STRING, TARGETS, TIMESTAMP, MULTIPLE, ATOM_PAIR,
        plain_text: b"text/plain",
        utf8_text: b"text/plain;charset=utf-8",
        uri_list: b"text/uri-list",
        timestamp_marker: b"_CHROVELLEAF_XDND_TIMESTAMP",
    }
}

/// Terminal result from an active gesture.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Outcome {
    Dropped(Operation),
    Rejected,
    Left,
    Cancelled,
    /// A peer failed to answer in time. After drop this leaves the peer's outcome unknown.
    TimedOut,
}

/// UI-thread adapter for one native winit/X11 source window.
pub struct X11DragSource {
    conn: RustConnection,
    atoms: Atoms,
    root: Window,
    host: Window,
    active: Option<Drag>,
}

#[derive(Default)]
struct Payload {
    text: Option<Vec<u8>>,
    files: Vec<u8>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct Recipient {
    window: Window,
    route: Window,
    version: u32,
}

struct Position {
    point: (i16, i16),
    deadline: Instant,
    status: Option<Option<Operation>>,
}

struct Hover {
    recipient: Recipient,
    last: Option<Position>,
    answered: bool,
}

struct Drag {
    endpoint: Window,
    timestamp: Timestamp,
    payload: Payload,
    media: Vec<Atom>,
    operations: Vec<Operation>,
    hover: Option<Hover>,
    retired_positions: HashMap<Window, Instant>,
    released: Option<(Recipient, (i16, i16))>,
    committed: Option<(Operation, Instant)>,
}

impl X11DragSource {
    /// Open a separate X11 connection to the live host window's server. `display` defaults
    /// to DISPLAY. Keep that native window alive and poll from its UI event loop.
    pub fn connect(display: Option<&str>, host_window: u32) -> Result<Self> {
        let (conn, _) = x11rb::connect(display)?;
        let root = conn.query_tree(host_window)?.reply()?.root;
        let atoms = Atoms::new(&conn)?.reply()?;
        Ok(Self {
            conn,
            root,
            host: host_window,
            atoms,
            active: None,
        })
    }

    /// Start after a real primary-button gesture while the button is still held.
    /// The first member of `offer.operations` is the requested action.
    pub fn begin(&mut self, offer: &Offer) -> Result<()> {
        if offer.operations.is_empty() {
            return Err(invalid("an X11 drag needs an allowed operation"));
        }
        if self.active.is_some()
            || self
                .conn
                .get_selection_owner(self.atoms.XdndSelection)?
                .reply()?
                .owner
                != NONE
        {
            return Err(invalid("an X11 drag already owns XdndSelection"));
        }
        if !self
            .conn
            .query_pointer(self.root)?
            .reply()?
            .mask
            .contains(KeyButMask::BUTTON1)
        {
            return Err(invalid("the X11 primary button must be down"));
        }
        let payload = Payload::new(offer)?;
        let limit = self.conn.maximum_request_bytes().saturating_sub(32);
        if payload
            .files
            .len()
            .max(payload.text.as_ref().map_or(0, Vec::len))
            > limit
        {
            return Err(invalid(
                "X11 drag payload exceeds the server's request limit",
            ));
        }
        let endpoint = self.conn.generate_id()?;
        self.conn
            .create_window(
                COPY_DEPTH_FROM_PARENT,
                endpoint,
                self.root,
                0,
                0,
                1,
                1,
                0,
                WindowClass::INPUT_ONLY,
                0,
                &CreateWindowAux::new().event_mask(EventMask::PROPERTY_CHANGE),
            )?
            .check()?;
        match self.prepare(endpoint, payload, &offer.operations) {
            Ok(drag) => {
                self.active = Some(drag);
                Ok(())
            }
            Err(error) => {
                self.destroy(endpoint);
                Err(error)
            }
        }
    }

    /// Poll until the gesture reports its outcome. Timer-driven calls keep the host
    /// responsive while a peer reads the selection or waits to finish. No active drag
    /// and a drag still in progress both return `None`.
    pub fn poll(&mut self) -> Result<Option<Outcome>> {
        let Some(mut drag) = self.active.take() else {
            return Ok(None);
        };
        let result = self.advance(&mut drag);
        if matches!(result, Ok(None)) {
            self.active = Some(drag);
        } else {
            self.clean_up(&mut drag);
        }
        result
    }

    /// Cancel before XdndDrop, returning its one terminal result. Once a drop has been
    /// sent, only the peer or the finish timeout determines the outcome.
    pub fn cancel(&mut self) -> Option<Outcome> {
        if self.active.as_ref()?.committed.is_some() {
            return None;
        }
        let mut drag = self.active.take()?;
        self.clean_up(&mut drag);
        Some(Outcome::Cancelled)
    }

    fn prepare(
        &self,
        endpoint: Window,
        payload: Payload,
        operations: &[Operation],
    ) -> Result<Drag> {
        let a = &self.atoms;
        let mut media = Vec::new();
        if payload.text.is_some() {
            media.extend([a.UTF8_STRING, a.utf8_text, a.plain_text]);
        }
        if !payload.files.is_empty() {
            media.push(a.uri_list);
        }
        if media.len() > 3 {
            self.conn
                .change_property32(
                    PropMode::REPLACE,
                    endpoint,
                    a.XdndTypeList,
                    AtomEnum::ATOM,
                    &media,
                )?
                .check()?;
        }
        let mut actions = Vec::new();
        for operation in operations {
            let action = self.action(*operation);
            if !actions.contains(&action) {
                actions.push(action);
            }
        }
        self.conn
            .change_property32(
                PropMode::REPLACE,
                endpoint,
                a.XdndActionList,
                AtomEnum::ATOM,
                &actions,
            )?
            .check()?;
        self.conn
            .change_property8(
                PropMode::REPLACE,
                endpoint,
                a.timestamp_marker,
                AtomEnum::INTEGER,
                &[0],
            )?
            .check()?;
        let mut timestamp = None;
        for _ in 0..64 {
            let Some(event) = self.conn.poll_for_event()? else {
                break;
            };
            if let Event::PropertyNotify(event) = event {
                if event.window == endpoint && event.atom == a.timestamp_marker {
                    timestamp = Some(event.time);
                    break;
                }
            }
        }
        let timestamp = timestamp.ok_or_else(|| invalid("could not get an X server timestamp"))?;
        self.conn
            .set_selection_owner(endpoint, a.XdndSelection, timestamp)?
            .check()?;
        if self
            .conn
            .get_selection_owner(a.XdndSelection)?
            .reply()?
            .owner
            != endpoint
        {
            return Err(invalid("could not acquire XdndSelection"));
        }
        Ok(Drag {
            endpoint,
            timestamp,
            payload,
            media,
            operations: operations.to_vec(),
            hover: None,
            retired_positions: HashMap::new(),
            released: None,
            committed: None,
        })
    }

    fn advance(&self, drag: &mut Drag) -> Result<Option<Outcome>> {
        for _ in 0..64 {
            let Some(event) = self.conn.poll_for_event()? else {
                break;
            };
            match event {
                Event::ClientMessage(event)
                    if event.window == drag.endpoint && event.format == 32 =>
                {
                    if let Some(outcome) = self.reply(drag, event) {
                        return Ok(Some(outcome));
                    }
                }
                Event::SelectionRequest(event) if event.owner == drag.endpoint => {
                    self.selection(drag, event)?;
                }
                Event::SelectionClear(event)
                    if event.owner == drag.endpoint
                        && event.selection == self.atoms.XdndSelection =>
                {
                    let outcome = if drag.committed.is_some() {
                        Outcome::TimedOut
                    } else {
                        Outcome::Cancelled
                    };
                    return Ok(Some(outcome));
                }
                _ => {}
            }
        }
        let now = Instant::now();
        if let Some((_, deadline)) = drag.committed {
            return Ok((now >= deadline).then_some(Outcome::TimedOut));
        }
        let (recipient, point, released) = if let Some((recipient, point)) = drag.released {
            (Some(recipient), point, true)
        } else {
            let pointer = self.conn.query_pointer(self.root)?.reply()?;
            let point = (pointer.root_x, pointer.root_y);
            let recipient = if pointer.same_screen {
                self.recipient(pointer.child, point)?
            } else {
                None
            };
            (
                recipient,
                point,
                !pointer.mask.contains(KeyButMask::BUTTON1),
            )
        };
        if drag.hover.as_ref().map(|h| h.recipient) != recipient {
            self.leave(drag)?;
            if let Some(recipient) = recipient {
                self.enter(drag, recipient)?;
            }
        }
        let Some(hover) = &mut drag.hover else {
            return Ok(released.then_some(Outcome::Left));
        };
        if released {
            drag.released = Some((hover.recipient, point));
            if !hover.answered {
                return Ok(Some(Outcome::Rejected));
            }
        }
        if let Some(&deadline) = drag.retired_positions.get(&hover.recipient.window) {
            return Ok((now >= deadline).then_some(Outcome::TimedOut));
        }
        if let Some(last) = &hover.last {
            if last.status.is_none() {
                return Ok((now >= last.deadline).then_some(Outcome::TimedOut));
            }
            if last.point == point {
                if !released {
                    return Ok(None);
                }
                let Some(operation) = last.status.flatten() else {
                    return Ok(Some(Outcome::Rejected));
                };
                self.send(
                    hover.recipient,
                    self.atoms.XdndDrop,
                    [drag.endpoint, 0, drag.timestamp, 0, 0],
                )?;
                drag.committed = Some((operation, now + FINISH_WAIT));
                return Ok(None);
            }
        }
        self.send(
            hover.recipient,
            self.atoms.XdndPosition,
            [
                drag.endpoint,
                0,
                coordinates(point),
                drag.timestamp,
                self.action(drag.operations[0]),
            ],
        )?;
        hover.last = Some(Position {
            point,
            deadline: now + STATUS_WAIT,
            status: None,
        });
        Ok(None)
    }

    fn reply(&self, drag: &mut Drag, event: ClientMessageEvent) -> Option<Outcome> {
        let [window, flags, action, _, status_action] = event.data.as_data32();
        // Status has no position serial. Consume the former window's last reply before
        // sending it another position, including when the pointer re-enters that window.
        if event.type_ == self.atoms.XdndStatus && drag.retired_positions.remove(&window).is_some()
        {
            return None;
        }
        let hover = drag.hover.as_mut()?;
        if window != hover.recipient.window {
            return None;
        }
        if let Some((operation, _)) = drag.committed {
            if event.type_ == self.atoms.XdndFinished {
                let accepted = hover.recipient.version < 5
                    || (flags & 1 != 0 && action == self.action(operation));
                return Some(if accepted {
                    Outcome::Dropped(operation)
                } else {
                    Outcome::Rejected
                });
            }
        } else if event.type_ == self.atoms.XdndStatus {
            if let Some(last) = &mut hover.last {
                if last.status.is_none() {
                    let accepted = drag.operations.iter().copied().find(|&operation| {
                        flags & 1 != 0
                            && status_action == self.action(operation)
                            && (operation == drag.operations[0] || operation == Operation::Copy)
                    });
                    last.status = Some(accepted);
                    hover.answered = true;
                }
            }
        }
        None
    }

    fn recipient(&self, mut window: Window, point: (i16, i16)) -> Result<Option<Recipient>> {
        for _ in 0..32 {
            if window == NONE || window == self.host {
                break;
            }
            let a = &self.atoms;
            let proxy = self.property(window, a.XdndProxy, AtomEnum::WINDOW)?;
            let route = match proxy {
                Some(proxy)
                    if self.property(proxy, a.XdndProxy, AtomEnum::WINDOW)? == Some(proxy) =>
                {
                    proxy
                }
                _ => window,
            };
            if let Some(version) = self.property(route, a.XdndAware, AtomEnum::ATOM)? {
                if version >= 3 {
                    return Ok(Some(Recipient {
                        window,
                        route,
                        version: version.min(5),
                    }));
                }
            }
            let reply = self
                .conn
                .translate_coordinates(self.root, window, point.0, point.1)?
                .reply();
            window = match live_reply(reply)? {
                Some(reply) => reply.child,
                None => NONE,
            };
        }
        Ok(None)
    }

    fn property(&self, window: Window, property: Atom, kind: AtomEnum) -> Result<Option<u32>> {
        let reply = self
            .conn
            .get_property(false, window, property, kind, 0, 1)?
            .reply();
        Ok(live_reply(reply)?.and_then(|r| r.value32().and_then(|mut v| v.next())))
    }

    fn enter(&self, drag: &mut Drag, recipient: Recipient) -> Result<()> {
        let mut data = [
            drag.endpoint,
            (recipient.version << 24) | u32::from(drag.media.len() > 3),
            0,
            0,
            0,
        ];
        for (slot, media) in data[2..].iter_mut().zip(&drag.media) {
            *slot = *media;
        }
        self.send(recipient, self.atoms.XdndEnter, data)?;
        drag.hover = Some(Hover {
            recipient,
            last: None,
            answered: false,
        });
        Ok(())
    }

    fn send(&self, peer: Recipient, kind: Atom, data: [u32; 5]) -> Result<()> {
        let request = self.conn.send_event(
            false,
            peer.route,
            EventMask::NO_EVENT,
            ClientMessageEvent::new(32, peer.window, kind, data),
        )?;
        live_reply(request.check())?;
        Ok(())
    }

    fn leave(&self, drag: &mut Drag) -> Result<()> {
        if let Some(hover) = drag.hover.take() {
            if let Some(position) = hover.last.filter(|position| position.status.is_none()) {
                drag.retired_positions
                    .insert(hover.recipient.window, position.deadline);
            }
            self.send(
                hover.recipient,
                self.atoms.XdndLeave,
                [drag.endpoint, 0, 0, 0, 0],
            )?;
        }
        Ok(())
    }

    fn action(&self, operation: Operation) -> Atom {
        match operation {
            Operation::Copy => self.atoms.XdndActionCopy,
            Operation::Move => self.atoms.XdndActionMove,
            Operation::Link => self.atoms.XdndActionLink,
        }
    }

    fn selection(&self, drag: &Drag, request: SelectionRequestEvent) -> Result<()> {
        let a = &self.atoms;
        let window = request.requestor;
        let target = request.target;
        let property = if request.property == NONE {
            target
        } else {
            request.property
        };
        let current =
            request.time == CURRENT_TIME || request.time.wrapping_sub(drag.timestamp) < (1 << 31);
        let success = if request.selection != a.XdndSelection || !current {
            false
        } else if target == a.MULTIPLE {
            request.property != NONE && self.multiple(drag, window, property)?
        } else {
            self.convert(drag, window, target, property)?
        };
        let notify = SelectionNotifyEvent {
            response_type: SELECTION_NOTIFY_EVENT,
            sequence: 0,
            time: request.time,
            requestor: window,
            selection: request.selection,
            target,
            property: if success { property } else { NONE },
        };
        live_reply(
            self.conn
                .send_event(false, window, EventMask::NO_EVENT, notify)?
                .check(),
        )?;
        Ok(())
    }

    fn multiple(&self, drag: &Drag, window: Window, property: Atom) -> Result<bool> {
        let a = &self.atoms;
        let Some(reply) = live_reply(
            self.conn
                .get_property(false, window, property, a.ATOM_PAIR, 0, 64)?
                .reply(),
        )?
        else {
            return Ok(false);
        };
        if reply.bytes_after != 0 || reply.type_ != a.ATOM_PAIR {
            return Ok(false);
        }
        let Some(values) = reply.value32() else {
            return Ok(false);
        };
        let mut pairs: Vec<_> = values.collect();
        if pairs.len() % 2 != 0 {
            return Ok(false);
        }
        for pair in pairs.chunks_exact_mut(2) {
            if pair[1] == property || !self.convert(drag, window, pair[0], pair[1])? {
                pair[0] = NONE;
            }
        }
        let request = self.conn.change_property32(
            PropMode::REPLACE,
            window,
            property,
            a.ATOM_PAIR,
            &pairs,
        )?;
        Ok(live_reply(request.check())?.is_some())
    }

    fn convert(&self, drag: &Drag, window: Window, target: Atom, property: Atom) -> Result<bool> {
        let a = &self.atoms;
        if property == NONE {
            return Ok(false);
        }
        let request = if target == a.TARGETS {
            let mut targets = vec![a.TARGETS, a.TIMESTAMP, a.MULTIPLE];
            targets.extend_from_slice(&drag.media);
            self.conn.change_property32(
                PropMode::REPLACE,
                window,
                property,
                AtomEnum::ATOM,
                &targets,
            )?
        } else if target == a.TIMESTAMP {
            self.conn.change_property32(
                PropMode::REPLACE,
                window,
                property,
                AtomEnum::INTEGER,
                &[drag.timestamp],
            )?
        } else if drag.media.contains(&target) {
            let bytes = if target == a.uri_list {
                &drag.payload.files
            } else {
                drag.payload.text.as_ref().expect("advertised text")
            };
            self.conn
                .change_property8(PropMode::REPLACE, window, property, target, bytes)?
        } else {
            return Ok(false);
        };
        Ok(live_reply(request.check())?.is_some())
    }

    fn clean_up(&self, drag: &mut Drag) {
        if drag.committed.is_none() {
            let _ = self.leave(drag);
        }
        self.destroy(drag.endpoint);
    }

    fn destroy(&self, endpoint: Window) {
        if let Ok(request) = self.conn.destroy_window(endpoint) {
            let _ = request.check();
        }
    }
}

impl Drop for X11DragSource {
    fn drop(&mut self) {
        if let Some(mut drag) = self.active.take() {
            self.clean_up(&mut drag);
        }
    }
}

impl Payload {
    fn new(offer: &Offer) -> Result<Self> {
        let mut payload = Self::default();
        let mut paths = HashSet::new();
        for item in &offer.items {
            let mut text = false;
            let mut path = false;
            for representation in &item.representations {
                match &representation.data {
                    Data::Text(value) if !text => {
                        let separator = usize::from(payload.text.is_some());
                        let joined = payload.text.get_or_insert_with(Vec::new);
                        if PAYLOAD_LIMIT
                            .checked_sub(joined.len() + separator)
                            .is_none_or(|remaining| value.len() > remaining)
                        {
                            return Err(invalid("X11 drag text exceeds 64 KiB"));
                        }
                        if separator != 0 {
                            joined.push(b'\n');
                        }
                        joined.extend_from_slice(value.as_bytes());
                        text = true;
                    }
                    Data::Path(value) | Data::Directory(value) if !path => {
                        if !value.is_absolute() || !value.exists() {
                            return Err(invalid("X11 file drag paths must be absolute and exist"));
                        }
                        if paths.insert(value) {
                            file_uri(value.as_os_str(), &mut payload.files)?;
                        }
                        path = true;
                    }
                    _ => {}
                }
            }
        }
        if payload.text.is_none() && payload.files.is_empty() {
            return Err(invalid("an X11 drag needs text or local paths"));
        }
        Ok(payload)
    }
}

fn file_uri(path: &OsStr, out: &mut Vec<u8>) -> Result<()> {
    const HEX: &[u8] = b"0123456789ABCDEF";
    out.extend_from_slice(b"file://");
    for &value in path.as_bytes() {
        if value.is_ascii_alphanumeric() || b"/-._~".contains(&value) {
            out.push(value);
        } else {
            out.extend_from_slice(&[b'%', HEX[(value >> 4) as usize], HEX[(value & 15) as usize]]);
        }
        if out.len() > PAYLOAD_LIMIT - 2 {
            return Err(invalid("X11 drag URI list exceeds 64 KiB"));
        }
    }
    out.extend_from_slice(b"\r\n");
    Ok(())
}

fn live_reply<T>(reply: std::result::Result<T, ReplyError>) -> Result<Option<T>> {
    match reply {
        Ok(reply) => Ok(Some(reply)),
        Err(ReplyError::X11Error(error)) if error.error_kind == ErrorKind::Window => Ok(None),
        Err(error) => Err(Box::new(error)),
    }
}

fn coordinates((x, y): (i16, i16)) -> u32 {
    (u32::from(x as u16) << 16) | u32::from(y as u16)
}

fn invalid(message: &str) -> Box<dyn StdError> {
    io::Error::new(io::ErrorKind::InvalidInput, message).into()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::transfer::Item;

    #[test]
    fn escapes_native_path_bytes_and_uses_crlf() {
        let mut bytes = Vec::new();
        file_uri(OsStr::from_bytes(b"/tmp/a #?%/\xff.txt"), &mut bytes).unwrap();
        assert_eq!(bytes, b"file:///tmp/a%20%23%3F%25/%FF.txt\r\n");
        assert_eq!(coordinates((-5, 231)), 0xfffb00e7);
    }

    #[test]
    fn keeps_one_text_representation_per_item() {
        let mut item = Item::text("one", "first");
        item.representations
            .extend(Item::text("alt", "alternate").representations);
        let offer = Offer {
            items: vec![item, Item::text("two", "second")],
            operations: vec![Operation::Copy],
        };
        assert_eq!(
            Payload::new(&offer).unwrap().text.unwrap(),
            b"first\nsecond"
        );
    }

    fn text_offer(items: &[&str]) -> Offer {
        Offer {
            items: items
                .iter()
                .enumerate()
                .map(|(index, value)| Item::text(index.to_string(), *value))
                .collect(),
            operations: vec![Operation::Copy],
        }
    }

    #[test]
    fn rejects_an_empty_item_after_text_at_the_limit() {
        let full = "x".repeat(PAYLOAD_LIMIT);
        let payload = Payload::new(&text_offer(&[&full])).unwrap();
        assert_eq!(payload.text.unwrap().len(), PAYLOAD_LIMIT);
        assert!(Payload::new(&text_offer(&[&full, ""])).is_err());
    }

    #[test]
    fn preserves_the_separators_between_empty_text_items() {
        let payload = Payload::new(&text_offer(&["", "", ""])).unwrap();
        assert_eq!(payload.text.unwrap(), b"\n\n");
    }

    #[test]
    fn counts_text_in_utf8_bytes_including_the_separator() {
        let leading = "é".repeat(PAYLOAD_LIMIT / 2 - 1);
        let joined = Payload::new(&text_offer(&[&leading, "x"]))
            .unwrap()
            .text
            .unwrap();
        assert_eq!(joined.len(), PAYLOAD_LIMIT);
        assert!(joined.ends_with(b"\nx"));
        assert!(Payload::new(&text_offer(&[&leading, "é"])).is_err());
        assert!(Payload::new(&text_offer(&[&"é".repeat(PAYLOAD_LIMIT / 2 + 1)])).is_err());
    }

    #[test]
    fn counts_escaped_path_bytes_and_terminators_against_the_uri_list_limit() {
        let path = OsStr::new("/文 #");
        let encoded = b"file:///%E6%96%87%20%23\r\n";
        let prefix_length = PAYLOAD_LIMIT - encoded.len();
        let mut within_limit = vec![b'x'; prefix_length];
        file_uri(path, &mut within_limit).unwrap();
        assert_eq!(within_limit.len(), PAYLOAD_LIMIT);
        assert_eq!(&within_limit[prefix_length..], encoded);
        assert!(file_uri(OsStr::new("/x"), &mut within_limit).is_err());

        let mut over_limit = vec![b'x'; prefix_length + 1];
        assert!(file_uri(path, &mut over_limit).is_err());
    }
}
