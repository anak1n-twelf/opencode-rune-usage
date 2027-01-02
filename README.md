<div align="center">

# Go usage+

**Session speed, your OpenCode Go, Claude and ChatGPT limits, and a usage report with charts inside OpenCode (Rune).**

*A native Rune plugin (JavaScript). Not the small built-in Usage dialog.*

[![CI](https://github.com/anak1n-twelf/opencode-rune-usage/actions/workflows/ci.yml/badge.svg)](https://github.com/anak1n-twelf/opencode-rune-usage/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![OpenCode Rune](https://img.shields.io/badge/OpenCode%20Rune-contract%201.22-6f42c1)](https://github.com/anomalyco/opencode-rune)
[![JavaScript](https://img.shields.io/badge/language-JavaScript-4b36b1)](#development)

[Features](#feature-tour) · [Install](#installation) · [Documentation](#documentation) · [Privacy](#privacy) · [Español](README.es.md)

</div>

<p align="center">
  <img src="docs/images/usage-report.png" alt="Usage report: Console charged cost over 30 days" width="720">
</p>

Go usage+ is the usage plugin for [OpenCode (Rune)](https://github.com/anomalyco/opencode-rune). It puts session speed and the Go allowance in the session header, and it opens a Settings page that charts tokens, list-price value and what the Console actually charged.

Rune already ships a built-in plugin named **Usage**. That one is only the **View usage** dialog: three Go windows and Console budgets. This repository is the other plugin, **Go usage+** (`id = "go-usage"`). Leave the built-in on if you want that dialog. This plugin does not replace it.

- **Native UI.** `ui.*` nodes and host services. No DOM, CSS, web view or second window.
- **Local first.** Session stats and Go limits come from the OpenCode server on your machine. If the server has no limits for an API-key OpenCode connection, the plugin reads that key in memory and calls only `opencode.ai` for the same Go windows and budgets (the workspace id comes from provider headers when available; without it the workspace label is omitted and budgets are still requested without an org header).
- **Claude and ChatGPT limits, the official way.** Shown only when you connect Claude Agent or ChatGPT in OpenCode. Your own Claude Code and Codex CLI report them; the plugin never opens a login file or sees a token.
- **Console is opt-in.** A usage-read API key is checked once, then kept in the system's credential store, and is sent only to `opencode.ai`.

## Feature tour

### Usage report

**Settings → Usage**, or the command **Open usage report**.

| Control | What it does |
| --- | --- |
| All / This computer / Console | Every provider together, local session history, or the Console export from every device in the workspace |
| Past 24h / 7 / 30 / 90 days | All and Console have no past-24-hours view; they start at 7 days |
| Cost / Tokens / Limits | Money, token volume, or the Go, Claude and GPT windows with pace |
| Model / Day | Breakdown of the same range |

**All** adds up OpenCode as the Console reports it (once connected), Claude and other providers used in OpenCode on this computer, GPT also from Codex CLI's local session files when ChatGPT is connected, and Claude also from Claude Code's session files (terminal, desktop and other apps) when Claude Agent is connected. Buttons above the report show all providers, one, or several. Its cost keeps what OpenCode charged apart from the value at list price.

On **Console + Cost** the headline is what the Console charged. Token counts stay compact (`8.31B`, `386M`). Only Charged, list-price value and cache savings are dollars. The chart marks the day under the pointer. **Export CSV** writes the current report's buckets to the plugin data folder and reveals the file.

Right-click a session row for **Open Go usage**, which opens the usage panel for that session; the composer's `+` menu offers **Usage report** and **Refresh quota**.

### Session header

<p align="center">
  <img src="docs/images/session-header.png" alt="Session header with recent speed and Go remaining" width="720">
</p>

Two chips sit in the session header:

- **Session statistics** — recent step speed with a tiny sparkline (its tooltip repeats the turn figures). The popover opens a card for the newest settled turn: recent speed with its per-step curve, turn average TPS, turn output tokens and peak step speed, followed by LLM time, tool time, time to first token, whole-session TPS and the turn/step counts.
- **Go quota** — a ring for the tighter of the 5-hour and weekly windows, a monthly pie in the centre, and a number that reads the monthly window (used or remaining, used by default). The Go chip and the sidebar block title can show the plan name from the Console account (Go, Go Plus or Go Teams) when **Show plan name** is on (off by default), falling back to Go. A compact quota pill sits at the titlebar's end and stays visible outside a session; the quota block also appears above the sidebar footer.
- **Claude and GPT** — with one of their models selected in the composer, the chip shows that plan's limits instead of Go's. Its popover, the sidebar block and the side panel list every connected plan.

**Display options** on the same Settings page chooses which window the number reads and whether it shows used or left (used by default). It also has switches to show or hide the speed chip and the quota chip in the session header, and a separate switch for the quota pill in the title bar; the sidebar quota block keeps its own switch. Changes apply immediately without restarting.

### Side panel

**Open Go usage** (`Ctrl+Alt+U`) opens a session side panel: the three Go windows with pace, this session's statistics, today's usage, an activity graph, tokens, models and tools. **Open usage panel** from the quota popover lands on the same panel.

### What stays in the built-in dialog

The built-in **View usage** command still owns the modal with budgets, callouts and model badges. Go usage+ reads the same limits endpoint for its chip, report and panel. It does not draw that dialog.

## Installation

```sh
opencode plugin add github:anak1n-twelf/opencode-rune-usage#main
```

With `#main`, OpenCode Desktop checks for a newer commit at startup and every 24 hours, installs it and reloads the plugin. On first start, confirm **Go usage+** when OpenCode Desktop asks for its capabilities, then reload it in **Settings → Extensions → Plugins** or restart Rune if needed. Remove the package with:

```sh
opencode plugin remove github:anak1n-twelf/opencode-rune-usage#main
```

**Remove a manual copy first.** If a copy from the zip or a git clone is in `%APPDATA%\rune-opencode\plugins\go-usage` (or the manual folder under Linux or macOS), remove it before installing the package. If both are present, OpenCode loads the local copy without any error, and the package and its updates are not used until that copy is removed.

### Requirements

- **Official OpenCode (Rune).** Current builds (dev-1391 and later) run JavaScript plugins and load `init.js`. The
  manifest declares contract `1.22` and names no entry. The `.luau` tree was removed on 2026-12-08. Since 0.2.4, `plugin.toml`
  declares the `network` and `process` capabilities that Rune 1.1.1 requires, and since 0.8.0 `secrets` too.
- A connected OpenCode server. Go windows need an OpenCode Go subscription. The Console chart needs an optional usage-read key.
- Claude and ChatGPT limits (Windows only, optional): Claude Agent or ChatGPT connected in OpenCode, and a recent Claude Code or Codex CLI signed in on this computer. Codex should use the same ChatGPT account as OpenCode. API keys have no such limits.
- No Node.js build for the plugin itself. `node scripts/check.mjs` only checks this repository.

### Manual install (zip)

Download `go-usage-*.zip` from the [latest release](https://github.com/anak1n-twelf/opencode-rune-usage/releases/latest) and extract it into `%APPDATA%\rune-opencode\plugins` on Windows (`~/.local/share/rune-opencode/plugins` on Linux, `~/Library/Application Support/rune-opencode/plugins` on macOS). The zip contains the `go-usage` folder, so you end up with `.../plugins/go-usage/plugin.toml`. Restart Rune and enable **Go usage+** if it asks.

### Manual install (git clone)

Windows (PowerShell):

```powershell
$dir = "$env:APPDATA\rune-opencode\plugins\go-usage"
git clone https://github.com/anak1n-twelf/opencode-rune-usage.git "$dir"
```

Linux and macOS:

```bash
git clone https://github.com/anak1n-twelf/opencode-rune-usage.git \
  "$HOME/.local/share/rune-opencode/plugins/go-usage"
```

On macOS the plugins directory is `~/Library/Application Support/rune-opencode/plugins/go-usage`. If that folder is already a junction to a development checkout, update the checkout with git. Do not clone a second copy on top of it. A zip copy, a clone and the package share the ID `go-usage`: keep only one of them.

### Install with an agent

Copy this prompt into OpenCode (or any agent with shell access).

```text
Install the Go usage+ plugin for OpenCode Rune on this machine.

Source: https://github.com/anak1n-twelf/opencode-rune-usage (branch main)

1. Check for an old manual copy at %APPDATA%\rune-opencode\plugins\go-usage (or the Rune plugins folder on this
   machine). If it is a junction or reparse point, stop and tell me: it is a development checkout. If it is a normal
   folder from the zip or a git clone, stop and ask me before removing it; while both exist,
   OpenCode loads that folder instead of the package.
2. Run: opencode plugin add github:anak1n-twelf/opencode-rune-usage#main
   If opencode is not on PATH, use the opencode CLI shipped with OpenCode Rune.
3. Do not edit other plugins, ~/.config/opencode or other entries in opencode.json. Do not start, restart or
   reconfigure Rune. Report the installed version and tell me to confirm Go usage+ when OpenCode Desktop asks for its
   capabilities, and to reload it in Settings > Extensions > Plugins if needed.

If anything fails, stop and show me the error.
```

### Verify

1. Reopen Rune and enable **Go usage+** if it asks.
2. Open a chat. The header shows a speed chip and a **Go …%** chip when a session has usage and a Go subscription is connected.
3. Open **Settings → Usage** and switch **Cost**, **Tokens** and **Limits**.

## Privacy and security

- Local stats and Go limits are read from the OpenCode server on this machine (`/api/experimental/session/stats`, `/api/experimental/usage/limits`, session messages, the model list). When the limits endpoint is empty because the active OpenCode connection is an API key, the plugin reads that key in memory from `/api/credential` (which lists every stored credential; only the active OpenCode key is used), resolves the workspace id from `/api/provider` when available, and calls only `https://opencode.ai`'s Go/Console endpoints; it is never stored or logged.
- Claude and ChatGPT limits come from the Claude Code and Codex CLI installed on this computer, which use their own sign-ins. This is not an Anthropic or OpenAI product, and their terms apply to your accounts.
- The Console key, if you connect one, is kept in the system's credential store (Windows Credential Manager, macOS Keychain or Linux Secret Service) and sent only to `https://opencode.ai`. It is not in this repository and not written to logs.
- No account ids, session titles or personal paths are committed here.

See [docs/privacy.md](docs/privacy.md).

## How it works

```text
Settings → Usage              OpenCode server (local)
┌─────────────────────────┐   ┌──────────────────────────────────┐
│ Cost / Tokens / Limits  │◀──│ /api/experimental/session/stats  │
│ This computer / Console │   │ /api/experimental/usage/limits   │
│ header chips, side panel│   └──────────────────────────────────┘
└─────────────────────────┘
        │ optional
        ▼
https://opencode.ai/console/api/v2/usage/export
```

`init.js` registers the header chips, the Settings page, the side panel and the commands. `report.js` draws the report. `chart.js` builds the area chart. `console.js` reads the export. `limits.js` reads the Go windows (`keylimits.js` is the API-key fallback); `claude.js` and `gpt.js` ask Claude Code and Codex CLI for theirs.

## Development

```bash
node scripts/check.mjs
```

That checks the manifest, the entry point, `icons/usage.svg`, and that every `f.t("…")` key in the JavaScript sources exists in every locale (`en`, `es` and `zh`). `node --test test/*.test.js` runs the plugin's tests against a stand-in host: report and panel redraws, session statistics, Console key storage, session-file scans and Codex's launch. The file-scan and Codex tests need Windows and PowerShell. Also point Rune at the folder with `--plugin-dir`, or use the profile junction, and look at the app.

## Documentation

| Document | Contents |
| --- | --- |
| [Features](docs/features.md) | Header, report, panel, Console |
| [Installation](docs/installation.md) | Windows, Linux, macOS |
| [Architecture](docs/architecture.md) | Files and data flow |
| [Privacy](docs/privacy.md) | What leaves the machine |
| [Screenshots](docs/screenshots.md) | Where the images come from |
| [Troubleshooting](docs/troubleshooting.md) | Missing page, empty Go, Console key |
| [Changelog](CHANGELOG.md) | What changed in this repository |

## License

[MIT](LICENSE) © 2026 Anak1n (TWELF Tech and Design).

OpenCode is a product of Anomaly Innovations. This is an independent community plugin and is not affiliated with or endorsed by OpenCode, Anthropic or OpenAI.
