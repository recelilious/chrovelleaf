# Windows quota supervisor

Run the supervisor from the coordinating user's Windows session. It polls the signed-in Codex app-server every minute through stdio, using `initialize`, `initialized` and `account/rateLimits/read`. It reads the account once per poll and selects the highest valid usage across primary and secondary windows. Equal usage is resolved by bucket ID in lexical order, then primary before secondary. It uses the multi-bucket view when present and the legacy view otherwise. The supervisor invokes no model and sends no chat or turn requests. Raw responses, raw account identifiers and authentication material stay out of the state files and repository.

## Install and verify

Run these commands in PowerShell from the checkout containing `tools/quota`. Pass the root's shared checkout as `-ProjectRoot`, including when installing from a separate quota worktree.

```powershell
$projectRoot = 'E:\Dev\chrovelleaf'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/quota/install.ps1 -ProjectRoot $projectRoot
Get-ScheduledTask -TaskName 'Chrovelleaf Quota Monitor' | Select-Object TaskName, State
$quota = Join-Path $projectRoot '.project-local\quota\host\quota.mjs'
node $quota gate $projectRoot
```

Installation starts the task immediately. The same per-user task starts at interactive logon and has a time trigger that repeats every two minutes indefinitely. Task Scheduler ignores extra starts while the task is running, and the worker's project lock also prevents overlap. The task can start and continue on battery power. The installer updates the worker scripts under `.project-local/quota/host`. The worker continues to use the gate and notification ledger under `.project-local/quota`. The Start menu entry **Chrovelleaf Quota** supplies the native app identity and opens the local quota directory when selected. [Windows toast setup](https://learn.microsoft.com/en-us/windows/win32/shell/enable-desktop-toast-with-appusermodelid) · [Task Scheduler interactive logon](https://learn.microsoft.com/en-us/windows/win32/taskschd/principal-logontype) · [Indefinite trigger repetition](https://learn.microsoft.com/en-us/windows/win32/taskschd/repetitionpattern-duration)

Recovery runs in the configured user's signed-in Windows session while the machine is awake. Missed time triggers are eligible to start when Windows is available, with any catch-up delay controlled by Task Scheduler. A later interactive logon also starts the task. [StartWhenAvailable](https://learn.microsoft.com/en-us/windows/win32/taskschd/tasksettings-startwhenavailable)

Check that `checkedAt` advances while Task Scheduler reports `Running`. A successful live read has a numeric `maxUsedPercent`. A paused gate or a missing or stale reading closes dispatch. The gate becomes stale after three minutes. Keep the task running through a quota pause so that genuine later readings can reopen dispatch.

## Dispatch and checkpoints

The root and each registered project chat run `node $quota gate $projectRoot` before starting a phase and between bounded work steps. An exit status of `0` permits work. A paused or stale gate returns `75`. Treat any other nonzero status as closed as well. The on-disk `.project-local/quota/gate.json` exposes boolean `paused` and ISO UTC `checkedAt`. It also records the maximum percentage, the pause reason, and the pause or recovery timestamp when available. `blockingReason` preserves a threshold or backend block across unreadable account snapshots until a fresh reading resolves it.

At strictly above 60%, the supervisor queues one Windows warning for the highest window. At strictly above 80%, it writes the closed gate before sending the pause toast for that window. The thresholds have independent receipts. The toast includes usage, the window and the local reset time when supplied. Receipts use the account when identified, bucket, window slot and threshold. Readings within 30 seconds of the saved reset refer to that same window, including across clock-minute boundaries. The first known reset anchors a receipt that began without one. Legacy receipt keys are verified against their original stored resets and adopted when the matching window is observed. Pending alerts retry with their persisted Windows tags only when a fresh reading still selects that window and exceeds the alert's threshold. Rollover discards stale attempts. A still-current window that drops to or below a threshold can reuse its tag if it exceeds that threshold again. Windows controls banner presentation.

