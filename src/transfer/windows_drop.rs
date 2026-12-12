//! Incoming OLE file and Unicode text copies with precise client and logical coordinates.

use std::{
    cell::RefCell,
    ffi::{c_void, OsString},
    marker::PhantomData,
    os::windows::ffi::OsStringExt,
    panic::{catch_unwind, AssertUnwindSafe},
    path::PathBuf,
    ptr::NonNull,
    rc::Rc,
};
use windows::{
    core::{implement, Ref, Result},
    Win32::{
        Foundation::{E_INVALIDARG, E_UNEXPECTED, HGLOBAL, HWND, POINT, POINTL},
        Graphics::Gdi::ScreenToClient,
        System::{
            Com::{IDataObject, DVASPECT_CONTENT, FORMATETC, STGMEDIUM, TYMED_HGLOBAL},
            Diagnostics::Debug::ReadProcessMemory,
            Memory::{GlobalLock, GlobalSize, GlobalUnlock},
            Ole::{
                IDropTarget, IDropTarget_Impl, OleInitialize, OleUninitialize, RegisterDragDrop,
                ReleaseStgMedium, RevokeDragDrop, CF_HDROP, CF_UNICODETEXT, DROPEFFECT,
                DROPEFFECT_COPY, DROPEFFECT_NONE,
            },
            SystemServices::MODIFIERKEYS_FLAGS,
            Threading::GetCurrentProcess,
        },
        UI::Shell::{DragQueryFileW, HDROP},
    },
};

/// Signed physical client pixels and their equivalent in the host's logical window coordinates.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DropPoint {
    pub physical: (i32, i32),
    pub logical: (f64, f64),
}

/// The consumer's target identifier and coordinates relative to that target.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hit {
    pub zone: u32,
    pub local: (f64, f64),
}

/// Events for a single native Copy offer. A zone switch exits the old zone before entering the new one.
#[derive(Debug, PartialEq)]
pub enum DropEvent {
    Enter {
        hit: Hit,
        point: DropPoint,
    },
    Move {
        hit: Hit,
        point: DropPoint,
    },
    Exit {
        zone: u32,
    },
    Drop {
        hit: Hit,
        point: DropPoint,
        paths: Vec<PathBuf>,
    },
}

/// Native representations advertised by an OLE source. Data is read at release.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct OfferedFormats {
    pub files: bool,
    pub text: bool,
}

impl OfferedFormats {
    fn contains(self, format: DropFormat) -> bool {
        match format {
            DropFormat::Files => self.files,
            DropFormat::Text => self.text,
        }
    }
}

/// The representation the host selected for the current position.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DropFormat {
    Files,
    Text,
}

/// The host's hit and its selection from the advertised formats.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TargetHit {
    pub hit: Hit,
    pub format: DropFormat,
}

/// Data owned by the receiver. `Text` is Unicode plain text (`text/plain`) and can be empty.
#[derive(Debug, PartialEq)]
pub enum DropPayload {
    Paths(Vec<PathBuf>),
    Text(String),
}

/// Events for a native Copy offer. Changing the zone or format exits the old route first.
#[derive(Debug, PartialEq)]
pub enum TargetEvent {
    Enter {
        target: TargetHit,
        point: DropPoint,
    },
    Move {
        target: TargetHit,
        point: DropPoint,
    },
    Exit {
        zone: u32,
    },
    Drop {
        target: TargetHit,
        point: DropPoint,
        payload: DropPayload,
    },
}

/// Registration for one HWND. Keep it on the thread that registered it.
pub struct WindowsFileDrop {
    _target: WindowsDropTarget,
}

