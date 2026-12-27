// SPDX-License-Identifier: Apache-2.0
#![cfg(all(target_os = "windows", feature = "windows-menu-capture"))]

use chrovelleaf::menus::WindowsMenuCapture;
use std::hint::black_box;
use std::io::Result;

slint::slint! {
    #[edition = "1.19"]
    export component Probe inherits Window {}
}

#[test]
fn the_capture_installer_links_without_a_common_controls_manifest() {
    // Retain the installer and its Win32 imports without linking the winit event loop,
    // which can supply its own ordinal imports and hide an invalid name-based import.
    black_box(WindowsMenuCapture::install::<Probe> as fn(&Probe) -> Result<WindowsMenuCapture>);
    black_box(
        WindowsMenuCapture::run::<Probe>
            as fn(&Probe) -> std::result::Result<(), slint::PlatformError>,
    );
}
