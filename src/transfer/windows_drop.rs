//! Incoming OLE file copies with precise client and logical coordinates.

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
        Foundation::{E_INVALIDARG, E_UNEXPECTED, HWND, POINT, POINTL},
        Graphics::Gdi::ScreenToClient,
        System::{
            Com::{IDataObject, DVASPECT_CONTENT, FORMATETC, STGMEDIUM, TYMED_HGLOBAL},
            Ole::{
                IDropTarget, IDropTarget_Impl, OleInitialize, OleUninitialize, RegisterDragDrop,
                ReleaseStgMedium, RevokeDragDrop, CF_HDROP, DROPEFFECT, DROPEFFECT_COPY,
                DROPEFFECT_NONE,
            },
            SystemServices::MODIFIERKEYS_FLAGS,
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

/// Registration for one HWND. Keep it on the thread that registered it.
pub struct WindowsFileDrop {
    window: HWND,
    target: Option<IDropTarget>,
    _same_thread: PhantomData<Rc<()>>,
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
        hit_test: impl FnMut(DropPoint) -> Option<Hit> + 'static,
        emit: impl FnMut(DropEvent) -> bool + 'static,
    ) -> Result<Self> {
        let window = HWND(window.as_ptr());
        // SAFETY: The caller owns the live window and its thread. Balance every successful OLE init.
        unsafe { OleInitialize(None)? };
        let target = NativeTarget(RefCell::new(State {
            window,
            scale: Box::new(scale),
            hit_test: Box::new(hit_test),
            emit: Box::new(emit),
            supports_files: false,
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

impl Drop for WindowsFileDrop {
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
    hit_test: Box<dyn FnMut(DropPoint) -> Option<Hit>>,
    emit: Box<dyn FnMut(DropEvent) -> bool>,
    supports_files: bool,
    hover: Option<(Hit, DropPoint)>,
}

impl State {
    fn target(&mut self, screen: &POINTL, copy: bool) -> Option<(Hit, DropPoint)> {
        if !copy || !self.supports_files {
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
        (self.hit_test)(point).map(|hit| (hit, point))
    }

    fn route(&mut self, next: Option<(Hit, DropPoint)>) {
        let old = std::mem::replace(&mut self.hover, next);
        if let Some((hit, _)) = old {
            if next.is_none_or(|(next, _)| next.zone != hit.zone) {
                (self.emit)(DropEvent::Exit { zone: hit.zone });
            }
        }
        if let Some((hit, point)) = next {
            if old.is_none_or(|(old, _)| old.zone != hit.zone) {
                (self.emit)(DropEvent::Enter { hit, point });
            } else if old != next {
                (self.emit)(DropEvent::Move { hit, point });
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
            state.supports_files = object
                .as_ref()
                .is_some_and(|object| unsafe { object.QueryGetData(&file_format()) }.is_ok());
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
            state.supports_files = false;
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
            let accepted = hit.is_some_and(|(hit, point)| {
                object
                    .as_ref()
                    .and_then(read_paths)
                    .is_some_and(|paths| (state.emit)(DropEvent::Drop { hit, point, paths }))
            });
            state.supports_files = false;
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

fn file_format() -> FORMATETC {
    FORMATETC {
        cfFormat: CF_HDROP.0,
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
        let medium = Medium(object.GetData(&file_format()).ok()?);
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

#[cfg(test)]
mod tests {
    use super::*;
    use windows::{
        core::w,
        Win32::{
            Graphics::Gdi::ClientToScreen,
            System::Ole::DROPEFFECT_MOVE,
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
    fn routes_motion_and_zone_switch_with_a_single_exit() {
        let events = Rc::new(RefCell::new(Vec::new()));
        let trace = events.clone();
        let mut state = State {
            window: HWND::default(),
            scale: Box::new(|| 1.0),
            hit_test: Box::new(|_| None),
            emit: Box::new(move |event| {
                trace.borrow_mut().push(event);
                true
            }),
            supports_files: true,
            hover: None,
        };
        let first = Hit {
            zone: 0,
            local: (10.0, 10.0),
        };
        let moved = Hit {
            zone: 0,
            local: (20.0, 10.0),
        };
        let second = Hit {
            zone: 1,
            local: (20.0, 10.0),
        };
        let a = logical_point(POINT { x: 10, y: 10 }, 1.0).unwrap();
        let b = logical_point(POINT { x: 20, y: 10 }, 1.0).unwrap();
        let c = logical_point(POINT { x: 180, y: 10 }, 1.0).unwrap();
        for destination in [
            Some((first, a)),
            Some((first, a)),
            Some((moved, b)),
            Some((second, c)),
            None,
            None,
        ] {
            state.route(destination);
        }
        assert_eq!(
            *events.borrow(),
            [
                DropEvent::Enter {
                    hit: first,
                    point: a
                },
                DropEvent::Move {
                    hit: moved,
                    point: b
                },
                DropEvent::Exit { zone: 0 },
                DropEvent::Enter {
                    hit: second,
                    point: c
                },
                DropEvent::Exit { zone: 1 },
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
            hit_test: Box::new(|point| {
                (point.logical.0 < 50.0).then_some(Hit {
                    zone: 0,
                    local: point.logical,
                })
            }),
            emit: Box::new(move |event| {
                trace.borrow_mut().push(event);
                true
            }),
            supports_files: true,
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
            [DropEvent::Enter { .. }, DropEvent::Exit { zone: 0 }]
        ));
    }
}