impl WindowsFileDrop {
    /// Register a file-drop recipient on the owning UI thread. `scale` returns the effective render
    /// scale. `hit_test` returns an enabled Copy destination, if any. `emit` reports `true` when a
    /// `Drop` was accepted by the host, and its return value is ignored for other events.
    ///
    /// # Safety
    /// `window` is a live HWND on the current DPI-aware STA thread and remains live until this
    /// registration is dropped. Disable the toolkit's drop registration before calling this.
    pub unsafe fn attach(
        window: NonNull<c_void>,
        scale: impl FnMut() -> f64 + 'static,
        mut hit_test: impl FnMut(DropPoint) -> Option<Hit> + 'static,
        mut emit: impl FnMut(DropEvent) -> bool + 'static,
    ) -> Result<Self> {
        let target = unsafe {
            WindowsDropTarget::register(
                window,
                scale,
                false,
                move |point, _| {
                    hit_test(point).map(|hit| TargetHit {
                        hit,
                        format: DropFormat::Files,
                    })
                },
                move |event| match event {
                    TargetEvent::Enter { target, point } => emit(DropEvent::Enter {
                        hit: target.hit,
                        point,
                    }),
                    TargetEvent::Move { target, point } => emit(DropEvent::Move {
                        hit: target.hit,
                        point,
                    }),
                    TargetEvent::Exit { zone } => emit(DropEvent::Exit { zone }),
                    TargetEvent::Drop {
                        target,
                        point,
                        payload: DropPayload::Paths(paths),
                    } => emit(DropEvent::Drop {
                        hit: target.hit,
                        point,
                        paths,
                    }),
                    TargetEvent::Drop {
                        payload: DropPayload::Text(_),
                        ..
                    } => false,
                },
            )?
        };
        Ok(Self { _target: target })
    }
}

/// OLE registration for one HWND that can receive file paths or Unicode text.
pub struct WindowsDropTarget {
    window: HWND,
    target: Option<IDropTarget>,
    _same_thread: PhantomData<Rc<()>>,
}

impl WindowsDropTarget {
    /// Register a recipient on the owning UI thread. `scale` returns the effective render scale.
    /// The hit test selects one advertised representation at an enabled destination. `emit`
    /// returns whether the host accepted a `Drop`. Its return value is ignored on other events.
    ///
    /// # Safety
    /// `window` is a live HWND on the current DPI-aware STA thread and remains live until this
    /// registration is dropped. Disable the toolkit's drop registration before calling this.
    pub unsafe fn attach(
        window: NonNull<c_void>,
        scale: impl FnMut() -> f64 + 'static,
        hit_test: impl FnMut(DropPoint, OfferedFormats) -> Option<TargetHit> + 'static,
        emit: impl FnMut(TargetEvent) -> bool + 'static,
    ) -> Result<Self> {
        unsafe { Self::register(window, scale, true, hit_test, emit) }
    }

    unsafe fn register(
        window: NonNull<c_void>,
        scale: impl FnMut() -> f64 + 'static,
        include_text: bool,
        hit_test: impl FnMut(DropPoint, OfferedFormats) -> Option<TargetHit> + 'static,
        emit: impl FnMut(TargetEvent) -> bool + 'static,
    ) -> Result<Self> {
        let window = HWND(window.as_ptr());
        // SAFETY: The caller owns the live window and its thread. Balance every successful OLE init.
        unsafe { OleInitialize(None)? };
        let target = NativeTarget(RefCell::new(State {
            window,
            scale: Box::new(scale),
            hit_test: Box::new(hit_test),
            emit: Box::new(emit),
            include_text,
            offered: OfferedFormats::default(),
            hover: None,
        }))
        .into();
        if let Err(error) = unsafe { RegisterDragDrop(window, &target) } {
            drop(target);
            unsafe { OleUninitialize() };
            return Err(error);
        }
        Ok(Self {
            window,
            target: Some(target),
            _same_thread: PhantomData,
        })
    }
}

impl Drop for WindowsDropTarget {
    fn drop(&mut self) {
        // SAFETY: The adapter is thread-bound and its caller keeps the HWND alive.
        unsafe {
            let _ = RevokeDragDrop(self.window);
        }
        drop(self.target.take());
        unsafe { OleUninitialize() };
    }
}

#[implement(IDropTarget)]
struct NativeTarget(RefCell<State>);

struct State {
    window: HWND,
    scale: Box<dyn FnMut() -> f64>,
    hit_test: Box<dyn FnMut(DropPoint, OfferedFormats) -> Option<TargetHit>>,
    emit: Box<dyn FnMut(TargetEvent) -> bool>,
    include_text: bool,
    offered: OfferedFormats,
    hover: Option<(TargetHit, DropPoint)>,
}

