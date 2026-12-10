# First-invalid Form state at Windows focus

Issue [#321](https://github.com/recelilious/chrovelleaf/issues/321) follows the [NVDA Form comparison](form-validation-reader.md). React Aria 3.53.1 `dist/private/form/useFormValidation.mjs` commits validation on the native invalid event and focuses the first failing editor. S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605` renders the active description from `src/TextField.tsx` and `src/Field.tsx`. The public [native Form contract](form-validation-contract.md) routes the first failure to the real editor and presents the host's message. It keeps the same editor identity across failed submission, correction and reset.

Observe the actual UIA focus callback and the provider's validity and description property callbacks from an independent COM client. Record the event's cached values and the live getter's values separately. Pair each event with the action window and the runtime ID reported by the existing Form probe. NVDA's actual speech submission and the settled UIA snapshot provide two additional observations. Compare visible Chromium, archived stock Slint and the prepared Windows adapter. Retain the repeat, correction, next-invalid and reset checks from the existing fixture.

Slint 1.19.1 `i-slint-backend-winit/accesskit.rs` has an immediate focus-only path and a deferred dirty-node path. The optional Windows preparation publishes dirty nodes together with focus when that immediate path has pending property changes. The ordinary dirty-node update already carries the destination focus. Existing pending structural work continues to publish through its full-tree path. AccessKit Windows 0.35.2 `src/adapter.rs` applies the tree change and raises the destination's UIA focus event, allowing clients to cache the current validity and description for that same node.

NVDA 2026.3.2 derives its invalid-entry state from `IsDataValidForForm` and obtains the description through a separate accessor. The two reads can observe different snapshots when focus and validity are published separately. The independent UIA observer records its own event cache. It does not expose the cache NVDA used for a particular utterance. [Pinned NVDA UIA state and description source](https://github.com/nvaccess/nvda/blob/release-2026.3.2/source/NVDAObjects/UIA/__init__.py#L1827-L1954)

## Reproduce

Use the [archived Form consumer and isolated NVDA setup](form-validation-reader.md#reproduce). Add `-FormEvents` to the isolated Form runs. Recompile the UIA probe from this checkout. The event subscriber writes `form-uia-events.jsonl` under the chosen private session directory. The runner waits until both COM subscriptions have registered before sending input. Callback times measure arrival in the independent client and the completion of its live property reads.

Prepare and build the candidate extended downstream from the audited Cargo archive using `tools/native-semantics/prepare.mjs` in this checkout. Save the resulting executable separately. To produce the previous extended executable, prepare the same distribution payload with the pre-fix [`423cb9b` source](https://github.com/recelilious/chrovelleaf/tree/423cb9b), then build that consumer. Use the identical browser and portable-reader versions for each independent cold run. Run the probes through `tools/with-desktop.ps1` and supply a fresh session directory for every attempt.

```powershell
# Use the same private $out directory as the capture runner.
node tools/form-validation-reader/focus-events.mjs "$out/baseline-browser-02" "$out/baseline-stock-02" "$out/baseline-extended-02" "$out/baseline-extended-03"
node tools/form-validation-reader/focus-events.mjs "$out/control-01" "$out/control-02"
node tools/form-validation-reader/focus-events.mjs --require-atomic "$out/candidate-01" "$out/candidate-02" "$out/candidate-03"
node --test tools/form-validation-reader/focus-events.test.mjs tools/form-validation-reader/report.test.mjs
```

The candidate comparison requires the actual focus event's cached and live values to match the settled editor's description and validity. It checks real validity changes for first failure, correction and reset. A repeated submission to the same invalid Title must advance Form validation without reissuing its focus or validity event. Speech is recorded separately and its wording remains NVDA's choice.

## Observed focus and validity

Windows 11 25H2 build 26200.8655 ran visible Chromium 141.0.7390.37, stock Slint 1.19.1, and the prepared Slint/AccessKit Windows adapter with portable NVDA 2026.3.2. The window, editor labels, input sequence and localized application messages came from the existing Form fixture. Each session started a fresh fixture process and reader profile. The project desktop guard restored the original desktop and foreground before returning.

The before and after prepared consumers used the same 165-member archive of `89a4982c5b06f070be98a8082b4e2fa74a5ecbab`, SHA-256 `111518b78594139e12d62f093c0c9aa9722d9a421e8e28db86bb0a81c6180437`. Their prepared vendor trees differed only by the seven-line Windows focus-update change in `i-slint-backend-winit/accesskit.rs`. Pinned Chromium and the archived stock consumer supplied separate reference observations.

| First Title failure | Event cache validity and description | Live UIA read within callback | Settled validity |
| --- | --- | --- | --- |
| Chromium | `false`, `Escribe un título.` | `false`, Spanish error | `false` |
| Stock | Unsupported validity, `Required. Shown in your library.` | Unsupported validity, combined required and invalid description with the Spanish error | Unsupported |
| Previous prepared Windows adapter | `true`, `Shown in your library.` | `false`, Spanish error | `false` |
| Updated prepared Windows adapter | `false`, `Escribe un título.` | `false`, Spanish error | `false` |

In the earlier extended archive, the observer received a Title focus snapshot with the previous validity and help. The live read had already reached the invalid state. On one run the focus callback began 47 ms after input and the Title validity property callback arrived at 51 ms. The observer's focus and property callbacks can interleave. The values in the focus event cache establish which snapshot was handed to the observer.

All three updated cold runs delivered the first Title focus with the current Spanish description and false validity. They preserved the focused repeat, the committed Title correction, the next failing Notes editor and the reset. The corresponding validity property events belonged to the same editor IDs. The English Form provider sequence and the unrelated prepared Windows control probes also passed.

Both same-archive control runs reproduced the stale focus cache. Their Title validity callbacks arrived 3–4 ms after the focus callbacks in the independent subscriber. The updated NVDA runs submitted both the separate invalid status and the Spanish message for Title. The instrumented controls also submitted both despite their stale event cache. In an additional cold pair with the event subscriber stopped, the control submitted the Spanish message in 43 ms without the separate status. The updated run submitted both in 71 ms. The earlier missing words in [#310](form-validation-reader.md#observed-windows-endpoints) are consistent with a read during the publication gap. The events, independent reader submissions and measured offsets remain separate observations.

The old adapter failed the strict focus comparison. Mutations of a successful trace also failed after borrowing the Notes runtime ID, moving the focus before input, replacing the cache with the old help and validity, or reissuing Title focus on repeated validation. The user-visible message stays application-supplied. Physical audio, other reader versions and non-Windows timing remain unmeasured.
