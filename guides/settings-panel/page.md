# Build a settings panel · Chrovelleaf Beta 2

https://recelilious.github.io/chrovelleaf/guides/settings-panel/

Choose an export format, set two preferences and apply them. The panel shows the last applied values so you can see the difference between editing a setting and committing it.

Keep the Beta 2 archive, Slint 1.19.1 features, `Cargo.toml`, `build.rs` and `src/main.rs` from the first project. Replace only `ui/main.slint`. [First window](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## Bind the draft settings

The radio group uses stable keys for its choices. Two-way bindings (`<=>`) keep the selected key and both Boolean values in the window's draft properties. The **Apply settings** button uses `activated` to copy the current choices into a summary. This example keeps the summary in memory until the window closes.

ui/main.slint

```slint
import { Button, Checkbox, Divider, RadioGroup, Switch } from "@chrovelleaf";

export component AppWindow inherits Window {
    title: "Export settings";
    width: 400px;
    height: 320px;

    property <string> export-format: "pdf";
    property <bool> include-metadata: true;
    property <bool> open-after-export: false;
    property <string> applied-summary: "No settings applied yet.";

    VerticalLayout {
        padding: 20px;
        spacing: 12px;
        alignment: start;

        RadioGroup {
            label: "File format";
            selected-value <=> root.export-format;
            options: [
                { key: "pdf", label: "PDF" },
                { key: "png", label: "PNG" },
            ];
        }
        Divider {}
        Checkbox {
            label: "Include project metadata";
            checked <=> root.include-metadata;
        }
        Switch {
            label: "Open file after export";
            checked <=> root.open-after-export;
        }
        Button {
            text: "Apply settings";
            activated => {
                root.applied-summary = (root.export-format == "pdf" ? "PDF" : "PNG")
                    + (root.include-metadata ? " · Metadata on" : " · Metadata off")
                    + (root.open-after-export ? " · Open file on" : " · Open file off");
            }
        }
        Text {
            text: root.applied-summary;
            wrap: word-wrap;
        }
    }
}
```

## Check the panel

- Run `cargo run --locked` from the app directory. PDF starts selected, project metadata starts checked, and **Open file after export** starts off.
- From a fresh window, press Tab to enter the radio group at PDF, then Down to select PNG. Tab to the checkbox and press Space to turn metadata off. Tab to the switch and press Space to turn it on.
- Tab to **Apply settings** and press Space. The summary changes to **PNG · Metadata off · Open file on**. Change one of the choices and verify that the summary still shows the applied values until you activate the button again. You can repeat the same check by clicking the visible labels and button.

For more input cases and the pinned Adobe source paths, see the selection contract and its recorded comparisons. [Selection contract](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/selection-contract.md) · [Comparison conditions](https://github.com/recelilious/chrovelleaf/blob/8d7736d01afac08d92515330426a41ffcf0f0eb7/docs/selection-verification.md)

[Back to the visual tour](https://recelilious.github.io/chrovelleaf/examples/) · [Find another Beta 2 control](https://recelilious.github.io/chrovelleaf/components/)

 [Native examples](https://recelilious.github.io/chrovelleaf/examples/)