On closure, the root stops dispatching project work. Active owners reach a safe stopping point, write the exact resume location and next step under their registered chat alias, and pause. For the quota owner the checkpoint is `.project-local/checkpoints/quota.md` in the shared checkout.

```powershell
@'
Worktree and branch: ...
Last completed action: ...
Resume at: ...
'@ | node $quota checkpoint $projectRoot quota
```

The supervisor writes its gate transition separately in `.project-local/checkpoints/quota-supervisor.md`. It reopens only after a successful read at or below 80% when the backend has not explicitly blocked ordinary usage. Chat owners cooperate at gate checks, so doing extended work in bounded steps limits pause latency.

Quota files are replaced by renaming a flushed temporary file in the same directory. On Windows, a sharing conflict triggers up to one second of retry for that replacement. A retained handle produces an error and leaves the previous record intact. If the gate is unreadable or its replacement is blocked, the supervisor writes `gate-write-block.json` alongside it. The gate command gives that record priority until a successful publication clears it, including when the previous snapshot said dispatch was open. The supervisor reports a poll that ends in a sharing conflict and keeps its normal polling cadence. A storage failure affecting both files is surfaced as an error. [Windows file sharing](https://learn.microsoft.com/windows/win32/api/fileapi/nf-fileapi-createfilew)

## Root recovery inbox

During a threshold pause, the root chat leaves its current turn waiting on this command. Replace `coordination` with the ID of its active task in `project/schedule.json`.

```powershell
@'
Resume from the open pull request review and recheck all paused project chats.
'@ | node $quota wait-root $projectRoot coordination
```

The command checkpoints the root and subscribes it to the current threshold pause. It validates the `root` entry in `.project-local/chat-map.json` and the root-owned task's `in-progress` or `paused` status in the schedule. Keep the original root tool call waiting. The Node process waits locally without running a model. For a genuine quota recovery the supervisor places one durable message in `.project-local/quota/recovery`, and one waiter claims it and exits successfully with the checkpoint path. The existing root turn then resumes registered project chats from their checkpoints. A completed or reassigned task, a changed root registration, or a newer threshold pause invalidates the old wait.

A failed inbox write is retried on a later successful poll while the event is current. If the waiting process stops before claiming delivery, invoke the same `wait-root` command again to use its saved subscription. An acknowledged event cannot release another waiter. This handoff keeps a root turn already waiting on a local process. The Windows task itself leaves inactive Codex chats untouched.

## Fixture validation

```powershell
node --test tools/quota/quota.test.mjs tools/quota/sharing.test.mjs tools/with-linux.test.mjs
```

The fixtures use temporary directories, a fake app-server and an in-memory notification sink. They cover multiple account windows, the exact 60% and 80% boundaries, deduplication, delivery retries, unavailable readings, stale gates and cooperative recovery. The recovery test runs a real waiting CLI process against an isolated pause, blocks the first inbox write and checks that the retry releases the waiter exactly once. Live validation consists of observing advancing gate timestamps from the scheduled task and verifying a separate WinRT test notification in Windows Notification Center history. To test native delivery, use a unique test tag and a clearly labelled message. Keep simulated threshold values in the isolated fixtures.

The Windows sharing fixtures hold actual file handles that permit reading and deny deletion. They exercise release after a denied rename, sustained locks, an exclusive gate reader lock, and an alert whose pending tag survives a failed receipt update. A monitor process fixture also holds the gate through one failed poll and verifies that the same process recovers after the handle is released. It uses a shorter interval by default. Set `QUOTA_SHARING_REAL_INTERVAL=1` when running the fixture to check the unmodified one-minute cadence. Set the process `TEMP` and `TMP` to an isolated directory on the drive being verified to reproduce its filesystem conditions.

The Windows task-definition fixture exports and validates the installer definition in Task Scheduler's validation-only mode. A separate process fixture exercises an overlapping start, then starts a replacement worker after the first exits. Host acceptance of a deployed registration includes observing a new gate timestamp and a single worker after a controlled stop in the coordinating user's session.