impl State {
    fn target(&mut self, screen: &POINTL, copy: bool) -> Option<(TargetHit, DropPoint)> {
        if !copy || self.offered == OfferedFormats::default() {
            return None;
        }
        let mut client = POINT {
            x: screen.x,
            y: screen.y,
        };
        // SAFETY: Registration owns a live HWND on this thread and `client` is an output point.
        if !unsafe { ScreenToClient(self.window, &mut client) }.as_bool() {
            return None;
        }
        let point = logical_point(client, (self.scale)())?;
        let target = (self.hit_test)(point, self.offered)?;
        self.offered
            .contains(target.format)
            .then_some((target, point))
    }

    fn route(&mut self, next: Option<(TargetHit, DropPoint)>) {
        let old = std::mem::replace(&mut self.hover, next);
        let key = |target: TargetHit| (target.hit.zone, target.format);
        if let Some((target, _)) = old {
            if next.is_none_or(|(next, _)| key(next) != key(target)) {
                (self.emit)(TargetEvent::Exit {
                    zone: target.hit.zone,
                });
            }
        }
        if let Some((target, point)) = next {
            if old.is_none_or(|(old, _)| key(old) != key(target)) {
                (self.emit)(TargetEvent::Enter { target, point });
            } else if old != next {
                (self.emit)(TargetEvent::Move { target, point });
            }
        }
    }
}

impl IDropTarget_Impl for NativeTarget_Impl {
    fn DragEnter(
        &self,
        object: Ref<'_, IDataObject>,
        _: MODIFIERKEYS_FLAGS,
        point: &POINTL,
        effect: *mut DROPEFFECT,
    ) -> Result<()> {
        self.on_effect(effect, |state, copy| {
            state.route(None);
            let query = |format| {
                object
                    .as_ref()
                    .is_some_and(|obj| unsafe { obj.QueryGetData(&format) }.is_ok())
            };
            state.offered = OfferedFormats {
                files: query(global_format(CF_HDROP.0)),
                text: state.include_text && query(global_format(CF_UNICODETEXT.0)),
            };
            let hit = state.target(point, copy);
            state.route(hit);
            hit.is_some()
        })
    }

    fn DragOver(
        &self,
        _: MODIFIERKEYS_FLAGS,
        point: &POINTL,
        effect: *mut DROPEFFECT,
    ) -> Result<()> {
        self.on_effect(effect, |state, copy| {
            let hit = state.target(point, copy);
            state.route(hit);
            hit.is_some()
        })
    }

    fn DragLeave(&self) -> Result<()> {
        self.on_state(|state| {
            state.offered = OfferedFormats::default();
            state.route(None);
        })?;
        Ok(())
    }

    fn Drop(
        &self,
        object: Ref<'_, IDataObject>,
        _: MODIFIERKEYS_FLAGS,
        point: &POINTL,
        effect: *mut DROPEFFECT,
    ) -> Result<()> {
        self.on_effect(effect, |state, copy| {
            let hit = state.target(point, copy);
            state.route(hit);
            // Consume the offer before invoking the host so a later call cannot deliver it again.
            state.offered = OfferedFormats::default();
            let accepted = hit.is_some_and(|(target, point)| {
                let Some(object) = object.as_ref() else {
                    return false;
                };
                let payload = match target.format {
                    DropFormat::Files => read_paths(object).map(DropPayload::Paths),
                    DropFormat::Text => read_text(object).map(DropPayload::Text),
                };
                payload.is_some_and(|payload| {
                    (state.emit)(TargetEvent::Drop {
                        target,
                        point,
                        payload,
                    })
                })
            });
            state.route(None);
            accepted
        })
    }
}

impl NativeTarget_Impl {
    fn on_state<T>(&self, f: impl FnOnce(&mut State) -> T) -> Result<Option<T>> {
        // Host callbacks must not unwind across COM. A nested OLE call during a callback is rejected.
        catch_unwind(AssertUnwindSafe(|| {
            self.0.try_borrow_mut().ok().map(|mut state| f(&mut state))
        }))
        .map_err(|_| E_UNEXPECTED.into())
    }

