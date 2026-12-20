# Deeper PTC

[中文](README.zh.md) · MIT · **4.0.5**

[Changelog](CHANGELOG.md) · [Compatibility](COMPATIBILITY.md) · [Test report](TEST_REPORT.md)

Deeper PTC is an agent mode for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). It turns a conversation into work you can follow and steer: the model plans before it edits, asks what is actually unclear, records what you asked for as numbered items in your own words, and changes files only after you confirm. Every decision it needs from you arrives as a card; while a card waits, the conversation waits with it.

This repository publishes two packages from one kernel: **`dsh-deeper-ptc`** (this page) and the terminal package **`dsh-deeper-ptc-tui`**.

## Where this comes from

Upstream is **[`dsh-deep-ptc-mode`](https://github.com/lishize20040802-rgb/dsh-deep-ptc-mode)** (npm `dsh-deep-ptc-mode`, latest **2.9.9**), the Deep PTC mode by the same author. Deeper PTC is not a rewrite: it is the same kernel, carried forward on the `fusion` branch of this repository, renamed, synced through upstream 2.9.9, with the work below on top.

| | Upstream `dsh-deep-ptc-mode` | This repository `dsh-deeper-ptc` |
| --- | --- | --- |
| Package | `dsh-deep-ptc-mode`, latest 2.9.9 | `dsh-deeper-ptc`, its own version line (4.0.5) |
| Kernel | Deep PTC mode | the same kernel from the 2.8.8 line, synced through 2.9.9 |
| Persona | the official PTC persona | plus a **fusion persona**, switch `personaFusion`, default on |
| Plan gate | none | **file-changing work waits for an approved plan**, switch `planGate`, default on |
| Host support | tracked release by release | capability-resolved and asserted across **0.2.2-rc.1 → 0.3.0-rc.4** |
| Card layers | — | survive a live plugin update: retry, shared runtimes, a diagnosis log |

### What we built on top of upstream

**A fusion persona.** The upstream persona is the official PTC one. This branch maps a Claude Code style persona into a Chinese Deep PTC skeleton and ships it behind `personaFusion` (`lib/preset/persona-fusion.json`). It is on by default; `personaFusion: false` gives you the official persona again. It was benchmarked, not just written: the same six-task bank ran 12 times with the switch on and off, and the fused state came out with fewer tool calls (68 vs 78 entry calls, 128 vs 169 SDK calls) while keeping the same run contract — see `evidence/sha-11/00-fused-round.md` for the numbers and for the one case where the persona talked itself out of a change the user had asked for.

**A plan gate.** Upstream lets the model start editing whenever it decides to. Here, work that changes files waits for a plan you approve (`planGate`, default on). The precedence rule is written into the prompt so the model states it instead of guessing — `evidence/sha-9/` holds the smoke run, including the version that ignored the gate.

**Host compatibility as a capability, not a version check.** Upstream ties itself to a release. This branch resolves what the installed Harness actually provides: the plugin-record writer moved from `@deepseek-ai/dsh-session` to `@deepseek-ai/dsh-session-store` on the alpha line, the tool registry changed shape, and `dsh-session/surface` disappeared. `lib/core/host-records.mjs` takes the first package that really exports the writer, so a host that moves it again needs one line, not a rewrite. Six hosts are recorded as fixtures and asserted in `test/host-matrix.test.mjs`.

**Card layers that survive a live update.** Editing plugin code re-mounts its layers while the host is still re-providing services. A layer that failed once used to stay off for the session, which looked like `Cards are not ready yet` until you restarted the app. The layers now wait for their services, retry with backoff, keep the effect contract the host expects, share their state through `globalThis` so old and new module copies agree, and write the reason to `~/.dsh/logs/deeper-ptc-layers.log` when they do fail.

**A shared board.** Every Deeper PTC conversation in a workspace shares one board, reached through the `board` tool and the Shared board section of the panel. When context is running out or work needs a handoff, a conversation posts a self-contained ticket (title, background, what to do, acceptance); other conversations in the same workspace can list it, claim it, update it and complete it. The model asks its user before claiming, the prompt says to use tickets instead of handoff documents, and the project cards carry only a pointer. Tickets live in `$DSH_HOME/storages/deeper-ptc-shared-board.json`, isolated by workspace root with revision checks; `sharedBoard` is on by default under `projectCards`. The section borrows upstream's team-progress visual layering, and a fresh browser opens the whole panel in the right sidebar by default.

### What is not merged

The kernel started from upstream 2.8.8. Upstream's 2.9.2, 2.9.6, 2.9.7, 2.9.8 and the non-Deep-Group fixes from 2.9.9 (card draft session isolation, shared cross-entry submit lock, cached ledger index, and one-shot card button command execution past `CARD_WAITS`) are synced on top of the `fusion` line, together with selected 2.9.0 / 2.9.1 fixes this branch still lacked; the upstream line is followed through **2.9.9**.

What stays out, because this branch removed Deep Group (3.1.0): 2.8.9's Codex steering, 2.9.0's team progress and bridge identity, 2.9.5's team leadership, ratings and capacity, and 2.9.9's Group System team scheduling, inline team authorization cards and broadcast receipts. Also not ported: the upstream RC-only host gate and `isSide` read-only side chats; hiding sandbox parameters from the delegated `run_code` SDK (`delegatedRegistry`); the panel/TUI pause-resume and cancel-task buttons; and synchronous chat-interrupt invalidation of waiting cards (this branch settles them through its `session/event` unanswered hook). The composer particle sparks (`watchFx`) stay removed here. Everything on this page is what this branch actually does.

## Requirements

- Node.js **24** or newer.
- DeepSeek Harness **0.2.2-rc.1** or newer. The card and record paths are asserted on 0.2.2-rc.1, 0.2.2-rc.5, 0.2.3-alpha.4, 0.3.0-alpha.1, 0.3.0-rc.1 and 0.3.0-rc.4.

## Install or upgrade

```js
plugin_manager({ action: "install_bundle", target: "dsh-deeper-ptc@4.0.5" })
// or from a checkout or an archive:
plugin_manager({ action: "install_bundle", target: "C:\\path\\to\\dsh-deeper-ptc" })
```

Installing the same bundle upgrades it. If the settings card does not appear afterwards, reload the host plugin or reopen the app.

## Configuration

Settings live in the active profile's Cordis patch:

```yaml
- id: deeper-ptc-settings
  config:
    environment: auto       # auto | fl-bash | wsl | powershell | zsh | bash
    wslDistribution: ''     # blank uses the Windows default
    shellExecutable: ''     # blank keeps the official lookup
    personaFusion: true     # false restores the official PTC persona
    planGate: true          # false lets the model edit without an approved plan
    sharedBoard: true       # false turns off the workspace board and its board tool
```

On Windows x64, `auto` selects the bundled `fl_bash` environment: the Bash-compatible `fl_bash` tool backed by `flash-sh.exe` (fl-bash 1.0.6, vendored from dsh-flash-presets v0.4.2). Windows ARM64 keeps PowerShell, macOS keeps Zsh, and Linux keeps Bash; explicit choices are unchanged. See [third-party notices](THIRD_PARTY_NOTICES.md).

Feature switches form a tree — cards, then question cards, then the task system, then deep sleep, plus the shared board under project cards — and all default to on. Turning a parent off leaves your choice for the children intact. The settings page writes these with revisioned, atomic updates; prefer it over editing the file by hand.

## What you get

- **Cards for every decision.** `ui_card` posts display, question and notice cards; `task` and `project_cards` hold the long-lived ones. Cards face both sides: you see a card, the model reads ids, sources and states.
- **The task system.** Unclear points are asked first, then your goals, requirements and acceptance checks are filed as numbered items quoting your own words. Work starts when you confirm; dropping, changing or adding work mid-way goes through an adjustment card showing old and new side by side.
- **Project cards.** Conventions and completed tasks that outlive a single conversation, kept in the workspace.
- **Shared board.** Work handed from one conversation to another: a conversation publishes a ticket, and other conversations in the same workspace can see it and claim it. Task cards stay inside each conversation.
- **Deep sleep.** Ask every open question in one batch, then let the model work unattended until the objective is done.
- **Virtual DSH.** An isolated Harness that mounts your plugin so you can test it without touching the one you are using.
- **Execution environments.** `fl_bash` (the Windows x64 default), PowerShell, bash, zsh, WSL, or a shell of your own.
- **Skills and tools on demand.** Every skill this plugin and the host can load is listed in settings with its own model-visibility switch; tools load when a task needs them.
- **Panel, sounds, output files.** A side panel for the run, alert sounds you can replace with your own, and files the model produced.

**What the task card gate can and cannot see.** The gate checks every tool call against the same whitelist. `run_code` stays available before confirmation only because it is the entry that calls tools: every tool call a program makes is checked again against the same whitelist. The program's own Node file and process APIs (`node:fs`, `node:child_process` and the like) are still forbidden, and while the card is unconfirmed the gate also statically rejects a `run_code` program whose text obviously reaches for Node directly (`node:` imports, `require`, dynamic `import()`, `eval`, `new Function`, `fetch(` and the like) before it runs. That check is a static lint, not a security boundary: indirect or obfuscated access can still get past it, and the plugin cannot intercept them once the program runs — that part is a rule for the model, not a lock. Real enforcement needs the host: while the card is unconfirmed, it would have to deny program access to files and processes, or not allow `run_code` at all.

## Compatibility

<!-- host-matrix:start -->
| Host | Card and record path | `dsh-session/surface` |
| --- | --- | --- |
| 0.2.2-rc.1 | writer in `dsh-session` | present |
| 0.2.2-rc.5 | writer in `dsh-session` | present |
| 0.2.3-alpha.4 | writer in `dsh-session-store` | removed |
| 0.3.0-alpha.1 | writer in `dsh-session-store` | removed |
| 0.3.0-rc.1 | writer in `dsh-session-store` | removed |
| 0.3.0-rc.4 | writer in `dsh-session-store` | removed |
<!-- host-matrix:end -->

The matrix catches a package moving, a subpath disappearing, or an export appearing. It does not catch a function keeping its name while changing how it is called — that is what the end-to-end bench (`bench/host-matrix.mjs`) and a real session are for.

Plugins that reorder, replace or trim the context (billion-context and similar compaction plugins, `dsh-claude-style`) are not supported. Plugins that only read or display the context are fine. Details in [COMPATIBILITY.md](COMPATIBILITY.md).

## The terminal package

`dsh-deeper-ptc-tui` is built from the same kernel for dsh-TUI and released alongside the main package (4.0.5-tui with 4.0.5). It skips desktop- and web-only layers (notices, sounds, DSH Go, web routes) and by long-term policy never implements deep creative mode or the virtual DSH. See [tui/README.md](tui/README.md).

## Development

```powershell
node --test test/*.test.mjs    # the suite
npm run check                  # contract, preset, reachability, client and compatibility checks
```

Claims in this repository are backed by files under `evidence/`: the host matrix in `evidence/host-compat/`, the card path in `evidence/cards/`, the live-update layers in `evidence/hot-update-layers/`, and the benchmark rounds in `evidence/sha-*/`.

## License

MIT. Upstream is the work of [lishize20040802-rgb](https://github.com/lishize20040802-rgb); this fork keeps that lineage and adds the work described above.
