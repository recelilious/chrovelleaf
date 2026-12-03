//! Outgoing Wayland drags from a native host surface and its primary-pointer grab.

use super::{matches_type, Data, Offer, Operation};
use rustix::fs::{fcntl_getfl, fcntl_setfl, OFlags};
use std::{
    collections::HashSet,
    error::Error,
    ffi::{c_void, OsStr},
    fs::File,
    io::{self, Write},
    os::{fd::OwnedFd, unix::ffi::OsStrExt},
    ptr::NonNull,
    time::{Duration, Instant},
};
use wayland_client::{
    backend::{Backend, ObjectId, WaylandError},
    globals::{registry_queue_init, GlobalListContents},
    protocol::{
        wl_callback, wl_data_device,
        wl_data_device_manager::{self, DndAction},
        wl_data_offer, wl_data_source, wl_pointer, wl_registry, wl_seat, wl_surface,
    },
    Connection, Dispatch, EventQueue, Proxy, QueueHandle, WEnum,
};

const BTN_LEFT: u32 = 0x110;
const TEXT_UTF8: &str = "text/plain;charset=utf-8";
const TEXT: &str = "text/plain";
const URI_LIST: &str = "text/uri-list";
const MAX_BYTES: usize = 256 * 1024;
const MAX_WRITES: usize = 8;
const TIMEOUT: Duration = Duration::from_secs(5);

type Result<T> = std::result::Result<T, Box<dyn Error>>;

/// Terminal outcome of a started offer.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Outcome {
    Dropped(Operation),
    Cancelled,
    /// The peer did not complete a performed drop. It may already have received data.
    TimedOut,
}

/// Outgoing source on one existing Wayland surface and its initial seat.
pub struct WaylandDragSource {
    connection: Connection,
    queue: EventQueue<State>,
    state: State,
    manager: wl_data_device_manager::WlDataDeviceManager,
    seat: wl_seat::WlSeat,
}

struct State {
    origin: wl_surface::WlSurface,
    seat_name: u32,
    seat_live: bool,
    pointer: Option<wl_pointer::WlPointer>,
    grab: PointerGrab,
    active: Option<Active>,
    offer: Option<wl_data_offer::WlDataOffer>,
    retiring: Option<RetiringDevice>,
    outcome: Option<Outcome>,
}

#[derive(Default)]
struct PointerGrab {
    focused: bool,
    buttons: HashSet<u32>,
    serial: Option<u32>,
}

struct Active {
    source: wl_data_source::WlDataSource,
    device: wl_data_device::WlDataDevice,
    payload: Payload,
    actions: DndAction,
    selected: Option<Operation>,
    origin_left: bool,
    cancel_requested: bool,
    finish_deadline: Option<Instant>,
    writers: Vec<PendingWrite>,
}

struct RetiringDevice {
    device: wl_data_device::WlDataDevice,
    fence: Option<wl_callback::WlCallback>,
}

#[derive(Default)]
struct Payload {
    text: Option<Vec<u8>>,
    files: Vec<u8>,
}

#[derive(Clone, Copy)]
enum Format {
    Text,
    UriList,
}

struct PendingWrite {
    file: File,
    format: Format,
    offset: usize,
    deadline: Instant,
}

impl WaylandDragSource {
    /// Observe pointer events and create version 3 drag sources on the live host connection.
    ///
    /// # Safety
    /// These are live `wl_display *` and `wl_surface *` from the same libwayland display.
    /// The host keeps them alive until the adapter is dropped. Attach and use the adapter on
    /// the UI thread while the host event loop continues reading its Wayland display.
    pub unsafe fn attach(display: NonNull<c_void>, surface: NonNull<c_void>) -> Result<Self> {
        // SAFETY: These pointers share the live display supplied by the caller.
        let connection = Connection::from_backend(unsafe {
            Backend::from_foreign_display(display.as_ptr().cast())
        });
        let id = unsafe {
            ObjectId::from_ptr(wl_surface::WlSurface::interface(), surface.as_ptr().cast())
        }?;
        let origin = wl_surface::WlSurface::from_id(&connection, id)?;
        let (globals, mut queue) = registry_queue_init(&connection)?;
        let handle = queue.handle();
        let seat_name = globals
            .contents()
            .with_list(|list| {
                let mut seats = list.iter().filter(|global| global.interface == "wl_seat");
                let first = seats.next()?;
                seats.next().is_none().then_some(first.name)
            })
            .ok_or_else(|| invalid("Wayland drag requires one initial seat"))?;
        let manager: wl_data_device_manager::WlDataDeviceManager =
            globals.bind(&handle, 3..=3, ())?;
        let seat: wl_seat::WlSeat = globals.bind(&handle, 3..=9, ())?;
        let mut state = State {
            origin,
            seat_name,
            seat_live: true,
            pointer: None,
            grab: PointerGrab::default(),
            active: None,
            offer: None,
            retiring: None,
            outcome: None,
        };
        queue.roundtrip(&mut state)?;
        flush(&connection)?;
        Ok(Self {
            connection,
            queue,
            state,
            manager,
            seat,
        })
    }

