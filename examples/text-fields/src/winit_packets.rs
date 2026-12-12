use serde_json::{json, Value};
use slint::winit_030::winit::{
    application::ApplicationHandler,
    event::{ElementState, WindowEvent},
    event_loop::{ActiveEventLoop, EventLoop},
    keyboard::{Key, NamedKey},
    platform::{
        modifier_supplement::KeyEventExtModifierSupplement, windows::EventLoopBuilderExtWindows,
    },
    raw_window_handle::{HasWindowHandle, RawWindowHandle},
    window::{Window, WindowId},
};
use std::{
    cell::{Cell, RefCell},
    fs::File,
    io::{BufWriter, Write},
    path::PathBuf,
    rc::Rc,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    MSG, WM_CHAR, WM_KEYDOWN, WM_KEYUP, WM_SYSCHAR, WM_SYSKEYDOWN, WM_SYSKEYUP,
};

type Trace = Rc<RefCell<BufWriter<File>>>;

struct Probe {
    trace: Trace,
    handle: Rc<Cell<isize>>,
    window: Option<Window>,
    previous: isize,
    owner: u32,
}

impl ApplicationHandler for Probe {
    fn resumed(&mut self, loop_: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }
        let window = loop_
            .create_window(Window::default_attributes().with_title("Chrovelleaf packet events"))
            .unwrap();
        let RawWindowHandle::Win32(handle) = window.window_handle().unwrap().as_raw() else {
            unreachable!()
        };
        self.handle.set(handle.hwnd.get());
        self.window = Some(window);
    }

    fn window_event(&mut self, loop_: &ActiveEventLoop, id: WindowId, event: WindowEvent) {
        if self.window.as_ref().map(Window::id) != Some(id) {
            return;
        }
        match event {
            WindowEvent::KeyboardInput {
                event,
                is_synthetic,
                ..
            } => {
                record(
                    &self.trace,
                    json!({"kind":"key", "state":format!("{:?}", event.state),
                    "logical":format!("{:?}", event.logical_key), "text":event.text.as_deref(),
                    "allModifiers":event.text_with_all_modifiers(), "repeat":event.repeat, "synthetic":is_synthetic}),
                );
                if event.state == ElementState::Pressed
                    && event.logical_key == Key::Named(NamedKey::Escape)
                {
                    super::unicode_packets::restore_foreground(self.previous, self.owner);
                    loop_.exit();
                }
            }
            WindowEvent::Focused(active) => {
                record(&self.trace, json!({"kind":"focus", "active":active}))
            }
            WindowEvent::Ime(event) => record(
                &self.trace,
                json!({"kind":"ime", "event":format!("{event:?}")}),
            ),
            WindowEvent::CloseRequested => {
                super::unicode_packets::restore_foreground(self.previous, self.owner);
                loop_.exit();
            }
            _ => {}
        }
    }
}

fn record(trace: &Trace, row: Value) {
    let mut trace = trace.borrow_mut();
    writeln!(trace, "{row}").unwrap();
    trace.flush().unwrap();
}

pub fn run(path: PathBuf, previous: isize, owner: u32) -> Result<(), Box<dyn std::error::Error>> {
    let trace = Rc::new(RefCell::new(BufWriter::new(File::create(path)?)));
    let handle = Rc::new(Cell::new(0));
    let hook_trace = trace.clone();
    let hook_handle = handle.clone();
    let mut builder = EventLoop::builder();
    builder.with_msg_hook(move |message| {
        // Winit guarantees a valid pointer to the queued MSG for this callback.
        let message = unsafe { &*message.cast::<MSG>() };
        if hook_handle.get() != 0 && message.hwnd == hook_handle.get() {
            let name = match message.message {
                WM_CHAR => "CHAR",
                WM_SYSCHAR => "SYSCHAR",
                WM_KEYDOWN => "KEYDOWN",
                WM_KEYUP => "KEYUP",
                WM_SYSKEYDOWN => "SYSKEYDOWN",
                WM_SYSKEYUP => "SYSKEYUP",
                _ => return false,
            };
            record(
                &hook_trace,
                json!({"kind":"message", "name":name, "value":message.wParam}),
            );
        }
        false
    });
    builder.build()?.run_app(&mut Probe {
        trace,
        handle,
        window: None,
        previous,
        owner,
    })?;
    Ok(())
}