    fn on_effect(
        &self,
        effect: *mut DROPEFFECT,
        f: impl FnOnce(&mut State, bool) -> bool,
    ) -> Result<()> {
        // SAFETY: OLE passes an initialized writable effect pointer for the duration of this callback.
        let Some(effect) = (unsafe { effect.as_mut() }) else {
            return Err(E_INVALIDARG.into());
        };
        let copy = effect.0 & DROPEFFECT_COPY.0 != 0;
        *effect = DROPEFFECT_NONE;
        if self.on_state(|state| f(state, copy))? == Some(true) {
            *effect = DROPEFFECT_COPY;
        }
        Ok(())
    }
}

fn logical_point(client: POINT, scale: f64) -> Option<DropPoint> {
    if !scale.is_finite() || scale <= 0.0 {
        return None;
    }
    Some(DropPoint {
        physical: (client.x, client.y),
        logical: (f64::from(client.x) / scale, f64::from(client.y) / scale),
    })
}

fn global_format(format: u16) -> FORMATETC {
    FORMATETC {
        cfFormat: format,
        dwAspect: DVASPECT_CONTENT.0,
        lindex: -1,
        tymed: TYMED_HGLOBAL.0 as u32,
        ..Default::default()
    }
}

struct Medium(STGMEDIUM);
impl Drop for Medium {
    fn drop(&mut self) {
        unsafe { ReleaseStgMedium(&mut self.0) };
    }
}

fn read_paths(object: &IDataObject) -> Option<Vec<PathBuf>> {
    // SAFETY: GetData returns a medium owned by this caller. DragQueryFileW reads the borrowed list.
    unsafe {
        let medium = Medium(object.GetData(&global_format(CF_HDROP.0)).ok()?);
        if medium.0.tymed != TYMED_HGLOBAL.0 as u32 {
            return None;
        }
        let handle = HDROP(medium.0.u.hGlobal.0);
        if handle.is_invalid() {
            return None;
        }
        let count = DragQueryFileW(handle, u32::MAX, None);
        if count == 0 {
            return None;
        }
        let mut paths = Vec::new();
        for index in 0..count {
            let len = DragQueryFileW(handle, index, None);
            if len == 0 {
                return None;
            }
            let mut name = vec![0; len as usize + 1];
            if DragQueryFileW(handle, index, Some(&mut name)) != len {
                return None;
            }
            paths.push(PathBuf::from(OsString::from_wide(&name[..len as usize])));
        }
        Some(paths)
    }
}

const MAX_TEXT_BYTES: usize = 1024 * 1024;

struct GlobalLockGuard(HGLOBAL);
impl Drop for GlobalLockGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = GlobalUnlock(self.0);
        }
    }
}

fn read_text(object: &IDataObject) -> Option<String> {
    // SAFETY: GetData returns a medium owned by this caller.
    let medium = Medium(unsafe { object.GetData(&global_format(CF_UNICODETEXT.0)).ok()? });
    read_text_medium(&medium.0)
}

fn read_text_medium(medium: &STGMEDIUM) -> Option<String> {
    // SAFETY: The HGLOBAL stays owned by the medium and remains locked for the bounded copy.
    unsafe {
        if medium.tymed != TYMED_HGLOBAL.0 as u32 {
            return None;
        }
        let handle = medium.u.hGlobal;
        let bytes = GlobalSize(handle);
        let len = text_units(bytes)?;
        let data = NonNull::new(GlobalLock(handle))?;
        let _lock = GlobalLockGuard(handle);
        let mut units = vec![0_u16; len];
        // The provider only defines the text through its terminator. Copy through Win32 so
        // Rust does not borrow the foreign allocation as an initialized u16 slice.
        ReadProcessMemory(
            GetCurrentProcess(),
            data.as_ptr(),
            units.as_mut_ptr().cast(),
            bytes,
            None,
        )
        .ok()?;
        decode_text(&units)
    }
}

fn text_units(bytes: usize) -> Option<usize> {
    let width = size_of::<u16>();
    (bytes >= width && bytes <= MAX_TEXT_BYTES && bytes.is_multiple_of(width))
        .then_some(bytes / width)
}

