# Visual tour

The export window brings several controls together in one task. Choose a format with a radio group, include project metadata with a checkbox, and choose whether to open the exported file with a switch. The Export button starts simulated progress.

![Export settings showing PDF selected, project metadata checked, and the preview progress complete.](https://raw.githubusercontent.com/recelilious/chrovelleaf/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/media/preview.png)

[Watch the 7.5-second interaction (GIF)](https://raw.githubusercontent.com/recelilious/chrovelleaf/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/media/interaction.gif). Both captures show Preview 7 controls with Slint's software renderer on Windows. The settings panel lesson uses Beta 1 and confirms the selected options with a text summary. [Settings panel lesson](Settings-Panel)

## Explore a control family

| For this task | Start with these imports | Explore in Beta 1 |
| --- | --- | --- |
| Trigger a command or separate sections | `Button`, `Divider` | [Button API and interaction](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/button-contract.md) · [Divider API and layout](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/divider.md) |
| Choose a format or toggle an option | `RadioGroup`, `Checkbox`, `Switch` | [Selection guide](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/selection-contract.md) · [Selection example source](https://github.com/recelilious/chrovelleaf/tree/161affc76d4dc2a9f3b2671119165b4a1ba0f245/examples/selection) |
| Report progress | `ProgressBar`, `ProgressCircle` | [Indicator guide](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/indicators-contract.md) · [Indicator example source](https://github.com/recelilious/chrovelleaf/tree/161affc76d4dc2a9f3b2671119165b4a1ba0f245/examples/indicators) |
| Schedule a date or time | `DatePicker`, `TimeField` | [Dates API](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/dates-contract.md) · [Dates example source](https://github.com/recelilious/chrovelleaf/tree/161affc76d4dc2a9f3b2671119165b4a1ba0f245/examples/dates-consumer) |

[See all Beta 1 imports and examples](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/components.md) · [Build a first window](First-Window)

## Sources and credits

Chrovelleaf uses Adobe's React Spectrum 2 controls as its behavior and appearance reference, Adobe's design tokens for its theme values, and six Adobe workflow icons as native artwork. [React Spectrum 2 source](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2) · [Spectrum Tokens source](https://github.com/adobe/spectrum-design-data/tree/a7c33c00c13b543ab75f71e0bd0360a1fed394a3/packages/tokens) · [Spectrum CSS Workflow Icons source](https://github.com/adobe/spectrum-css-workflow-icons/tree/37db6450fdc3fa8bb45b27cf6541e5e51dd946f8/icons/assets/svg)

The Preview 7 captures are stored in the Preview 8 source tree. Original project material uses the Apache License 2.0. The Beta 1 distribution guide identifies upstream notices and licensing for an application that ships these controls. [Capture source files](https://github.com/recelilious/chrovelleaf/tree/3d3ed4f76a6848f28ac4eca8c3fbcc231647761a/docs/media) · [Project license](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/LICENSE) · [Distribution guide](https://github.com/recelilious/chrovelleaf/blob/161affc76d4dc2a9f3b2671119165b4a1ba0f245/docs/distribution.md)
