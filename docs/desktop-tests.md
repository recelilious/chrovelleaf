# Serialized desktop tests

Run any test that moves global focus, injects system input, uses the IME candidate UI or relies on foreground-window ownership through the same Windows session mutex. Start WSLg tests that require exclusive desktop input through the Windows wrapper as well. Use a single wrapper invocation for the full sequence, including capture and assertions. The wrapper checks the quota gate after acquiring the mutex whenever the checkout has a chat map or a gate file, or the WSL launcher has already required the gate. A gate that disappears while waiting still blocks launch. The wrapper forwards the child exit code. A timeout leaves the active test running.

```powershell
& ./tools/with-desktop.ps1 -Program node -ArgumentList @('tools/check-consumer-package.mjs', '--run')
```

Run the command from the checkout under test. The wrapper preserves the current working directory. Tests using Slint WindowEvent dispatch or Playwright on a dedicated headless page can exercise sequences without moving the user's pointer. Mark that input source in evidence. Native IME candidate placement and global focus restoration require separate native observations.

The opt-in Windows queue check for Link and LinkButton stages an audited stock consumer before taking the desktop mutex. [Link pointer reproduction](link-windows-pointer-input.md#run-the-integration-check)

The opt-in command menu capture check builds from an audited archive before acquiring the desktop mutex. The two-window observer records the window under the cursor and the actual winit release recipient. [Windows menu capture reproduction](menus-verification.md#windows-mouse-queue-and-capture)

The Windows Unicode packet check builds both external clients before taking the desktop mutex. Its driver uses the title, process and foreground window to check the recipient before each packet sequence. The paste check runs in a separate, noninteractive window station. [Windows Unicode packet reproduction](windows-unicode-packets.md#verify-the-downstream-client)
