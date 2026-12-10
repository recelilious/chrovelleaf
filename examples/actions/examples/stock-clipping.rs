// SPDX-License-Identifier: Apache-2.0

slint::slint! {
    #[edition = "1.19"]
    import { Button } from "std-widgets.slint";

    export component StockClipping inherits Window {
        title: "Slint stock clipping";
        width: 280px;
        height: 200px;

        private property <bool> clipped;
        private property <int> activations;

        // At y = 70px the same button is still inside the window, below both clips.
        Rectangle {
            x: 20px;
            y: 16px;
            width: 240px;
            height: 64px;
            clip: true;
            background: #dddddd;

            Flickable {
                interactive: false;
                content-width: self.width;
                content-height: self.height;

                target := Button {
                    x: 12px;
                    y: root.clipped ? 70px : 12px;
                    width: 104px;
                    height: 32px;
                    text: "Target";
                    clicked => { root.activations += 1; }
                }
            }
        }

        Button {
            x: 20px;
            y: 128px;
            width: 132px;
            text: "Toggle clipping";
            clicked => { root.clipped = !root.clipped; }
        }
        Text {
            x: 20px;
            y: 170px;
            text: "Target callbacks: " + root.activations;
        }
    }
}

fn main() -> Result<(), slint::PlatformError> {
    StockClipping::new()?.run()
}
