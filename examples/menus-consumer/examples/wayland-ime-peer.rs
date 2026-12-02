#[cfg(target_os = "linux")]
mod linux {
    use std::{
        fs::{File, OpenOptions},
        io::Write,
        os::fd::AsFd,
        path::PathBuf,
        thread,
        time::Duration,
    };
    use wayland_client::{
        delegate_noop,
        globals::{registry_queue_init, GlobalListContents},
        protocol::{
            wl_buffer, wl_compositor, wl_registry, wl_seat, wl_shm, wl_shm_pool, wl_surface,
        },
        Connection, Dispatch, QueueHandle,
    };
    use wayland_protocols_misc::{
        zwp_input_method_v2::client::{
            zwp_input_method_manager_v2::ZwpInputMethodManagerV2,
            zwp_input_method_v2::{self, ZwpInputMethodV2},
            zwp_input_popup_surface_v2::{self, ZwpInputPopupSurfaceV2},
        },
        zwp_virtual_keyboard_v1::client::{
            zwp_virtual_keyboard_manager_v1::ZwpVirtualKeyboardManagerV1,
            zwp_virtual_keyboard_v1::ZwpVirtualKeyboardV1,
        },
    };

    #[derive(Default)]
    struct Peer {
        pending_active: bool,
        active: bool,
        serial: u32,
    }

    impl Dispatch<wl_registry::WlRegistry, GlobalListContents> for Peer {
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

    delegate_noop!(Peer: ignore wl_seat::WlSeat);
    delegate_noop!(Peer: ignore wl_compositor::WlCompositor);
    delegate_noop!(Peer: ignore wl_shm::WlShm);
    delegate_noop!(Peer: ignore wl_shm_pool::WlShmPool);
    delegate_noop!(Peer: ignore wl_buffer::WlBuffer);
    delegate_noop!(Peer: ignore wl_surface::WlSurface);
    delegate_noop!(Peer: ignore ZwpInputMethodManagerV2);
    delegate_noop!(Peer: ignore ZwpVirtualKeyboardManagerV1);
    delegate_noop!(Peer: ignore ZwpVirtualKeyboardV1);

    impl Dispatch<ZwpInputMethodV2, ()> for Peer {
        fn event(
            state: &mut Self,
            _: &ZwpInputMethodV2,
            event: zwp_input_method_v2::Event,
            _: &(),
            _: &Connection,
            _: &QueueHandle<Self>,
        ) {
            use zwp_input_method_v2::Event;
            match event {
                Event::Activate => state.pending_active = true,
                Event::Deactivate => state.pending_active = false,
                Event::Done => {
                    state.serial = state.serial.wrapping_add(1);
                    if state.active != state.pending_active {
                        state.active = state.pending_active;
                        println!("active {} serial {}", state.active, state.serial);
                    }
                }
                Event::Unavailable => panic!("the private seat already has an input method"),
                _ => {}
            }
        }
    }

    impl Dispatch<ZwpInputPopupSurfaceV2, ()> for Peer {
        fn event(
            _: &mut Self,
            _: &ZwpInputPopupSurfaceV2,
            event: zwp_input_popup_surface_v2::Event,
            _: &(),
            _: &Connection,
            _: &QueueHandle<Self>,
        ) {
            if let zwp_input_popup_surface_v2::Event::TextInputRectangle {
                x,
                y,
                width,
                height,
            } = event
            {
                println!("popup rectangle {x} {y} {width} {height}");
            }
        }
    }

    pub fn run() -> Result<(), Box<dyn std::error::Error>> {
        let mut args = std::env::args_os().skip(1);
        let runtime = PathBuf::from(args.next().ok_or("pass the private runtime directory")?);
        let keymap = File::open(runtime.join("keymap"))?;
        let conn = Connection::connect_to_env()?;
        let (globals, mut queue) = registry_queue_init::<Peer>(&conn)?;
        let handle = queue.handle();

        let seat: wl_seat::WlSeat = globals.bind(&handle, 1..=1, ())?;
        let keyboard_manager: ZwpVirtualKeyboardManagerV1 = globals.bind(&handle, 1..=1, ())?;
        let keyboard = keyboard_manager.create_virtual_keyboard(&seat, &handle, ());
        keyboard.keymap(1, keymap.as_fd(), keymap.metadata()?.len().try_into()?);

        let manager: ZwpInputMethodManagerV2 = globals.bind(&handle, 1..=1, ())?;
        let method = manager.get_input_method(&seat, &handle, ());
        let compositor: wl_compositor::WlCompositor = globals.bind(&handle, 1..=1, ())?;
        let shm: wl_shm::WlShm = globals.bind(&handle, 1..=1, ())?;
        let surface = compositor.create_surface(&handle, ());
        let _popup = method.get_input_popup_surface(&surface, &handle, ());
        let mut pixels = OpenOptions::new()
            .read(true)
            .write(true)
            .create_new(true)
            .open(runtime.join("popup"))?;
        pixels.write_all(&[0x33; 32 * 16 * 4])?;
        let pool = shm.create_pool(pixels.as_fd(), 32 * 16 * 4, &handle, ());
        let buffer = pool.create_buffer(0, 32, 16, 32 * 4, wl_shm::Format::Xrgb8888, &handle, ());
        surface.attach(Some(&buffer), 0, 0);
        surface.damage(0, 0, 32, 16);
        surface.commit();

        let mut state = Peer::default();
        queue.roundtrip(&mut state)?;
        println!("peer ready");

        let command_path = runtime.join("command");
        let mut last = String::new();
        loop {
            queue.roundtrip(&mut state)?;
            if let Ok(command) = std::fs::read_to_string(&command_path) {
                let command = command.trim();
                if command != last {
                    if command == "stop" {
                        return Ok(());
                    }
                    if !state.active {
                        return Err(format!("input method is inactive for {command}").into());
                    }
                    match command {
                        "preedit" => method.set_preedit_string("ni".into(), 2, 2),
                        "cancel" => method.set_preedit_string("".into(), 0, 0),
                        "preedit-commit" => method.set_preedit_string("hao".into(), 3, 3),
                        "commit" => method.commit_string("你好".into()),
                        _ => return Err(format!("unknown probe command {command}").into()),
                    }
                    method.commit(state.serial);
                    println!("sent {command} serial {}", state.serial);
                    last = command.into();
                }
            }
            thread::sleep(Duration::from_millis(20));
        }
    }
}

#[cfg(target_os = "linux")]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    linux::run()
}

#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("This fixture requires Linux Wayland.");
    std::process::exit(1);
}