    /// Start during a host-recognized primary-pointer drag.
    /// Returns the serial issued to the compositor, or `None` if there is no eligible press.
    /// The compositor's terminal result is delivered through `poll`.
    pub fn begin(&mut self, offer: &Offer) -> Result<Option<u32>> {
        self.queue.dispatch_pending(&mut self.state)?;
        if self.state.active.is_some()
            || self.state.retiring.is_some()
            || self.state.outcome.is_some()
            || !self.state.seat_live
        {
            return Ok(None);
        }
        let Some(serial) = self.state.grab.serial else {
            return Ok(None);
        };
        let payload = Payload::new(offer)?;
        let actions = supported_actions(&offer.operations)?;
        self.state.grab.serial = None;

        let handle = self.queue.handle();
        let source = self.manager.create_data_source(&handle, ());
        if payload.text.is_some() {
            source.offer(TEXT_UTF8.into());
            source.offer(TEXT.into());
        }
        if !payload.files.is_empty() {
            source.offer(URI_LIST.into());
        }
        source.set_actions(actions);
        let device = self.manager.get_data_device(&self.seat, &handle, ());
        device.start_drag(Some(&source), &self.state.origin, None, serial);
        self.state.active = Some(Active {
            source,
            device,
            payload,
            actions,
            selected: None,
            origin_left: false,
            cancel_requested: false,
            finish_deadline: None,
            writers: Vec::new(),
        });
        flush(&self.connection)?;
        Ok(Some(serial))
    }

    /// Request cancellation from the source UI, such as after a delivered Escape.
    /// An already performed drop remains active until the peer or the finish timeout settles it.
    pub fn cancel(&mut self) {
        if let Some(active) = &mut self.state.active {
            active.cancel_requested = true;
        }
    }

    /// Drain this adapter's events and pending pipe writes without reading the host queue.
    /// Returns each completed outcome once.
    pub fn poll(&mut self) -> Result<Option<Outcome>> {
        self.queue.dispatch_pending(&mut self.state)?;
        if let Some(active) = &mut self.state.active {
            let now = Instant::now();
            if active
                .finish_deadline
                .is_some_and(|deadline| now >= deadline)
            {
                self.state.complete(Outcome::TimedOut);
            } else if active.cancel_requested && active.finish_deadline.is_none() {
                self.state.complete(Outcome::Cancelled);
            } else {
                let payload = &active.payload;
                active
                    .writers
                    .retain_mut(|writer| writer.pending(payload, now));
            }
        }
        if let Some(retiring) = &mut self.state.retiring {
            if retiring.fence.is_none() {
                retiring.fence = Some(self.connection.display().sync(&self.queue.handle(), ()));
            }
        }
        flush(&self.connection)?;
        Ok(self.state.outcome.take())
    }
}

impl Drop for WaylandDragSource {
    fn drop(&mut self) {
        self.state.complete(Outcome::Cancelled);
        if self.state.retiring.is_some() {
            // During teardown the adapter's queue will no longer be polled. Read through
            // any remaining device events before releasing a proxy on the shared display.
            let _ = self.queue.roundtrip(&mut self.state);
            self.state.release_device();
        }
        self.state.clear_pointer();
        if self.seat.is_alive() && self.seat.version() >= 5 {
            self.seat.release();
        }
        let _ = self.connection.flush();
    }
}

impl State {
    fn complete(&mut self, outcome: Outcome) {
        if let Some(active) = self.active.take() {
            active.source.destroy();
            self.retiring = Some(RetiringDevice {
                device: active.device,
                fence: None,
            });
            self.outcome = Some(outcome);
        }
    }

    fn discard_offer(&mut self) {
        if let Some(offer) = self.offer.take() {
            offer.destroy();
        }
    }

    fn release_device(&mut self) {
        self.discard_offer();
        if let Some(retiring) = self.retiring.take() {
            retiring.device.release();
        }
    }

    fn clear_pointer(&mut self) {
        if let Some(pointer) = self.pointer.take() {
            pointer.release();
        }
        self.grab = PointerGrab::default();
    }
}

