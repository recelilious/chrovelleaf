// SPDX-License-Identifier: Apache-2.0
import {readFileSync} from 'node:fs';

// Applied only in workspaces prepared with --fast-rendering. Keep the raw
// window and its swap chain in the same suspended/resumed lifetime.
const sw = 'renderer/sw.rs';
export const windowsFlip = [
  ['Cargo.toml', '    "Win32_Graphics_Dwm",', `    "Win32_Graphics_Dwm",
    "Win32_Graphics_Direct3D",
    "Win32_Graphics_Direct3D11",
    "Win32_Graphics_Dxgi",
    "Win32_Graphics_Dxgi_Common",`],
  [sw, 'pub struct WinitSoftwareRenderer {', `#[cfg(windows)]
#[path = "windows-flip.rs"]
mod flip;

pub struct WinitSoftwareRenderer {
    #[cfg(windows)]
    flip: RefCell<Option<flip::Flip>>,`],
  [sw, '            renderer: SoftwareRenderer::new(),', `            renderer: SoftwareRenderer::new(),
            #[cfg(windows)]
            flip: RefCell::new(None),`],
  [sw, '        let winit_window = surface.window().clone();', `        let winit_window = surface.window().clone();
        #[cfg(windows)]
        if let Some(flip) = self.flip.borrow_mut().as_mut() {
            flip.draw(&self.renderer, &winit_window, size.width, size.height, window.scale_factor())
                .map_err(|e| format!("DXGI presentation failed: {e}"))?;
            return Ok(DrawOutcome::Success);
        }`],
  [sw, '        let winit_window =\n            active_event_loop.create_window(window_attributes)', `        #[cfg(windows)]
        let opaque = !window_attributes.transparent;
        let winit_window =
            active_event_loop.create_window(window_attributes)`],
  [sw, '        *self._context.borrow_mut() = Some(context);', `        #[cfg(windows)]
        self.flip.replace(flip::Flip::open(&winit_window, opaque));
        *self._context.borrow_mut() = Some(context);`],
  [sw, '        drop(self.surface.borrow_mut().take());', `        #[cfg(windows)]
        drop(self.flip.take());
        drop(self.surface.borrow_mut().take());`],
];

export const flipSource = () => readFileSync(new URL('./windows-flip.rs', import.meta.url), 'utf8')
  .replaceAll('\r\n', '\n');
