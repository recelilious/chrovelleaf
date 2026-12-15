# Collection ActionBar with Windows NVDA

## Contract and reference

Spectrum 2 keeps the same Copy button and count during the collection exit. Its
ActionBar opens a React Aria focus scope and announces availability when a
collection bar mounts. A reversal preserves keyboard focus on Copy. Removing
the bar restores the previously focused origin when it still exists. The
pinned browser fixture falls back to the document body if the origin is gone.
The native composition demonstrates its host's explicit fallback to the Items
list.

A retained Copy remains callable through its original handle while its actual
bounds are outside the clip. A redundant provider focus request for the
retained, already focused control must preserve the keyboard focus inside it.
Moving focus deliberately outside still takes effect. The disappearing
control and its held action are unavailable after final removal. The extended
runtime observes this contract together with the recorded offscreen and modal
rules. Stock Slint still omits fully clipped buttons from fresh queries.

[Spectrum 2 ActionBar](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ActionBar.tsx) · [React Aria FocusScope](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/focus/FocusScope.tsx) · [Existing provider contract](action-bar-offscreen.md)

## Reproduced before the adapter change

The browser and two native Windows clients kept actual provider and NVDA focus
on the same Copy across an exit sample and an uninterrupted reversal.
Dismissing normally returned focus to Select one. With that origin removed,
Chromium's DOM focused the body and NVDA tracked the document, while the native
host restored Items. In a separate action exit, the original held UI Automation
Invoke delivered exactly one Copy callback on all three clients. Chromium's UIA
and DOM still focused Copy at the post-Invoke sample, while NVDA moved to its
Chromium document object. Both native providers and NVDA moved to After before
removal. The native transfer also reproduced using the same isolated client
without NVDA.

A private diagnostic build recorded a UIA Focus request for the retained Copy
before Click. The pinned winit adapter handled it with the pointer-focus reason.
Slint's pointer path requires a visible focus item, so its search advanced past
the clipped target to After. The normal keyboard focus on the descendant was
still valid as a Flickable-clipped item before the request. The adapter can
preserve that existing focus when the retained ancestor is its target.