impl PointerGrab {
    fn button(&mut self, button: u32, pressed: bool, serial: u32) {
        if pressed {
            if self.buttons.is_empty() && self.focused && button == BTN_LEFT {
                self.serial = Some(serial);
            } else {
                self.serial = None;
            }
            self.buttons.insert(button);
        } else {
            self.buttons.remove(&button);
            if button == BTN_LEFT {
                self.serial = None;
            }
        }
    }

    fn focus(&mut self, focused: bool) {
        *self = Self {
            focused,
            ..Default::default()
        };
    }
}

impl Dispatch<wl_registry::WlRegistry, GlobalListContents> for State {
    fn event(
        state: &mut Self,
        _: &wl_registry::WlRegistry,
        event: wl_registry::Event,
        _: &GlobalListContents,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let wl_registry::Event::GlobalRemove { name } = event {
            if name == state.seat_name {
                state.seat_live = false;
                state.clear_pointer();
                state.complete(Outcome::Cancelled);
            }
        }
    }
}

impl Dispatch<wl_seat::WlSeat, ()> for State {
    fn event(
        state: &mut Self,
        seat: &wl_seat::WlSeat,
        event: wl_seat::Event,
        _: &(),
        _: &Connection,
        handle: &QueueHandle<Self>,
    ) {
        if let wl_seat::Event::Capabilities {
            capabilities: WEnum::Value(capabilities),
        } = event
        {
            if state.seat_live && capabilities.contains(wl_seat::Capability::Pointer) {
                if state.pointer.is_none() {
                    state.pointer = Some(seat.get_pointer(handle, ()));
                }
            } else {
                state.clear_pointer();
                state.complete(Outcome::Cancelled);
            }
        }
    }
}

impl Dispatch<wl_pointer::WlPointer, ()> for State {
    fn event(
        state: &mut Self,
        pointer: &wl_pointer::WlPointer,
        event: wl_pointer::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if state.pointer.as_ref() != Some(pointer) {
            return;
        }
        use wl_pointer::{ButtonState, Event};
        match event {
            Event::Enter { surface, .. } => {
                state
                    .grab
                    .focus(surface.id().as_ptr() == state.origin.id().as_ptr());
            }
            Event::Leave { .. } => {
                state.grab.focus(false);
                if let Some(active) = &mut state.active {
                    active.origin_left = true;
                }
            }
            Event::Button {
                serial,
                button,
                state: WEnum::Value(button_state),
                ..
            } => {
                state
                    .grab
                    .button(button, button_state == ButtonState::Pressed, serial);
                if button == BTN_LEFT
                    && button_state == ButtonState::Released
                    && state.grab.focused
                    && state.active.as_ref().is_some_and(|active| {
                        !active.origin_left && active.finish_deadline.is_none()
                    })
                {
                    state.complete(Outcome::Cancelled);
                }
            }
            _ => {}
        }
    }
}

impl Dispatch<wl_data_source::WlDataSource, ()> for State {
    fn event(
        state: &mut Self,
        source: &wl_data_source::WlDataSource,
        event: wl_data_source::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        let Some(active) = state
            .active
            .as_mut()
            .filter(|active| &active.source == source)
        else {
            return;
        };
        use wl_data_source::Event;
        match event {
            Event::Action { dnd_action } => {
                active.selected = match dnd_action {
                    WEnum::Value(DndAction::Copy) if active.actions.contains(DndAction::Copy) => {
                        Some(Operation::Copy)
                    }
                    WEnum::Value(DndAction::Move) if active.actions.contains(DndAction::Move) => {
                        Some(Operation::Move)
                    }
                    _ => None,
                };
            }
            Event::Send { mime_type, fd } => {
                if active.writers.len() < MAX_WRITES {
                    if let Some(format) = active.payload.format(&mime_type) {
                        if let Ok(writer) = PendingWrite::new(fd, format) {
                            active.writers.push(writer);
                        }
                    }
                }
            }
            Event::DndDropPerformed => active.finish_deadline = Some(Instant::now() + TIMEOUT),
            Event::DndFinished => {
                let outcome = active.selected.map_or(Outcome::Cancelled, Outcome::Dropped);
                state.complete(outcome);
            }
            Event::Cancelled => state.complete(Outcome::Cancelled),
            _ => {}
        }
    }
}

impl Dispatch<wl_data_device::WlDataDevice, ()> for State {
    wayland_client::event_created_child!(State, wl_data_device::WlDataDevice, [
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
                id: Some(offer),
                ..
            } => {
                state.discard_offer();
                offer.accept(serial, None);
                offer.set_actions(DndAction::empty(), DndAction::empty());
                state.offer = Some(offer);
            }
            Event::Leave => state.discard_offer(),
            Event::Selection { id: Some(offer) } => offer.destroy(),
            _ => {}
        }
    }
}

