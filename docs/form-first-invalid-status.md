# First-invalid Form state at Windows focus

Issue [#321](https://github.com/recelilious/chrovelleaf/issues/321) follows the [NVDA Form comparison](form-validation-reader.md). React Aria 3.53.1 `dist/private/form/useFormValidation.mjs` commits validation on the native invalid event and focuses the first failing editor. S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605` renders the active description from `src/TextField.tsx` and `src/Field.tsx`. The public [native Form contract](form-validation-contract.md) routes the first failure to the real editor and presents the host's message. It keeps the same editor identity across failed submission, correction and reset.

Observe the actual UIA focus callback and the provider's validity and description property callbacks from an independent COM client. Record the event's cached values and the live getter's values separately. Pair each event with the action window and the runtime ID reported by the existing Form probe. NVDA's actual speech submission and the settled UIA snapshot provide two additional observations. Compare visible Chromium, archived stock Slint and the prepared Windows adapter. Retain the repeat, correction, next-invalid and reset checks from the existing fixture.

Slint 1.19.1 `i-slint-backend-winit/accesskit.rs` has an immediate focus-only path and a deferred dirty-node path. The optional Windows preparation publishes dirty nodes together with focus when that immediate path has pending property changes. The ordinary dirty-node update already carries the destination focus. Existing pending structural work continues to publish through its full-tree path. AccessKit Windows 0.35.2 `src/adapter.rs` applies the tree change and raises the destination's UIA focus event, allowing clients to cache the current validity and description for that same node.

## Reproduce

Use the [archived Form consumer and isolated NVDA setup](form-validation-reader.md#reproduce). Add `-FormEvents` to the isolated Form runs. Recompile the UIA probe from this checkout. The event subscriber writes `form-uia-events.jsonl` under the chosen private session directory. The runner waits until both COM subscriptions have registered before sending input. Callback times measure arrival in the independent client and the completion of its live property reads.

Prepare and build the candidate extended downstream from the audited Cargo archive using `tools/native-semantics/prepare.mjs` in this checkout. Save the resulting executable separately. To produce the previous extended executable, prepare the same distribution payload with the pre-fix [`423cb9b` source](https://github.com/recelilious/chrovelleaf/tree/423cb9b), then build that consumer. Use the identical browser and portable-reader versions for each independent cold run. Run the probes through `tools/with-desktop.ps1` and supply a fresh session directory for every attempt.

```powershell
# Use the same private $out directory as the capture runner.
node tools/form-validation-reader/focus-events.mjs "$out/baseline-browser-02" "$out/baseline-stock-02" "$out/baseline-extended-02" "$out/baseline-extended-03"
node tools/form-validation-reader/focus-events.mjs --require-atomic "$out/candidate-01" "$out/candidate-02" "$out/candidate-03"
node --test tools/form-validation-reader/focus-events.test.mjs tools/form-validation-reader/report.test.mjs
```

The candidate comparison requires the actual focus event's cached and live values to match the settled editor's description and validity. It checks real validity changes for first failure, correction and reset. A repeated submission to the same invalid Title must advance Form validation without reissuing its focus or validity event. Speech is recorded separately and its wording remains NVDA's choice.
