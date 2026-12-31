# Visual tour · Chrovelleaf 0.1.2

https://recelilious.github.io/chrovelleaf/examples/

The export window brings several controls together in one task. Choose a format with a radio group, include project metadata with a checkbox, and choose whether to open the exported file with a switch. The Export button starts simulated progress.

[Native recording](https://recelilious.github.io/chrovelleaf/assets/interaction.gif)

Both captures show Preview 7 controls with Slint's software renderer on Windows. The settings panel lesson uses 0.1.2 and confirms the selected options with a text summary. [Watch the 7.5-second interaction (GIF)](https://raw.githubusercontent.com/recelilious/chrovelleaf/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/media/interaction.gif) · [Settings panel lesson](https://recelilious.github.io/chrovelleaf/guides/settings-panel/)

## Explore a control family

| For this task | Start with these imports | Explore in 0.1.2 |
| --- | --- | --- |
  | Trigger a command or separate sections | `Button`, `Divider` | [Button API and interaction](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/button-contract.md) · [Divider API and layout](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/divider.md) |
 | Choose a format or toggle an option | `RadioGroup`, `Checkbox`, `Switch` | [Selection guide](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/selection-contract.md) · [Selection example source](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d/examples/selection) |
 | Report progress | `ProgressBar`, `ProgressCircle` | [Indicator guide](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/indicators-contract.md) · [Indicator example source](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d/examples/indicators) |
 | Schedule a date or time | `DatePicker`, `TimeField` | [Dates API](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/dates-contract.md) · [Dates example source](https://github.com/recelilious/chrovelleaf/tree/ea24688ced05591c19244416e13b993367db663d/examples/dates-consumer) |

[Browse the component directory](https://recelilious.github.io/chrovelleaf/components/) · [Build a first window](https://recelilious.github.io/chrovelleaf/guides/first-window/)

## Web reference

This site uses Adobe React Spectrum 2 for its layout, navigation, typography and controls. The interactive demos in the [component directory](https://recelilious.github.io/chrovelleaf/components/) and on the homepage use Adobe’s [@react-spectrum/s2 1.8.2](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2) in your browser. Some examples show several parts together. Open a menu or dialog to see its contents.

These demos illustrate upstream behavior. They use Inter in place of the Adobe font loader. Native rendering, keyboard behavior and platform support can differ. The Chrovelleaf application runs with Rust, Slint and winit, without React, JavaScript or a WebView. See each import’s test conditions and known differences.

[Web package licenses and modifications](https://recelilious.github.io/chrovelleaf/web/notices.txt)

## Sources and credits

Chrovelleaf uses Adobe's React Spectrum 2 controls as its behavior and appearance reference, Adobe's design tokens for its theme values, and six Adobe workflow icons as native artwork. [React Spectrum 2 source](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2) · [Spectrum Tokens source](https://github.com/adobe/spectrum-design-data/tree/a7c33c00c13b543ab75f71e0bd0360a1fed394a3/packages/tokens) · [Spectrum CSS Workflow Icons source](https://github.com/adobe/spectrum-css-workflow-icons/tree/37db6450fdc3fa8bb45b27cf6541e5e51dd946f8/icons/assets/svg)

The Preview 7 captures are stored in the Preview 8 source tree. Original project material uses the Apache License 2.0. The 0.1.2 distribution guide identifies upstream notices and licensing for an application that ships these controls. [Capture source files](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/media) · [Project license](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/LICENSE) · [Distribution guide](https://github.com/recelilious/chrovelleaf/blob/ea24688ced05591c19244416e13b993367db663d/docs/distribution.md)