impl Dispatch<wl_callback::WlCallback, ()> for State {
    fn event(
        state: &mut Self,
        callback: &wl_callback::WlCallback,
        _: wl_callback::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if state
            .retiring
            .as_ref()
            .and_then(|retiring| retiring.fence.as_ref())
            == Some(callback)
        {
            state.release_device();
        }
    }
}

wayland_client::delegate_noop!(State: ignore wl_data_device_manager::WlDataDeviceManager);
wayland_client::delegate_noop!(State: ignore wl_data_offer::WlDataOffer);

impl Payload {
    fn new(offer: &Offer) -> Result<Self> {
        let mut payload = Self::default();
        let mut paths = HashSet::new();
        for item in &offer.items {
            let mut text_seen = false;
            let mut path_seen = false;
            for representation in &item.representations {
                match &representation.data {
                    Data::Text(value)
                        if !text_seen && matches_type(TEXT, &representation.mime_type) =>
                    {
                        let separator = usize::from(payload.text.is_some());
                        let text = payload.text.get_or_insert_with(Vec::new);
                        if MAX_BYTES
                            .checked_sub(text.len() + separator)
                            .is_none_or(|remaining| value.len() > remaining)
                        {
                            return Err(invalid("Wayland drag text exceeds 256 KiB"));
                        }
                        if separator != 0 {
                            text.push(b'\n');
                        }
                        text.extend_from_slice(value.as_bytes());
                        text_seen = true;
                    }
                    Data::Path(path) | Data::Directory(path) if !path_seen => {
                        if !path.is_absolute() || !path.exists() {
                            return Err(invalid("Wayland drag paths must be absolute and exist"));
                        }
                        if paths.insert(path) {
                            append_uri(path.as_os_str(), &mut payload.files)?;
                        }
                        path_seen = true;
                    }
                    _ => {}
                }
            }
        }
        if payload.text.is_none() && payload.files.is_empty() {
            return Err(invalid("Wayland drag requires text or local files"));
        }
        Ok(payload)
    }

    fn format(&self, mime: &str) -> Option<Format> {
        match mime {
            TEXT_UTF8 | TEXT if self.text.is_some() => Some(Format::Text),
            URI_LIST if !self.files.is_empty() => Some(Format::UriList),
            _ => None,
        }
    }

    fn bytes(&self, format: Format) -> &[u8] {
        match format {
            Format::Text => self.text.as_deref().unwrap_or_default(),
            Format::UriList => &self.files,
        }
    }
}

impl PendingWrite {
    fn new(fd: OwnedFd, format: Format) -> io::Result<Self> {
        fcntl_setfl(&fd, fcntl_getfl(&fd)? | OFlags::NONBLOCK)?;
        Ok(Self {
            file: fd.into(),
            format,
            offset: 0,
            deadline: Instant::now() + TIMEOUT,
        })
    }

    fn pending(&mut self, payload: &Payload, now: Instant) -> bool {
        let bytes = payload.bytes(self.format);
        if now >= self.deadline || bytes.len() == self.offset {
            return false;
        }
        match self.file.write(&bytes[self.offset..]) {
            Ok(0) => false,
            Ok(count) => {
                self.offset += count;
                self.offset < bytes.len()
            }
            Err(error) => matches!(
                error.kind(),
                io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted
            ),
        }
    }
}

fn append_uri(path: &OsStr, bytes: &mut Vec<u8>) -> Result<()> {
    const HEX: &[u8] = b"0123456789ABCDEF";
    bytes.extend_from_slice(b"file://");
    for &byte in path.as_bytes() {
        if byte.is_ascii_alphanumeric() || b"/-._~".contains(&byte) {
            bytes.push(byte);
        } else {
            bytes.extend_from_slice(&[b'%', HEX[(byte >> 4) as usize], HEX[(byte & 15) as usize]]);
        }
        if bytes.len() > MAX_BYTES - 2 {
            return Err(invalid("Wayland drag URI list exceeds 256 KiB"));
        }
    }
    bytes.extend_from_slice(b"\r\n");
    Ok(())
}

fn supported_actions(operations: &[Operation]) -> Result<DndAction> {
    let mut actions = DndAction::empty();
    for operation in operations {
        actions |= match operation {
            Operation::Copy => DndAction::Copy,
            Operation::Move => DndAction::Move,
            Operation::Link => DndAction::empty(),
        };
    }
    if actions.is_empty() {
        return Err(invalid("Wayland drag requires Copy or Move"));
    }
    Ok(actions)
}