fn decode_text(units: &[u16]) -> Option<String> {
    let end = units.iter().position(|&unit| unit == 0)?;
    String::from_utf16(&units[..end]).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::{
        core::w,
        Win32::{
            Graphics::Gdi::ClientToScreen,
            System::{
                Com::STGMEDIUM_0,
                Memory::{GlobalAlloc, GMEM_MOVEABLE},
                Ole::DROPEFFECT_MOVE,
            },
            UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, WS_POPUP},
        },
    };

    #[test]
    fn converts_signed_physical_pixels_and_rejects_invalid_scale() {
        let client = POINT { x: -30, y: 120 };
        assert_eq!(
            logical_point(client, 1.5),
            Some(DropPoint {
                physical: (-30, 120),
                logical: (-20.0, 80.0),
            })
        );
        assert!(logical_point(client, 0.0).is_none());
        assert!(logical_point(client, f64::NAN).is_none());
    }

    #[test]
    fn unicode_text_preserves_surrogates_combining_marks_and_newlines() {
        let expected = "文 🧪 e\u{301}\r\nnext\nlast\r";
        let mut units: Vec<_> = expected.encode_utf16().chain([0, 0xd800]).collect();
        assert_eq!(decode_text(&units).as_deref(), Some(expected));
        units.truncate(units.len() - 2);
        assert_eq!(decode_text(&units), None);
        assert_eq!(decode_text(&[]), None);
        assert_eq!(decode_text(&[0]).as_deref(), Some(""));
        assert_eq!(decode_text(&[0, 65]).as_deref(), Some(""));
        assert_eq!(decode_text(&[32, 0]).as_deref(), Some(" "));
        assert_eq!(decode_text(&[0xd800, 0]), None);
        assert_eq!(decode_text(&[0xdc00, 0]), None);
        assert_eq!(decode_text(&[0xd800, 65, 0]), None);
    }

    #[test]
    fn unicode_text_enforces_allocation_bound_and_termination() {
        for bytes in [0, 1, 3, MAX_TEXT_BYTES + 2, usize::MAX] {
            assert_eq!(text_units(bytes), None);
        }
        assert_eq!(text_units(2), Some(1));
        let len = MAX_TEXT_BYTES / 2;
        assert_eq!(text_units(MAX_TEXT_BYTES), Some(len));
        let mut units = vec![65_u16; len];
        assert_eq!(decode_text(&units), None);
        units[len - 1] = 0;
        assert_eq!(decode_text(&units).unwrap().len(), len - 1);
    }

    #[test]
    fn unicode_text_reads_only_a_valid_hglobal() {
        assert_eq!(read_text_medium(&STGMEDIUM::default()), None);
        assert_eq!(
            read_text_medium(&STGMEDIUM {
                tymed: TYMED_HGLOBAL.0 as u32,
                ..Default::default()
            }),
            None
        );
        let decode = |units: &[u16], bytes| unsafe {
            let memory = GlobalAlloc(GMEM_MOVEABLE, bytes).unwrap();
            let medium = Medium(STGMEDIUM {
                tymed: TYMED_HGLOBAL.0 as u32,
                u: STGMEDIUM_0 { hGlobal: memory },
                pUnkForRelease: Default::default(),
            });
            let data = GlobalLock(memory).cast::<u16>();
            assert!(!data.is_null());
            {
                let _lock = GlobalLockGuard(memory);
                let len = GlobalSize(memory) / size_of::<u16>();
                assert!(len >= units.len());
                for index in 0..len {
                    data.add(index)
                        .write(units.get(index).copied().unwrap_or(65));
                }
            }
            read_text_medium(&medium.0)
        };
        assert_eq!(decode(&[65, 0, 0xd800], 32).as_deref(), Some("A"));
        assert_eq!(decode(&[0], 2).as_deref(), Some(""));
        assert_eq!(decode(&[65], 32), None);
        assert_eq!(decode(&[0xd800, 0], 32), None);
        assert_eq!(decode(&[65, 0], MAX_TEXT_BYTES + 2), None);
    }

    #[test]
    fn routes_motion_and_zone_switch_with_a_single_exit() {
        let events = Rc::new(RefCell::new(Vec::new()));
        let trace = events.clone();
        let mut state = State {
            window: HWND::default(),
            scale: Box::new(|| 1.0),
            hit_test: Box::new(|_, _| None),
            emit: Box::new(move |event| {
                trace.borrow_mut().push(event);
                true
            }),
            include_text: true,
            offered: OfferedFormats {
                files: true,
                text: true,
            },
            hover: None,
        };
        let target = |zone, local, format| TargetHit {
            hit: Hit { zone, local },
            format,
        };
        let first = target(0, (10.0, 10.0), DropFormat::Text);
        let moved = target(0, (20.0, 10.0), DropFormat::Text);
        let switched_format = target(0, (20.0, 10.0), DropFormat::Files);
        let second = target(1, (20.0, 10.0), DropFormat::Files);
        let a = logical_point(POINT { x: 10, y: 10 }, 1.0).unwrap();
        let b = logical_point(POINT { x: 20, y: 10 }, 1.0).unwrap();
        let c = logical_point(POINT { x: 180, y: 10 }, 1.0).unwrap();
        for destination in [
            Some((first, a)),
            Some((first, a)),
            Some((moved, b)),
            Some((switched_format, b)),
            Some((second, c)),
            None,
            None,
        ] {
            state.route(destination);
        }
        assert_eq!(
            *events.borrow(),
            [
                TargetEvent::Enter {
                    target: first,
                    point: a
                },
                TargetEvent::Move {
                    target: moved,
                    point: b
                },
                TargetEvent::Exit { zone: 0 },
                TargetEvent::Enter {
                    target: switched_format,
                    point: b
                },
                TargetEvent::Exit { zone: 0 },
                TargetEvent::Enter {
                    target: second,
                    point: c
                },
                TargetEvent::Exit { zone: 1 },
            ]
        );
    }

    #[test]
    fn com_returns_no_effect_for_rejected_points_and_move_only_offers() {
        // A hidden window gives ScreenToClient a real HWND without taking focus or moving the cursor.
        let window = unsafe {
            CreateWindowExW(
                Default::default(),
                w!("STATIC"),
                w!(""),
                WS_POPUP,
                120,
                180,
                100,
                100,
                None,
                None,
                None,
                None,
            )
        }
        .unwrap();
        let screen = |x| {
            let mut point = POINT { x, y: 25 };
            assert!(unsafe { ClientToScreen(window, &mut point) }.as_bool());
            POINTL {
                x: point.x,
                y: point.y,
            }
        };
        let events = Rc::new(RefCell::new(Vec::new()));
        let trace = events.clone();
        let target: IDropTarget = NativeTarget(RefCell::new(State {
            window,
            scale: Box::new(|| 1.0),
            hit_test: Box::new(|point, _| {
                (point.logical.0 < 50.0).then_some(TargetHit {
                    hit: Hit {
                        zone: 0,
                        local: point.logical,
                    },
                    format: DropFormat::Files,
                })
            }),
            emit: Box::new(move |event| {
                trace.borrow_mut().push(event);
                true
            }),
            include_text: false,
            offered: OfferedFormats {
                files: true,
                text: false,
            },
            hover: None,
        }))
        .into();
        let over = |point, mut effect| {
            unsafe { target.DragOver(Default::default(), point, &mut effect) }.unwrap();
            effect
        };
        let accepted = over(screen(10), DROPEFFECT_COPY);
        let rejected = over(screen(70), DROPEFFECT_COPY);
        let move_only = over(screen(10), DROPEFFECT_MOVE);
        unsafe { DestroyWindow(window) }.unwrap();

        assert_eq!(accepted, DROPEFFECT_COPY);
        assert_eq!(rejected, DROPEFFECT_NONE);
        assert_eq!(move_only, DROPEFFECT_NONE);
        assert!(matches!(
            events.borrow().as_slice(),
            [TargetEvent::Enter { .. }, TargetEvent::Exit { zone: 0 }]
        ));
    }
}