fn flush(connection: &Connection) -> Result<()> {
    match connection.flush() {
        Ok(()) => Ok(()),
        Err(WaylandError::Io(error)) if error.kind() == io::ErrorKind::WouldBlock => Ok(()),
        Err(error) => Err(error.into()),
    }
}

fn invalid(message: &str) -> Box<dyn Error> {
    io::Error::new(io::ErrorKind::InvalidInput, message).into()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::transfer::{Item, Representation};
    use std::io::Read;

    #[test]
    fn checks_focus_button_count_and_consumption_of_a_press_serial() {
        let mut grab = PointerGrab::default();
        grab.button(BTN_LEFT, true, 4);
        assert_eq!(grab.serial, None);
        grab.focus(true);
        grab.button(BTN_LEFT, true, 7);
        assert_eq!(grab.serial.take(), Some(7));
        grab.button(0x111, true, 8);
        grab.button(BTN_LEFT, false, 9);
        grab.button(BTN_LEFT, true, 10);
        assert_eq!(grab.serial, None);
        grab.focus(false);
        assert_eq!(grab.serial, None);
        grab.focus(true);
        grab.button(BTN_LEFT, true, 15);
        grab.button(BTN_LEFT, false, 16);
        assert_eq!(grab.serial, None);
    }

    #[test]
    fn only_advertises_supported_wayland_actions() {
        assert!(supported_actions(&[Operation::Link]).is_err());
        assert_eq!(
            supported_actions(&[Operation::Copy, Operation::Link, Operation::Move]).unwrap(),
            DndAction::Copy | DndAction::Move,
        );
    }

    #[test]
    fn accounts_for_line_feeds_and_encoded_uri_bytes_at_the_limit() {
        let full = "é".repeat(MAX_BYTES / 2);
        let mut offer = Offer {
            items: vec![Item::text("full", full)],
            operations: vec![Operation::Copy],
        };
        assert_eq!(Payload::new(&offer).unwrap().text.unwrap().len(), MAX_BYTES);
        offer.items.push(Item::text("empty", ""));
        assert!(Payload::new(&offer).is_err());

        let encoded = b"file:///%E6%96%87%20%23%FF\r\n";
        let previous = MAX_BYTES - encoded.len();
        let mut bytes = vec![0; previous];
        append_uri(OsStr::from_bytes(b"/\xe6\x96\x87 #\xff"), &mut bytes).unwrap();
        assert_eq!(bytes.len(), MAX_BYTES);
        assert_eq!(&bytes[previous..], encoded);
        assert!(append_uri(OsStr::new("/x"), &mut bytes).is_err());
    }

    #[test]
    fn offers_only_the_first_plain_text_representation_per_item() {
        let mut item = Item::text("first", "plain");
        item.representations.insert(
            0,
            Representation {
                mime_type: "text/html".into(),
                data: Data::Text("<b>ignored</b>".into()),
            },
        );
        item.representations.push(Representation {
            mime_type: "text/plain".into(),
            data: Data::Text("ignored".into()),
        });
        let mut second = Item::text("second", "文");
        second.representations[0].mime_type = "Text/Plain; charset=utf-8".into();
        let offer = Offer {
            items: vec![item, second],
            operations: vec![Operation::Copy],
        };
        assert_eq!(
            Payload::new(&offer).unwrap().bytes(Format::Text),
            "plain\n文".as_bytes()
        );
    }

    #[test]
    fn completes_a_nonblocking_selection_pipe_over_multiple_polls() {
        let (mut reader, writer) = io::pipe().unwrap();
        fcntl_setfl(&reader, fcntl_getfl(&reader).unwrap() | OFlags::NONBLOCK).unwrap();
        let mut writer = PendingWrite::new(writer.into(), Format::Text).unwrap();
        let payload = Payload {
            text: Some(vec![0x61; MAX_BYTES]),
            files: Vec::new(),
        };
        let mut received = Vec::new();
        let mut pending = true;
        let now = Instant::now();
        for _ in 0..MAX_BYTES / 1024 {
            pending = writer.pending(&payload, now);
            assert_eq!(
                reader.read_to_end(&mut received).unwrap_err().kind(),
                io::ErrorKind::WouldBlock
            );
            if !pending {
                break;
            }
        }
        assert!(!pending);
        drop(writer);
        assert_eq!(reader.read_to_end(&mut received).unwrap(), 0);
        assert_eq!(received, payload.text.unwrap());
    }
}
